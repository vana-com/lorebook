"use client";

import {
  useDirectVanaConnect,
  type AccessRequest,
  type AccessRequestStatus,
  type ApprovedDataResult,
  type RequestAuthorization,
} from "@opendatalabs/vana-sdk/react";
import { VANA_ACCOUNT_ORIGINS } from "@opendatalabs/vana-sdk/connect/protocol";
import { useEffect, useState } from "react";
import type { LorebookSnapshot } from "@/lib/combined-snapshot";
import { type LorebookJourney, type LorebookMode } from "@/lib/vana/constants";
import { isVanaSheetEnabled, resolveVanaAccountOrigin, VANA_EMBED_CLIENT_ID } from "@/lib/vana/embed";
import { buildRequestPath, buildRuntimeSwitchPath } from "@/lib/vana/request-path";
import {
  resolveFixtureJourney,
  resolveLaunchRuntime,
  runtimeOptionId,
  RUNTIME_OPTIONS,
  type VanaRuntime,
} from "@/lib/vana/runtime";

type ErrorBody = { kind?: unknown; error?: unknown; detail?: unknown };
type LorebookErrorKind = "empty" | "failed" | "unavailable" | "payment_required";
type RunningRead = { state: "running"; jobId: string };

export const ENCLAVE_CLIENT_POLL_INTERVAL_MS = 2_500;
export const ENCLAVE_CLIENT_TIMEOUT_MS = 630_000;

class LorebookRequestError extends Error {
  constructor(
    message: string,
    readonly kind?: LorebookErrorKind,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "LorebookRequestError";
  }
}

type Chapter = {
  eyebrow: string;
  title: string;
  description: string;
  source: string;
  promise: string;
  idle: string;
  action: string;
};

/** Each network requests its own scope set (see `appForJourney`), so each has its own copy. */
const CHAPTERS: Record<VanaRuntime["network"], Record<LorebookMode, Chapter>> = {
  moksha: {
    quick: {
      eyebrow: "A quick read",
      title: "Your listening rhythm",
      description: "Start with the artists you play most. One small list, no library history.",
      source: "Spotify top artists",
      promise: "Opens Vana in a new tab",
      idle: "We’ll ask for your Spotify top artists—nothing more.",
      action: "Read my listening rhythm",
    },
    deep: {
      eyebrow: "The deep cut",
      title: "Your curiosity map",
      description: "Find the ideas you return to across your ChatGPT conversations.",
      source: "ChatGPT history, setup and usage",
      promise: "Opens Vana in a new tab",
      idle: "We’ll ask for your ChatGPT conversations, messages, memories, custom GPTs and instructions, shared chats, plan, account profile and usage, in one request. We count your messages and memories and never show their text.",
      action: "Map my curiosities",
    },
  },
  mainnet: {
    quick: {
      eyebrow: "A quick read",
      title: "Your public rhythm",
      description: "Start with your Spotify profile. A light touch, no account history required.",
      source: "Spotify profile",
      promise: "Usually under a minute",
      idle: "We’ll ask for your Spotify profile—nothing more.",
      action: "Read my public rhythm",
    },
    deep: {
      eyebrow: "The deep cut",
      title: "Your curiosity map",
      description: "Find the ideas you return to across your ChatGPT conversations.",
      source: "ChatGPT conversations",
      promise: "Opens the Vana app when needed",
      idle: "We’ll ask for your ChatGPT conversations and summarize patterns locally.",
      action: "Map my curiosities",
    },
  },
};

// States that render the disabled progress button. `ready_to_open` is excluded:
// there the explicit "Open Vana" link is the primary affordance, not a spinner.
// (Once the user has been to Vana and come back, `ready_to_open` does get a
// spinner — see `Handoff` below.)
const SPINNER_STATES = ["creating", "awaiting_approval", "reading"];

// Vana finishing on the phone is invisible to this tab: the SDK stays in
// `ready_to_open` until the next status poll lands, so for a couple of seconds
// after Safari comes back the primary button still says "Open Vana" and it
// reads as if the handoff did nothing. Nothing in the flow tells us the user
// returned, so we infer it locally: they tapped the link ("opened"), then this
// tab became visible again ("returned").
type Handoff = "none" | "opened" | "returned";
type RetryNotice = "fresh_approval_required" | null;

async function jsonFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const errorBody = isRecord(body) ? (body as ErrorBody) : {};
    const candidate = errorBody.error;
    const kind =
      errorBody.kind === "failed" ||
      errorBody.kind === "unavailable" ||
      errorBody.kind === "payment_required"
        ? errorBody.kind
        : undefined;
    throw new LorebookRequestError(
      typeof candidate === "string" ? candidate : "Lorebook could not finish that read.",
      kind,
      typeof errorBody.detail === "string" ? errorBody.detail : undefined,
    );
  }
  return (await response.json()) as T;
}

export async function pollLorebookResult<T>(
  read: () => Promise<unknown>,
  options: {
    now?: () => number;
    sleep?: (milliseconds: number) => Promise<void>;
    timeoutMs?: number;
  } = {},
): Promise<ApprovedDataResult<T>> {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((milliseconds: number) =>
      new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds)));
  const timeoutMs = options.timeoutMs ?? ENCLAVE_CLIENT_TIMEOUT_MS;
  const startedAt = now();

  for (;;) {
    const result = await read();
    if (!isRunningRead(result)) {
      if (
        !isRecord(result) ||
        typeof result.scope !== "string" ||
        !isRecord(result.data)
      ) {
        throw new LorebookRequestError("The read returned no data.", "empty");
      }
      return result as unknown as ApprovedDataResult<T>;
    }
    const remaining = timeoutMs - (now() - startedAt);
    if (remaining <= 0) {
      throw new LorebookRequestError(
        "The enclave read timed out. Retry in a moment.",
        "unavailable",
      );
    }
    await sleep(Math.min(ENCLAVE_CLIENT_POLL_INTERVAL_MS, remaining));
  }
}

async function readLorebookResult(path: string): Promise<ApprovedDataResult<LorebookSnapshot>> {
  return pollLorebookResult(() => jsonFetch<unknown>(path));
}

function isRunningRead(value: unknown): value is RunningRead {
  return (
    isRecord(value) &&
    value.state === "running" &&
    typeof value.jobId === "string" &&
    value.jobId.length > 0
  );
}

export function readFailureCopy(
  kind: LorebookErrorKind | undefined,
  hasDetail = false,
): string {
  if (kind === "empty") {
    return "That read finished without anything to show. No new page was added.";
  }
  if (kind === "failed") {
    return hasDetail
      ? "That read failed, so no new page was added. You can find what happened in Connection details."
      : "That read failed, so no new page was added.";
  }
  if (kind === "payment_required") {
    return "Lorebook couldn’t pay Vana for this read, so no new page was added. The app’s Vana balance may be too low. You were not charged.";
  }
  if (kind === "unavailable") {
    return "We couldn’t reach your data just now. No new page was added.";
  }
  return "We couldn’t finish that page. No new data was added.";
}

export function LorebookApp({
  defaultEnv,
  defaultNetwork,
}: {
  defaultEnv: VanaRuntime["env"];
  defaultNetwork: VanaRuntime["network"];
}) {
  const [mode, setMode] = useState<LorebookJourney>("quick");
  const transports = {
    createRequest: () => jsonFetch<AccessRequest>(buildRequestPath(mode, window.location.search), { method: "POST" }),
    getStatus: (requestId: string) =>
      jsonFetch<AccessRequestStatus>(`/api/vana/status?requestId=${encodeURIComponent(requestId)}`),
    readResult: (requestId: string) =>
      readLorebookResult(
        `/api/vana/read?requestId=${encodeURIComponent(requestId)}`,
      ),
  };
  const connect = useDirectVanaConnect<LorebookSnapshot>(transports);
  // The mainnet deep chapter can also connect in Vana's in-page sheet: the same
  // flow, presented in a sheet instead of a tab. Moksha never offers it: the
  // sheet signs in with email, phone or Google only, and that demo signs in
  // with a wallet on Vana's own page.
  const [accountOrigin, setAccountOrigin] = useState<string | null>(null);
  const [network, setNetwork] = useState<VanaRuntime["network"]>(defaultNetwork);
  const sheet = useDirectVanaConnect<LorebookSnapshot>({
    ...transports,
    authorizeRequest: (requestId) =>
      jsonFetch<RequestAuthorization>(
        `/api/vana/request/authorization?requestId=${encodeURIComponent(requestId)}`,
        { method: "POST" },
      ),
    presentation: "sheet",
    sheet: { clientId: VANA_EMBED_CLIENT_ID, appName: "Lorebook", accountOrigin: accountOrigin ?? VANA_ACCOUNT_ORIGINS[defaultEnv] },
  });
  const done = connect.state.type === "done" ? connect.state : sheet.state.type === "done" ? sheet.state : null;
  const data = done ? done.result.data : null;

  // The originating tab owns the whole flow: create → status poll → read → ack.
  // Nothing is persisted, so if this tab is reloaded or evicted the flow does
  // not resume; the user restarts and the abandoned DCR expires. The only
  // launch-time concern here is surfacing the hidden Desktop QA fixture.
  useEffect(() => {
    if (isDesktopFixtureSearch(window.location.search)) setMode("desktop-saved-tracks");
  }, []);

  useEffect(() => {
    try {
      const search = window.location.search;
      const runtime = resolveLaunchRuntime(new URLSearchParams(search), defaultNetwork, defaultEnv);
      setNetwork(runtime.network);
      setAccountOrigin(resolveVanaAccountOrigin(runtime.env, search));
    } catch {
      setAccountOrigin(null);
    }
  }, [defaultEnv, defaultNetwork]);

  function chooseMode(next: LorebookMode) {
    if (next === mode) return;
    connect.reset();
    sheet.reset();
    setMode(next);
  }

  return (
    <main className="lorebook-shell">
      <NetworkSwitch defaultEnv={defaultEnv} defaultNetwork={defaultNetwork} />

      <header className="site-header">
        <span className="brand">
          <LogoMark />
          <span>Lorebook</span>
        </span>
        <span className="privacy-note"><LockIcon /> You choose every page</span>
      </header>

      <section className="hero">
        <p className="kicker">Your data, told back to you</p>
        <h1>Meet the version of you hiding in plain sight.</h1>
        <p className="hero-copy">
          Lorebook turns patterns from the data you approve into a small, surprising portrait.
          Nothing is posted. Nothing is read without asking.
        </p>
      </section>

      <section className="workspace" aria-label="Create your Lorebook">
        <div className="chapter-picker">
          <SectionHeading number="01" label="Choose a chapter" title="How deep should we read?" />
          <div className="chapter-options">
            {mode === "desktop-saved-tracks" ? (
              <div className="chapter-option selected" data-testid="desktop-saved-tracks-fixture">
                <span className="chapter-radio" aria-hidden="true"><span /></span>
                <span className="chapter-content">
                  <span className="chapter-eyebrow">Desktop E2E fixture</span>
                  <strong>Your liked-song library</strong>
                  <span>Import a missing private Spotify scope through Vana Desktop.</span>
                  <small>Spotify saved tracks · Dev and Moksha only</small>
                </span>
              </div>
            ) : null}
            {mode !== "desktop-saved-tracks" ? (Object.keys(CHAPTERS[network]) as LorebookMode[]).map((chapterMode) => {
              const chapter = CHAPTERS[network][chapterMode];
              const selected = chapterMode === mode;
              return (
                <button
                  className={`chapter-option${selected ? " selected" : ""}`}
                  type="button"
                  key={chapterMode}
                  onClick={() => chooseMode(chapterMode)}
                  aria-pressed={selected}
                >
                  <span className="chapter-radio" aria-hidden="true"><span /></span>
                  <span className="chapter-content">
                    <span className="chapter-eyebrow">{chapter.eyebrow}</span>
                    <strong>{chapter.title}</strong>
                    <span>{chapter.description}</span>
                    <small>{chapter.source} · {chapter.promise}</small>
                  </span>
                </button>
              );
            }) : null}
          </div>
        </div>

        <div className="portrait-stage">
          <SectionHeading number="02" label="Your portrait" title={data ? "A first page, written" : "Waiting for your signal"} light />
          <div className="portrait-card">
            {data ? <LoreResult data={data} /> : <EmptyPortrait mode={mode} />}
          </div>
          <ConnectAction
            connect={connect}
            mode={mode}
            network={network}
            defaultEnv={defaultEnv}
            defaultNetwork={defaultNetwork}
          />
          {mode === "deep" && network === "mainnet" && connect.state.type === "idle" && accountOrigin && isVanaSheetEnabled() ? <SheetConnectAction sheet={sheet} /> : null}
        </div>
      </section>

      <footer>
        <p>Lorebook reads only the data types shown above, through Vana.</p>
        <p>Built to be curious, never nosy.</p>
      </footer>
    </main>
  );
}

/**
 * Dev affordance. Lorebook uses the server-configured default when the URL says
 * nothing. Changing the runtime is a full navigation on purpose: the SDK
 * controller is keyed by env/network, so every in-memory flow state must be
 * dropped with it.
 */
function NetworkSwitch({
  defaultEnv,
  defaultNetwork,
}: {
  defaultEnv: VanaRuntime["env"];
  defaultNetwork: VanaRuntime["network"];
}) {
  const [runtime, setRuntime] = useState<VanaRuntime | "invalid" | null>(null);
  const [journey, setJourney] = useState<LorebookJourney | undefined>(undefined);

  useEffect(() => {
    const search = window.location.search;
    try {
      setRuntime(
        resolveLaunchRuntime(
          new URLSearchParams(search),
          defaultNetwork,
          defaultEnv,
        ),
      );
    } catch {
      setRuntime("invalid");
    }
    if (isDesktopFixtureSearch(search)) setJourney("desktop-saved-tracks");
  }, [defaultEnv, defaultNetwork]);

  const selected = runtime && runtime !== "invalid" ? runtimeOptionId(runtime) : null;
  const tone = runtime === null ? "pending" : selected ?? "custom";
  const offMenu =
    runtime === "invalid"
      ? "Invalid URL"
      : runtime && selected === null
        ? `${runtime.env} · ${runtime.network}`
        : null;

  return (
    <div className={`network-switch ${tone}`} data-testid="network-switch">
      <span className="network-dot" aria-hidden="true" />
      <label htmlFor="network-switch-select">Network</label>
      <select
        id="network-switch-select"
        value={selected ?? ""}
        disabled={runtime === null}
        onChange={(event) => {
          const next = RUNTIME_OPTIONS.find((option) => option.id === event.target.value);
          if (next) window.location.assign(buildRuntimeSwitchPath(next.runtime, journey));
        }}
      >
        {runtime === null ? <option value="">Checking…</option> : null}
        {offMenu ? <option value="">{offMenu}</option> : null}
        {RUNTIME_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>{option.label}</option>
        ))}
      </select>
    </div>
  );
}

function SectionHeading({ number, label, title, light = false }: { number: string; label: string; title: string; light?: boolean }) {
  return <div className={`section-heading${light ? " light" : ""}`}><span>{number}</span><div><p>{label}</p><h2>{title}</h2></div></div>;
}

function EmptyPortrait({ mode }: { mode: LorebookJourney }) {
  return (
    <div className="empty-portrait">
      <div className={`portrait-orbit ${mode}`} aria-hidden="true">
        <span className="orbit-dot one" /><span className="orbit-dot two" /><span className="orbit-dot three" />
        <LogoMark />
      </div>
      <p>{mode === "quick" ? "A small signal is enough to begin." : mode === "desktop-saved-tracks" ? "Your liked songs are waiting in Desktop." : "Your recurring questions leave a constellation."}</p>
    </div>
  );
}

function LoreResult({ data }: { data: LorebookSnapshot }) {
  if (data.kind === "quick") {
    const { spotify, savedTracks, playlists, playlistTracks, topArtists, topTracks, recentlyPlayed } = data;
    const full = [savedTracks, playlists, playlistTracks, topArtists, topTracks, recentlyPlayed].some((part) => part !== null);
    const topArtist = savedTracks?.topArtists[0];
    return (
      <article className="lore-result">
        <p className="result-label">{full ? "Listening rhythm" : "Public rhythm"}</p>
        {spotify ? (
          <div className="identity-row">
            <div className="result-monogram">{spotify.displayName.charAt(0).toUpperCase() || "♪"}</div>
            <div><h3>{spotify.displayName}</h3><p>{full && spotify.followers != null ? `${spotify.followers.toLocaleString()} followers` : "Your public music self has entered the story."}</p></div>
          </div>
        ) : <h3>Your music has entered the story.</h3>}
        <div className="metric-row">
          {savedTracks ? <Metric value={savedTracks.total} label="saved tracks" /> : null}
          {playlists ? <Metric value={playlists.total} label="playlists" /> : null}
          {playlistTracks !== null ? <Metric value={playlistTracks} label="playlist tracks" /> : null}
          {spotify && !full ? <Metric value={spotify.followers} label="followers" /> : null}
          {spotify && !full ? <Metric value={spotify.following} label="following" /> : null}
        </div>
        {topArtists?.names.length
          ? <ResultList label="Among your top artists" items={topArtists.names} />
          : <ResultList label="Artists you save most" items={savedTracks?.topArtists.map((artist) => artist.name)} />}
        {topTracks?.tracks.length
          ? <ResultList label="Among your top tracks" items={topTracks.tracks.map(trackLabel)} />
          : <ResultList label="Latest saves" items={savedTracks?.recentTracks.map(trackLabel)} />}
        {recentlyPlayed?.names.length
          ? <ResultList label="Played recently" items={recentlyPlayed.names} />
          : <ResultList label="Biggest playlists" items={playlists?.names} />}
        <ResultList label="Your sound" items={topArtists?.genres} />
        <p className="result-voice">{topArtist && topArtist.tracks > 1
          ? `You keep coming back to ${topArtist.name}: ${topArtist.tracks.toLocaleString()} saved tracks and counting.`
          : topArtists?.names.length
            ? `${topArtists.names[0]} leads your story${topArtists.genres.length ? `, written in ${topArtists.genres[0]}` : ""}.`
            : topArtists
              ? "Spotify has not ranked your artists yet. Play a little more and come back."
              : "A social listener: collecting people and being collected in return."}</p>
      </article>
    );
  }

  if (data.kind === "desktop-fixture") {
    return (
      <article className="lore-result">
        <p className="result-label">Desktop import verified</p>
        <h3>Your liked-song library made the round trip.</h3>
        <div className="metric-row">
          <Metric value={data.savedTracks.total} label="liked songs" />
          <Metric value={data.savedTracks.recentTracks.length} label="tracks sampled" />
        </div>
        <div className="theme-cloud">
          {data.savedTracks.recentTracks.map((track) => (
            <span key={`${track.name}:${track.artist}`}>{track.name} · {track.artist}</span>
          ))}
        </div>
        <p className="result-voice">Paid Personal Server read completed.</p>
      </article>
    );
  }

  const { conversations: lore, usage } = data;
  const messages = data.messages ?? lore?.totalMessages ?? null;
  const setup = [
    data.plan ? `${data.plan} plan` : null,
    countLabel(data.customGpts, "custom GPT", "custom GPTs"),
    countLabel(data.memories, "memory", "memories"),
    data.customInstructions ? "Custom instructions set" : null,
    countLabel(data.sharedConversations, "shared chat", "shared chats"),
    countLabel(data.tenureMonths, "month on ChatGPT", "months on ChatGPT"),
  ].filter((item) => item !== null);
  return (
    <article className="lore-result">
      <p className="result-label">Curiosity map</p>
      <h3>You keep pulling on interesting threads.</h3>
      <div className="metric-row">
        {lore ? <Metric value={lore.totalConversations} label="conversations" /> : null}
        {messages !== null ? <Metric value={messages} label="messages" /> : null}
        {usage ? <Metric value={usage.activeDays} label="active days" /> : null}
      </div>
      <ResultList label="Words in your titles" items={lore?.themes} />
      <ResultList label="Your setup" items={setup} />
      <p className="result-voice">{usage && usage.longestStreakDays > 1 ? `Your longest run of curiosity: ${usage.longestStreakDays.toLocaleString()} days in a row.` : "Your chats read like a workshop with the lights always on."}</p>
    </article>
  );
}

function trackLabel(track: { name: string; artist: string }): string {
  return `${track.name} · ${track.artist}`;
}

/** Null when there is nothing to count, so the page leaves the chip out. */
function countLabel(count: number | null, one: string, many: string): string | null {
  return count ? `${count.toLocaleString()} ${count === 1 ? one : many}` : null;
}

/** One labelled row of chips. Renders nothing when the data holds none. */
function ResultList({ label, items }: { label: string; items: string[] | undefined }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="result-list">
      <p>{label}</p>
      <div className="theme-cloud">{items.map((item, index) => <span key={`${index}:${item}`}>{item}</span>)}</div>
    </div>
  );
}

function Metric({ value, label }: { value: number | null; label: string }) {
  return <div className="metric"><strong>{value == null ? "—" : value.toLocaleString()}</strong><span>{label}</span></div>;
}

function ConnectAction({
  connect,
  mode,
  network,
  defaultEnv,
  defaultNetwork,
}: {
  connect: ReturnType<typeof useDirectVanaConnect<LorebookSnapshot>>;
  mode: LorebookJourney;
  network: VanaRuntime["network"];
  defaultEnv: VanaRuntime["env"];
  defaultNetwork: VanaRuntime["network"];
}) {
  const state = connect.state;
  // Mobile-deep: after asynchronous DCR creation the SDK exposes the single
  // continuation URL. The original click's iOS user activation cannot be
  // trusted across the await, so it is never launched automatically — the user
  // taps one explicit primary link that opens Vana in a separate context while
  // this tab keeps polling.
  const mobileContinuationUrl =
    state.type === "ready_to_open" ? state.mobileContinuationUrl : null;
  // Desktop/light: preserve the synchronous popup contract. When the popup is
  // blocked, surface the universal HTTPS approval URL as manual recovery.
  const approvalRecoveryUrl =
    state.type === "awaiting_approval" && state.popupBlocked ? state.request.approvalUrl : null;
  const [handoff, setHandoff] = useState<Handoff>("none");
  const [retryNotice, setRetryNotice] = useState<RetryNotice>(null);
  const [retryPending, setRetryPending] = useState(false);
  const returningFromVana = handoff === "returned" && mobileContinuationUrl !== null;
  const errorDetail = state.type === "error" && state.error instanceof LorebookRequestError
    ? state.error.detail
    : undefined;

  // Any move off `ready_to_open` (poll landed, reset, restart) ends the handoff.
  useEffect(() => {
    if (state.type !== "ready_to_open") setHandoff("none");
  }, [state.type]);

  useEffect(() => {
    if (state.type === "idle" || state.type === "done" || state.type === "error") {
      setRetryNotice(null);
    }
  }, [state.type]);

  useEffect(() => {
    if (handoff !== "opened") return;
    // `visibilitychange` covers the normal app-to-Safari return; `pageshow`
    // covers a bfcache restore, where visibility may never flip.
    const noteReturn = () => {
      if (document.visibilityState === "visible") setHandoff("returned");
    };
    document.addEventListener("visibilitychange", noteReturn);
    window.addEventListener("pageshow", noteReturn);
    return () => {
      document.removeEventListener("visibilitychange", noteReturn);
      window.removeEventListener("pageshow", noteReturn);
    };
  }, [handoff]);

  async function retryRead() {
    setRetryPending(true);
    setRetryNotice(null);
    try {
      const outcome = await connect.retryRead();
      if (outcome === "fresh_approval_required") {
        setRetryNotice(outcome);
      }
    } catch (error) {
      console.error("[lorebook] Read retry failed", error);
    } finally {
      setRetryPending(false);
    }
  }

  if (state.type === "done") {
    return <button className="secondary-button reset-button" type="button" onClick={() => connect.reset()}>Write another page</button>;
  }

  return (
    <div className="connect-action" aria-live="polite">
      <p>{statusCopy(state, Boolean(mobileContinuationUrl), Boolean(approvalRecoveryUrl), mode, network, returningFromVana, retryNotice)}</p>
      {mobileContinuationUrl ? (
        returningFromVana ? (
          <>
            <button className="primary-button loading" type="button" disabled><span className="spinner" />Getting your data…</button>
            <a className="secondary-button" href={mobileContinuationUrl} target="_blank" rel="noreferrer" onClick={() => setHandoff("opened")}>Didn’t finish? Open Vana again</a>
          </>
        ) : (
          <a className="primary-button" href={mobileContinuationUrl} target="_blank" rel="noreferrer" onClick={() => setHandoff("opened")}>Open Vana<ArrowIcon /></a>
        )
      ) : null}
      {approvalRecoveryUrl ? (
        <a className="secondary-button" href={approvalRecoveryUrl} target="_blank" rel="noreferrer">Open Vana approval</a>
      ) : null}
      {state.type === "idle" ? <button className="primary-button" type="button" onClick={() => void connect.start()}>{mode === "desktop-saved-tracks" ? "Import my liked songs" : CHAPTERS[network][mode].action}<ArrowIcon /></button> : null}
      {SPINNER_STATES.includes(state.type) ? <button className="primary-button loading" type="button" disabled><span className="spinner" />{state.type === "reading" ? "Writing your page…" : "Waiting for Vana…"}</button> : null}
      {state.type === "error" ? <button className={`primary-button${retryPending ? " loading" : ""}`} type="button" disabled={retryPending} onClick={() => void retryRead()}>{retryPending ? <><span className="spinner" />Trying that read again…</> : <>Try that again<ArrowIcon /></>}</button> : null}
      <details className="connection-details">
        <summary>Connection details</summary>
        <dl><div><dt>Journey</dt><dd>{mode}</dd></div><div><dt>State</dt><dd>{state.type}</dd></div>{errorDetail ? <div><dt>Reason</dt><dd>{errorDetail}</dd></div> : null}<RuntimeDetails defaultEnv={defaultEnv} defaultNetwork={defaultNetwork} /></dl>
      </details>
    </div>
  );
}

/** The in-page sheet's button: the sheet itself shows sign-in and consent. */
function SheetConnectAction({ sheet }: { sheet: ReturnType<typeof useDirectVanaConnect<LorebookSnapshot>> }) {
  const state = sheet.state;
  if (state.type === "done") return null;
  if (state.type === "awaiting_approval" && state.popupBlocked) {
    // The sheet could not run on this page; the approval link still finishes it.
    return <a className="secondary-button" href={state.request.approvalUrl} target="_blank" rel="noreferrer">Open Vana approval</a>;
  }
  if (state.type === "awaiting_approval" || state.type === "reading") {
    const label =
      state.type === "reading"
        ? "Writing your page…"
        : state.sheet?.progress
          ? "Vana is collecting your data…"
          : state.sheet?.completion
            ? "Getting your data from Vana…"
            : "Connecting with Vana…";
    return <button className="secondary-button loading" type="button" disabled><span className="spinner" />{label}</button>;
  }
  return (
    <button className="secondary-button" type="button" disabled={state.type === "creating"} onClick={() => void sheet.start()}>
      {state.type === "error" ? "Try Connect with Vana again" : "Connect with Vana"}
    </button>
  );
}

function statusCopy(state: ReturnType<typeof useDirectVanaConnect<LorebookSnapshot>>["state"], hasMobileContinuation: boolean, hasApprovalRecovery: boolean, mode: LorebookJourney, network: VanaRuntime["network"], returningFromVana = false, retryNotice: RetryNotice = null): string {
  const type = state.type;
  if (retryNotice === "fresh_approval_required") return "Your earlier approval can’t be reused. Review this request in Vana and approve it again.";
  if (returningFromVana) return "Welcome back—we’re picking up what you approved in Vana. This takes a few seconds.";
  if (hasMobileContinuation) return "Open Vana to review this request, then come back to this tab.";
  if (hasApprovalRecovery) return "Vana approval is ready. Open it to continue.";
  if (type === "idle") return mode === "desktop-saved-tracks" ? "We’ll ask Vana Desktop for your Spotify saved tracks." : CHAPTERS[network][mode].idle;
  if (type === "creating") return "Opening a private data request…";
  // The owner's Personal Server can run inside the Vana tab, and then every read needs that tab.
  const keepTabOpen = network === "moksha" ? " Keep the Vana tab open until your page appears. A large history can take a few minutes." : "";
  if (type === "awaiting_approval") return `Approve the request in Vana, then come back here.${keepTabOpen}`;
  if (type === "reading") return `Reading only what you approved…${keepTabOpen}`;
  if (type === "error") {
    if (state.error instanceof LorebookRequestError) {
      return readFailureCopy(state.error.kind, Boolean(state.error.detail));
    }
    return readFailureCopy(undefined);
  }
  return "";
}

function RuntimeDetails({
  defaultEnv,
  defaultNetwork,
}: {
  defaultEnv: VanaRuntime["env"];
  defaultNetwork: VanaRuntime["network"];
}) {
  const [runtime, setRuntime] = useState<VanaRuntime | "invalid">({
    env: defaultEnv,
    network: defaultNetwork,
  });
  useEffect(() => {
    try {
      setRuntime(
        resolveLaunchRuntime(
          new URLSearchParams(window.location.search),
          defaultNetwork,
          defaultEnv,
        ),
      );
    } catch {
      setRuntime("invalid");
    }
  }, [defaultEnv, defaultNetwork]);
  if (runtime === "invalid") return <div><dt>Runtime</dt><dd>invalid</dd></div>;
  return <><div><dt>Environment</dt><dd>{runtime.env}</dd></div><div><dt>Network</dt><dd>{runtime.network}</dd></div></>;
}

function LogoMark() {
  return <svg className="logo-mark" viewBox="0 0 40 40" aria-hidden="true"><path d="M8 7.5c7.5 0 12 3.8 12 10.2C20 11.3 24.5 7.5 32 7.5v24c-7.5 0-12 2.3-12 6-0.1-3.7-4.5-6-12-6v-24Z" fill="currentColor"/><path d="M20 17.7v19.8" stroke="var(--paper)" strokeWidth="1.6"/></svg>;
}

function LockIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="8" width="11" height="8" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M7 8V6a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg>;
}

function ArrowIcon() {
  return <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h11M11 6l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isDesktopFixtureSearch(search: string): boolean {
  try {
    const params = new URLSearchParams(search);
    return resolveFixtureJourney(params) === "desktop-saved-tracks";
  } catch {
    return false;
  }
}
