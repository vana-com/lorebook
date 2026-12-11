import { normalizeDisplayField } from "@/lib/display-field";
import { isRecord, pdppRecords } from "@/lib/pdpp-records";

export type SpotifySavedTracks = {
  total: number;
  recentTracks: { name: string; artist: string }[];
  /** Artists with the most saved tracks, most first. */
  topArtists: { name: string; tracks: number }[];
};

/** Maps `spotify.savedTracks` and the `pdpp.spotify.saved_tracks` stream. */
export function mapSpotifySavedTracks(data: unknown): SpotifySavedTracks {
  const records = pdppRecords(data);
  const payload = records ? null : unwrap(data);
  const tracks = records
    ? [...records].sort((a, b) => timestamp(b.added_at) - timestamp(a.added_at))
    : Array.isArray(payload?.savedTracks)
      ? payload.savedTracks.filter(isRecord)
      : [];
  const recentTracks = tracks.flatMap((track) => {
    const name = typeof track.name === "string" ? normalizeDisplayField(track.name) : null;
    return name ? [{ name, artist: artistNames(track)[0] ?? "Unknown artist" }] : [];
  }).slice(0, 3);
  const declaredTotal = typeof payload?.total === "number" ? payload.total : null;
  return {
    total: declaredTotal !== null && Number.isFinite(declaredTotal)
      ? Math.max(0, Math.trunc(declaredTotal))
      : tracks.length,
    recentTracks,
    topArtists: topArtists(tracks),
  };
}

function topArtists(tracks: Record<string, unknown>[]): SpotifySavedTracks["topArtists"] {
  const counts = new Map<string, number>();
  for (const track of tracks) {
    for (const name of new Set(artistNames(track))) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, saved]) => ({ name, tracks: saved }))
    .sort((a, b) => b.tracks - a.tracks || a.name.localeCompare(b.name))
    .slice(0, 5);
}

/** Legacy rows carry `artists: [{ name }]`; PDPP rows carry `artist_names`. */
function artistNames(track: Record<string, unknown>): string[] {
  const raw = Array.isArray(track.artist_names)
    ? track.artist_names
    : Array.isArray(track.artists)
      ? track.artists.map((artist) => (isRecord(artist) ? artist.name : null))
      : [];
  return raw.flatMap((value) => {
    const name = typeof value === "string" ? normalizeDisplayField(value) : null;
    return name ? [name] : [];
  });
}

function timestamp(value: unknown): number {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? 0 : time;
}

function unwrap(data: unknown): Record<string, unknown> | null {
  if (!isRecord(data)) return null;
  for (const key of ["spotify.savedTracks", "data", "result"]) {
    if (isRecord(data[key])) return data[key];
  }
  return data;
}
