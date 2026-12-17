import { normalizeDisplayField } from "@/lib/display-field";
import { pdppRecords } from "@/lib/pdpp-records";

type RecordValue = Record<string, unknown>;

export type SpotifyTopArtists = { names: string[]; genres: string[] };
export type SpotifyTopTracks = { tracks: { name: string; artist: string }[] };
export type SpotifyRecentlyPlayed = {
  /** Playlists, albums and artists played lately, not single plays. */
  total: number;
  /** Names of the latest ones that another approved stream names. */
  names: string[];
};

/**
 * Maps `pdpp.spotify.top_artists`. Spotify ranks these rows, but the rows carry
 * no rank and a Personal Server returns them in key order. So the artists with
 * the most top tracks come first, then the ones in both time ranges.
 */
export function mapSpotifyTopArtists(artists: unknown, tracks?: unknown): SpotifyTopArtists {
  const topTracks = new Map<string, number>();
  for (const row of pdppRecords(tracks) ?? []) {
    for (const name of artistNames(row)) topTracks.set(name, (topTracks.get(name) ?? 0) + 1);
  }
  const ranked = byRanges(pdppRecords(artists) ?? []);
  return {
    names: [...ranked]
      .sort((a, b) => (topTracks.get(b.name) ?? 0) - (topTracks.get(a.name) ?? 0))
      .slice(0, 5)
      .map(({ name }) => name),
    genres: topGenres(ranked.map(({ row }) => row)),
  };
}

/** The genres most of the top artists share, most common first, ties by name. */
function topGenres(artists: RecordValue[]): string[] {
  const counts = new Map<string, number>();
  for (const artist of artists) {
    const genres = Array.isArray(artist.genres) ? artist.genres : [];
    for (const genre of new Set(genres.flatMap((value) => displayName(value) ?? []))) {
      counts.set(genre, (counts.get(genre) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([genre]) => genre);
}

/** Maps `pdpp.spotify.top_tracks`. Tracks in both time ranges come first. */
export function mapSpotifyTopTracks(data: unknown): SpotifyTopTracks {
  return {
    tracks: byRanges(pdppRecords(data) ?? [])
      .slice(0, 3)
      .map(({ name, row }) => ({ name, artist: artistNames(row)[0] ?? "Unknown artist" })),
  };
}

/**
 * Maps `pdpp.spotify.recently_played_contexts`. Its rows hold only Spotify URIs,
 * so `named` supplies the streams whose rows carry a `uri` and a `name`.
 */
export function mapSpotifyRecentlyPlayed(data: unknown, named: unknown[]): SpotifyRecentlyPlayed {
  const names = new Map<unknown, string>();
  for (const row of named.flatMap((body) => pdppRecords(body) ?? [])) {
    const name = displayName(row.name);
    if (name && typeof row.uri === "string") names.set(row.uri, name);
  }
  const contexts = pdppRecords(data) ?? [];
  return {
    total: contexts.length,
    names: [...contexts]
      .sort((a, b) => numberOrZero(b.last_played_time) - numberOrZero(a.last_played_time))
      .flatMap((context) => names.get(context.uri) ?? [])
      .slice(0, 3),
  };
}

/** One entry per `id`, most time ranges first, then by name. */
function byRanges(rows: RecordValue[]): { name: string; row: RecordValue }[] {
  const entries = new Map<unknown, { name: string; row: RecordValue; ranges: number }>();
  for (const row of rows) {
    const name = displayName(row.name);
    if (!name) continue;
    const entry = entries.get(row.id);
    if (entry) entry.ranges += 1;
    else entries.set(row.id, { name, row, ranges: 1 });
  }
  return [...entries.values()].sort((a, b) => b.ranges - a.ranges || a.name.localeCompare(b.name));
}

function artistNames(row: RecordValue): string[] {
  const names = Array.isArray(row.artist_names) ? row.artist_names : [];
  return names.flatMap((value) => displayName(value) ?? []);
}

function displayName(value: unknown): string | null {
  return typeof value === "string" ? normalizeDisplayField(value) : null;
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
