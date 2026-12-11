import { normalizeDisplayField } from "@/lib/display-field";
import { pdppRecords } from "@/lib/pdpp-records";

export type SpotifyPlaylists = {
  total: number;
  names: string[];
};

/** Maps the `pdpp.spotify.playlists` stream. Largest playlists come first. */
export function mapSpotifyPlaylists(data: unknown): SpotifyPlaylists {
  const playlists = pdppRecords(data) ?? [];
  const names = [...playlists]
    .sort((a, b) => trackCount(b.track_count) - trackCount(a.track_count))
    .flatMap((playlist) => {
      const name = typeof playlist.name === "string" ? normalizeDisplayField(playlist.name) : null;
      return name ? [name] : [];
    });
  return { total: playlists.length, names: names.slice(0, 3) };
}

function trackCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
