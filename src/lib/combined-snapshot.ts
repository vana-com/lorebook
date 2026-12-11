import { mapConversationLore, type ConversationLore } from "@/lib/chatgpt-conversations";
import { mapChatGptMemories, type ChatGptMemories } from "@/lib/chatgpt-memories";
import { mapSpotifyPlaylists, type SpotifyPlaylists } from "@/lib/spotify-playlists";
import { mapSpotifyProfile, type SpotifyProfile } from "@/lib/spotify-profile";
import { mapSpotifySavedTracks, type SpotifySavedTracks } from "@/lib/spotify-saved-tracks";
import {
  CHATGPT_CONVERSATIONS_SCOPE,
  LOREBOOK_DESKTOP_FIXTURE_APP,
  PDPP_CHATGPT_CONVERSATIONS_SCOPE,
  PDPP_CHATGPT_MEMORIES_SCOPE,
  PDPP_SPOTIFY_PLAYLISTS_SCOPE,
  PDPP_SPOTIFY_PROFILE_SCOPE,
  PDPP_SPOTIFY_SAVED_TRACKS_SCOPE,
  SPOTIFY_PROFILE_SCOPE,
  SPOTIFY_SAVED_TRACKS_SCOPE,
  type VanaAppDefinition,
} from "@/lib/vana/constants";

/**
 * Product-safe result from one approved Lorebook chapter. A null part was not
 * requested, or the owner has no data for it.
 */
export type LorebookSnapshot =
  | {
      kind: "quick";
      spotify: SpotifyProfile | null;
      savedTracks: SpotifySavedTracks | null;
      playlists: SpotifyPlaylists | null;
    }
  | { kind: "deep"; conversations: ConversationLore | null; memories: ChatGptMemories | null }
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
      memories: part([PDPP_CHATGPT_MEMORIES_SCOPE], mapChatGptMemories),
    };
  }
  return {
    kind: "quick",
    spotify: part([PDPP_SPOTIFY_PROFILE_SCOPE, SPOTIFY_PROFILE_SCOPE], mapSpotifyProfile),
    savedTracks: part([PDPP_SPOTIFY_SAVED_TRACKS_SCOPE], mapSpotifySavedTracks),
    playlists: part([PDPP_SPOTIFY_PLAYLISTS_SCOPE], mapSpotifyPlaylists),
  };
}
