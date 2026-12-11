import {
  countChatGptMessages,
  countRecords,
  hasCustomInstructions,
  mapChatGptPlan,
  mapChatGptTenureMonths,
  mapChatGptUsage,
  type ChatGptUsage,
} from "@/lib/chatgpt-account";
import { mapConversationLore, type ConversationLore } from "@/lib/chatgpt-conversations";
import {
  mapSpotifyRecentlyPlayed,
  mapSpotifyTopArtists,
  mapSpotifyTopTracks,
  type SpotifyRecentlyPlayed,
  type SpotifyTopArtists,
  type SpotifyTopTracks,
} from "@/lib/spotify-listening";
import { mapSpotifyPlaylists, type SpotifyPlaylists } from "@/lib/spotify-playlists";
import { mapSpotifyProfile, type SpotifyProfile } from "@/lib/spotify-profile";
import { mapSpotifySavedTracks, type SpotifySavedTracks } from "@/lib/spotify-saved-tracks";
import {
  CHATGPT_CONVERSATIONS_SCOPE,
  LOREBOOK_DESKTOP_FIXTURE_APP,
  PDPP_CHATGPT_ACCOUNT_PLAN_SCOPE,
  PDPP_CHATGPT_ACCOUNT_PROFILE_SCOPE,
  PDPP_CHATGPT_CONVERSATIONS_SCOPE,
  PDPP_CHATGPT_CUSTOM_GPTS_SCOPE,
  PDPP_CHATGPT_CUSTOM_INSTRUCTIONS_SCOPE,
  PDPP_CHATGPT_MEMORIES_SCOPE,
  PDPP_CHATGPT_MESSAGES_SCOPE,
  PDPP_CHATGPT_SHARED_CONVERSATIONS_SCOPE,
  PDPP_CHATGPT_USAGE_SUMMARY_SCOPE,
  PDPP_SPOTIFY_PLAYLIST_ITEMS_SCOPE,
  PDPP_SPOTIFY_PLAYLISTS_SCOPE,
  PDPP_SPOTIFY_PROFILE_SCOPE,
  PDPP_SPOTIFY_RECENT_CONTEXTS_SCOPE,
  PDPP_SPOTIFY_SAVED_TRACKS_SCOPE,
  PDPP_SPOTIFY_TOP_ARTISTS_SCOPE,
  PDPP_SPOTIFY_TOP_TRACKS_SCOPE,
  SPOTIFY_PROFILE_SCOPE,
  SPOTIFY_SAVED_TRACKS_SCOPE,
  type VanaAppDefinition,
} from "@/lib/vana/constants";

/**
 * Product-safe result from one approved Lorebook chapter. A null part was not
 * requested, or the owner has no data for it. Message, memory and custom
 * instruction text never enters a snapshot.
 */
export type LorebookSnapshot =
  | {
      kind: "quick";
      spotify: SpotifyProfile | null;
      savedTracks: SpotifySavedTracks | null;
      playlists: SpotifyPlaylists | null;
      playlistTracks: number | null;
      topArtists: SpotifyTopArtists | null;
      topTracks: SpotifyTopTracks | null;
      recentlyPlayed: SpotifyRecentlyPlayed | null;
    }
  | {
      kind: "deep";
      conversations: ConversationLore | null;
      messages: number | null;
      memories: number | null;
      customGpts: number | null;
      customInstructions: boolean | null;
      sharedConversations: number | null;
      plan: string | null;
      tenureMonths: number | null;
      usage: ChatGptUsage | null;
    }
  | { kind: "desktop-fixture"; savedTracks: SpotifySavedTracks };

/** Map the bodies one request returned, keyed by scope. */
export function mapLorebookSnapshot(
  app: VanaAppDefinition,
  data: Record<string, unknown>,
): LorebookSnapshot {
  for (const scope of Object.keys(data)) {
    if (!app.scopes.includes(scope)) throw new Error(`Lorebook cannot read ${scope} for ${app.id}.`);
  }
  function part<T>(scopes: string[], map: (body: unknown) => T): T | null {
    const scope = scopes.find((candidate) => candidate in data);
    return scope ? map(data[scope]) : null;
  }

  if (app.id === LOREBOOK_DESKTOP_FIXTURE_APP.id) {
    return {
      kind: "desktop-fixture",
      savedTracks: mapSpotifySavedTracks(data[SPOTIFY_SAVED_TRACKS_SCOPE]),
    };
  }
  if (app.source === "chatgpt") {
    return {
      kind: "deep",
      conversations: part(
        [PDPP_CHATGPT_CONVERSATIONS_SCOPE, CHATGPT_CONVERSATIONS_SCOPE],
        mapConversationLore,
      ),
      messages: part([PDPP_CHATGPT_MESSAGES_SCOPE], countChatGptMessages),
      memories: part([PDPP_CHATGPT_MEMORIES_SCOPE], countRecords),
      customGpts: part([PDPP_CHATGPT_CUSTOM_GPTS_SCOPE], countRecords),
      customInstructions: part([PDPP_CHATGPT_CUSTOM_INSTRUCTIONS_SCOPE], hasCustomInstructions),
      sharedConversations: part([PDPP_CHATGPT_SHARED_CONVERSATIONS_SCOPE], countRecords),
      plan: part([PDPP_CHATGPT_ACCOUNT_PLAN_SCOPE], mapChatGptPlan),
      tenureMonths: part([PDPP_CHATGPT_ACCOUNT_PROFILE_SCOPE], mapChatGptTenureMonths),
      usage: part([PDPP_CHATGPT_USAGE_SUMMARY_SCOPE], mapChatGptUsage),
    };
  }
  return {
    kind: "quick",
    spotify: part([PDPP_SPOTIFY_PROFILE_SCOPE, SPOTIFY_PROFILE_SCOPE], mapSpotifyProfile),
    savedTracks: part([PDPP_SPOTIFY_SAVED_TRACKS_SCOPE], mapSpotifySavedTracks),
    playlists: part([PDPP_SPOTIFY_PLAYLISTS_SCOPE], mapSpotifyPlaylists),
    playlistTracks: part([PDPP_SPOTIFY_PLAYLIST_ITEMS_SCOPE], countRecords),
    topArtists: part([PDPP_SPOTIFY_TOP_ARTISTS_SCOPE], (body) =>
      mapSpotifyTopArtists(body, data[PDPP_SPOTIFY_TOP_TRACKS_SCOPE]),
    ),
    topTracks: part([PDPP_SPOTIFY_TOP_TRACKS_SCOPE], mapSpotifyTopTracks),
    recentlyPlayed: part([PDPP_SPOTIFY_RECENT_CONTEXTS_SCOPE], (body) =>
      mapSpotifyRecentlyPlayed(body, [
        data[PDPP_SPOTIFY_PLAYLISTS_SCOPE],
        data[PDPP_SPOTIFY_TOP_ARTISTS_SCOPE],
      ]),
    ),
  };
}
