import type { VanaRuntime } from "./runtime";

export type VanaAppDefinition = {
  id: string;
  name: string;
  /**
   * Primary `source_id` sent on the data-connection request. A DCR carries a
   * single source_id; the requested `scopes` may span sources, and the single
   * grant the approval mints (one grant per user + app) covers all of them.
   */
  source: string;
  /**
   * Every scope requested together in ONE data-connection request. Requesting
   * all scopes at once makes the approval mint ONE grant that covers them all,
   * so a later approval never overwrites an earlier grant's scopes. Splitting
   * these into separate DCRs is what triggers the scope-overwrite collision
   * (BUI-732): the grant is keyed by (user, app) only, and each approval
   * REPLACES its scopes.
   */
  scopes: readonly string[];
  /** Offer Vana Mobile a one-time callback, for data the browser cannot collect. */
  mobileDelivery?: boolean;
};

export const SPOTIFY_PROFILE_SCOPE = "spotify.profile";
export const SPOTIFY_SAVED_TRACKS_SCOPE = "spotify.savedTracks";
export const CHATGPT_CONVERSATIONS_SCOPE = "chatgpt.conversations";

/**
 * Every stream Vana's remote collector emits for the two sources, as PDPP scope
 * keys (`pdpp.<source>.<stream>`). The lists are the `scopes` of its connectors:
 * vana-com/remote-scraping-service origin/main 380b0a28,
 * `connectors/spotify/spotify.json` and `connectors/chatgpt/chatgpt.json`.
 * Vana Web's own Sources pages collect fewer. A key that is not in those files
 * can never be collected, so the request would never become ready.
 */
export const PDPP_SPOTIFY_PROFILE_SCOPE = "pdpp.spotify.profile";
export const PDPP_SPOTIFY_PLAYLISTS_SCOPE = "pdpp.spotify.playlists";
export const PDPP_SPOTIFY_PLAYLIST_ITEMS_SCOPE = "pdpp.spotify.playlist_items";
export const PDPP_SPOTIFY_SAVED_TRACKS_SCOPE = "pdpp.spotify.saved_tracks";
export const PDPP_SPOTIFY_RECENT_CONTEXTS_SCOPE = "pdpp.spotify.recently_played_contexts";
export const PDPP_SPOTIFY_TOP_ARTISTS_SCOPE = "pdpp.spotify.top_artists";
export const PDPP_SPOTIFY_TOP_TRACKS_SCOPE = "pdpp.spotify.top_tracks";
export const PDPP_CHATGPT_CONVERSATIONS_SCOPE = "pdpp.chatgpt.conversations";
export const PDPP_CHATGPT_MESSAGES_SCOPE = "pdpp.chatgpt.messages";
export const PDPP_CHATGPT_MEMORIES_SCOPE = "pdpp.chatgpt.memories";
export const PDPP_CHATGPT_CUSTOM_GPTS_SCOPE = "pdpp.chatgpt.custom_gpts";
export const PDPP_CHATGPT_CUSTOM_INSTRUCTIONS_SCOPE = "pdpp.chatgpt.custom_instructions";
export const PDPP_CHATGPT_SHARED_CONVERSATIONS_SCOPE = "pdpp.chatgpt.shared_conversations";
export const PDPP_CHATGPT_ACCOUNT_PLAN_SCOPE = "pdpp.chatgpt.account_plan";
export const PDPP_CHATGPT_ACCOUNT_PROFILE_SCOPE = "pdpp.chatgpt.account_profile";
export const PDPP_CHATGPT_USAGE_SUMMARY_SCOPE = "pdpp.chatgpt.usage_summary";

export const DESKTOP_SAVED_TRACKS_FIXTURE = "spotify-saved-tracks";

/** Mainnet quick read: Web's public-profile form can complete this one scope. */
export const LOREBOOK_QUICK_APP: VanaAppDefinition = {
  id: "lorebook-quick-read",
  name: "Lorebook",
  source: sourceFromScope(SPOTIFY_PROFILE_SCOPE),
  scopes: [SPOTIFY_PROFILE_SCOPE],
};

/** Mainnet deep cut: Vana Desktop or Mobile collects this scope. */
export const LOREBOOK_DEEP_APP: VanaAppDefinition = {
  id: "lorebook-deep-read",
  name: "Lorebook",
  source: sourceFromScope(CHATGPT_CONVERSATIONS_SCOPE),
  scopes: [CHATGPT_CONVERSATIONS_SCOPE],
  mobileDelivery: true,
};

/**
 * Every Spotify stream Vana collects. The portrait maps each one it is given;
 * the Moksha request asks only for the top artists (below).
 */
export const PDPP_SPOTIFY_STREAM_SCOPES = [
  PDPP_SPOTIFY_PROFILE_SCOPE,
  PDPP_SPOTIFY_PLAYLISTS_SCOPE,
  PDPP_SPOTIFY_PLAYLIST_ITEMS_SCOPE,
  PDPP_SPOTIFY_SAVED_TRACKS_SCOPE,
  PDPP_SPOTIFY_RECENT_CONTEXTS_SCOPE,
  PDPP_SPOTIFY_TOP_ARTISTS_SCOPE,
  PDPP_SPOTIFY_TOP_TRACKS_SCOPE,
] as const;

/**
 * Moksha quick read: the Spotify top artists only. Collecting a large library
 * (playlist tracks above all) took minutes on Vana's remote collector, too long
 * for a demo. Top artists is a bounded ranking (at most 100 rows per time
 * window), so it stays fast, and it says more about a person than the profile.
 */
export const LOREBOOK_SPOTIFY_APP: VanaAppDefinition = {
  id: "lorebook-spotify",
  name: "Lorebook",
  source: "spotify",
  scopes: [PDPP_SPOTIFY_TOP_ARTISTS_SCOPE],
};

/** Moksha deep cut: every ChatGPT stream Vana collects, in one request. */
export const LOREBOOK_CHATGPT_APP: VanaAppDefinition = {
  id: "lorebook-chatgpt",
  name: "Lorebook",
  source: "chatgpt",
  scopes: [
    PDPP_CHATGPT_CONVERSATIONS_SCOPE,
    PDPP_CHATGPT_MESSAGES_SCOPE,
    PDPP_CHATGPT_MEMORIES_SCOPE,
    PDPP_CHATGPT_CUSTOM_GPTS_SCOPE,
    PDPP_CHATGPT_CUSTOM_INSTRUCTIONS_SCOPE,
    PDPP_CHATGPT_SHARED_CONVERSATIONS_SCOPE,
    PDPP_CHATGPT_ACCOUNT_PLAN_SCOPE,
    PDPP_CHATGPT_ACCOUNT_PROFILE_SCOPE,
    PDPP_CHATGPT_USAGE_SUMMARY_SCOPE,
  ],
};

/** Hidden dev/Moksha fixture used only to prove a real Desktop collection. */
export const LOREBOOK_DESKTOP_FIXTURE_APP: VanaAppDefinition = {
  id: "lorebook-desktop-saved-tracks-fixture",
  name: "Lorebook",
  source: sourceFromScope(SPOTIFY_SAVED_TRACKS_SCOPE),
  scopes: [SPOTIFY_SAVED_TRACKS_SCOPE],
};

export const LOREBOOK_APPS = [
  LOREBOOK_QUICK_APP,
  LOREBOOK_DEEP_APP,
  LOREBOOK_SPOTIFY_APP,
  LOREBOOK_CHATGPT_APP,
  LOREBOOK_DESKTOP_FIXTURE_APP,
] as const;

export type LorebookMode = "quick" | "deep";
export type LorebookJourney = LorebookMode | "desktop-saved-tracks";

/**
 * The network picks the scope set, as it picks the Vana app that approves it.
 * Moksha (`app-dev.vana.org`) asks for every stream Vana collects. Mainnet
 * keeps the two legacy scopes until the full set is proved there.
 */
export function appForJourney(
  journey: LorebookJourney,
  network: VanaRuntime["network"],
): VanaAppDefinition {
  if (journey === "desktop-saved-tracks") return LOREBOOK_DESKTOP_FIXTURE_APP;
  if (network === "moksha") {
    return journey === "deep" ? LOREBOOK_CHATGPT_APP : LOREBOOK_SPOTIFY_APP;
  }
  return journey === "deep" ? LOREBOOK_DEEP_APP : LOREBOOK_QUICK_APP;
}

export function appForId(id: string): VanaAppDefinition | null {
  return LOREBOOK_APPS.find((app) => app.id === id) ?? null;
}

export const REQUEST_BINDING_TTL_MS = 60 * 60 * 1000;

/** Derive the source id from a scope (`"spotify.profile"` → `"spotify"`). */
export function sourceFromScope(scope: string): string {
  const dot = scope.indexOf(".");
  return dot === -1 ? scope : scope.slice(0, dot);
}
