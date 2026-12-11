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
 * The streams Vana Web collects in the browser, as PDPP scope keys
 * (`pdpp.<source>.<stream>`). Web sends exactly the scopes its catalog lists for
 * a source (unity-surfaces `packages/app-core/src/platform/source-list.ts`,
 * through `apps/web/src/features/sources/remote-source-scopes.ts`). The remote
 * collector itself knows more streams, such as top artists and custom
 * instructions. Do not add those here until Web lists them: nothing in the
 * browser would save them, so Vana would send the person to Vana Desktop.
 */
export const PDPP_SPOTIFY_PLAYLISTS_SCOPE = "pdpp.spotify.playlists";
export const PDPP_SPOTIFY_PROFILE_SCOPE = "pdpp.spotify.profile";
export const PDPP_SPOTIFY_SAVED_TRACKS_SCOPE = "pdpp.spotify.saved_tracks";
export const PDPP_CHATGPT_CONVERSATIONS_SCOPE = "pdpp.chatgpt.conversations";
export const PDPP_CHATGPT_MEMORIES_SCOPE = "pdpp.chatgpt.memories";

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

/** Moksha quick read: every Spotify stream Web collects, in one request. */
export const LOREBOOK_SPOTIFY_APP: VanaAppDefinition = {
  id: "lorebook-spotify",
  name: "Lorebook",
  source: "spotify",
  scopes: [
    PDPP_SPOTIFY_PLAYLISTS_SCOPE,
    PDPP_SPOTIFY_PROFILE_SCOPE,
    PDPP_SPOTIFY_SAVED_TRACKS_SCOPE,
  ],
};

/** Moksha deep cut: every ChatGPT stream Web collects, in one request. */
export const LOREBOOK_CHATGPT_APP: VanaAppDefinition = {
  id: "lorebook-chatgpt",
  name: "Lorebook",
  source: "chatgpt",
  scopes: [PDPP_CHATGPT_CONVERSATIONS_SCOPE, PDPP_CHATGPT_MEMORIES_SCOPE],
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
 * Moksha (`app-dev.vana.org`) asks for the full browser-collected set. Mainnet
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
