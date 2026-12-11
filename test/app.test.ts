import { strict as assert } from "node:assert";
import test from "node:test";
import { mapLorebookSnapshot } from "../src/lib/combined-snapshot";
import { mapConversationLore } from "../src/lib/chatgpt-conversations";
import { mapSpotifyPlaylists } from "../src/lib/spotify-playlists";
import { mapSpotifyProfile } from "../src/lib/spotify-profile";
import { DISPLAY_FIELD_MAX_BYTES } from "../src/lib/display-field";
import { mapSpotifySavedTracks } from "../src/lib/spotify-saved-tracks";
import {
  LOREBOOK_CHATGPT_APP,
  LOREBOOK_DEEP_APP,
  LOREBOOK_DESKTOP_FIXTURE_APP,
  LOREBOOK_QUICK_APP,
  LOREBOOK_SPOTIFY_APP,
} from "../src/lib/vana/constants";

// PDPP stream rows as the connectors emit them. Field names and nullability come
// from vana-com/data-connectors at 308abe370f3c4a799c06444a5e393a4c9d8f4903, the
// commit the remote collector pins: connectors/spotify/schemas.ts:75-134 and
// connectors/chatgpt/schemas.ts. The read envelope wraps them as
// `{ data: { records } }`, and each row carries a `$pdpp` source marker.
function stream(source: string, rows: Record<string, unknown>[]) {
  const $pdpp = { sourceId: `https://registry.pdpp.dev/sources/${source}` };
  return { version: "1.0", data: { records: rows.map((row) => ({ ...row, $pdpp })) } };
}

const savedTrack = (id: string, name: string, artists: string[], added_at: string | null) => ({
  id,
  identity_unresolved: false,
  name,
  artist_names: artists,
  album_name: "Album",
  duration_ms: 201_000,
  popularity: null,
  added_at,
  isrc: null,
  uri: `spotify:track:${id}`,
  explicit: false,
  album_artist_names: artists,
});

const playlist = (id: string, name: string, track_count: number | null) => ({
  id,
  name,
  owner_id: "owner-private",
  owner_name: "Sam",
  public: true,
  collaborative: false,
  track_count,
  snapshot_id: null,
  description: null,
  uri: `spotify:playlist:${id}`,
  followers: null,
  images: [],
});

const SPOTIFY_STREAMS = {
  "pdpp.spotify.playlists": stream("spotify", [
    playlist("p1", "Short one", 3),
    playlist("p2", "Unknown size", null),
    playlist("p3", "Long one", 80),
  ]),
  "pdpp.spotify.profile": stream("spotify", [
    {
      id: "sam",
      display_name: "Sam",
      followers: 12,
      uri: "spotify:user:sam",
      images: ["https://i.scdn.co/image/sam"],
      following: null,
    },
  ]),
  "pdpp.spotify.saved_tracks": stream("spotify", [
    savedTrack("t1", "Oldest", ["Ada", "Bo"], "2024-01-01T00:00:00Z"),
    savedTrack("t2", "Newest", ["Ada"], "2026-01-01T00:00:00Z"),
    savedTrack("t3", "No date", [], null),
  ]),
};

const CHATGPT_STREAMS = {
  "pdpp.chatgpt.conversations": stream("chatgpt", [
    {
      id: "c1",
      title: "Garden planting plan",
      create_time: "2026-01-01T00:00:00Z",
      update_time: "2026-01-02T00:00:00Z",
      is_archived: false,
      is_starred: null,
      workspace_id: null,
      current_node: "n1",
      message_count_on_current_branch: 9,
      model_counts: null,
      gizmo_id: null,
    },
    { id: "c2", title: null, message_count_on_current_branch: null },
  ]),
  "pdpp.chatgpt.memories": stream("chatgpt", [
    {
      id: "m1",
      content: "private memory text",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: null,
      type: null,
    },
  ]),
};

test("maps the full Spotify set into one portrait without private row fields", () => {
  const snapshot = mapLorebookSnapshot(LOREBOOK_SPOTIFY_APP, SPOTIFY_STREAMS);
  assert.deepEqual(snapshot, {
    kind: "quick",
    spotify: {
      displayName: "Sam",
      followers: 12,
      following: null,
      imageUrl: "https://i.scdn.co/image/sam",
    },
    savedTracks: {
      total: 3,
      recentTracks: [
        { name: "Newest", artist: "Ada" },
        { name: "Oldest", artist: "Ada" },
        { name: "No date", artist: "Unknown artist" },
      ],
      topArtists: [{ name: "Ada", tracks: 2 }, { name: "Bo", tracks: 1 }],
    },
    playlists: { total: 3, names: ["Long one", "Short one", "Unknown size"] },
  });
  assert.ok(!JSON.stringify(snapshot).includes("owner-private"));
});

test("maps the full ChatGPT set and never returns memory text", () => {
  const snapshot = mapLorebookSnapshot(LOREBOOK_CHATGPT_APP, CHATGPT_STREAMS);
  assert.deepEqual(snapshot, {
    kind: "deep",
    conversations: {
      totalConversations: 2,
      totalMessages: 9,
      themes: ["Garden", "Plan", "Planting"],
      recentTitles: ["Garden planting plan"],
    },
    memories: { total: 1 },
  });
  assert.ok(!JSON.stringify(snapshot).includes("private memory text"));
});

test("a scope with no data becomes a null part, not an error or a zero", () => {
  assert.deepEqual(
    mapLorebookSnapshot(LOREBOOK_SPOTIFY_APP, {
      "pdpp.spotify.playlists": SPOTIFY_STREAMS["pdpp.spotify.playlists"],
    }),
    {
      kind: "quick",
      spotify: null,
      savedTracks: null,
      playlists: { total: 3, names: ["Long one", "Short one", "Unknown size"] },
    },
  );
  assert.deepEqual(
    mapLorebookSnapshot(LOREBOOK_CHATGPT_APP, {
      "pdpp.chatgpt.memories": CHATGPT_STREAMS["pdpp.chatgpt.memories"],
    }),
    { kind: "deep", conversations: null, memories: { total: 1 } },
  );
});

test("empty streams and malformed bodies map to empty results", () => {
  for (const body of [stream("spotify", []), {}, null, "text", { records: "no" }, { records: [null, 3] }]) {
    assert.deepEqual(mapSpotifySavedTracks(body), { total: 0, recentTracks: [], topArtists: [] });
    assert.deepEqual(mapSpotifyPlaylists(body), { total: 0, names: [] });
    assert.equal(mapConversationLore(body).totalConversations, 0);
    assert.equal(mapSpotifyProfile(body).followers, null);
  }
  assert.deepEqual(
    mapLorebookSnapshot(LOREBOOK_CHATGPT_APP, {
      "pdpp.chatgpt.conversations": stream("chatgpt", []),
      "pdpp.chatgpt.memories": stream("chatgpt", []),
    }),
    {
      kind: "deep",
      conversations: { totalConversations: 0, totalMessages: 0, themes: [], recentTitles: [] },
      memories: { total: 0 },
    },
  );
});

test("the mainnet and Desktop fixture scopes still map as before", () => {
  const quick = mapLorebookSnapshot(LOREBOOK_QUICK_APP, {
    "spotify.profile": { data: { display_name: "Sam", followers: 1 } },
  });
  assert.equal(quick.kind === "quick" && quick.spotify?.displayName, "Sam");
  const deep = mapLorebookSnapshot(LOREBOOK_DEEP_APP, {
    "chatgpt.conversations": { conversations: [{ title: "One", message_count: 2 }] },
  });
  assert.equal(deep.kind === "deep" && deep.conversations?.totalMessages, 2);
  // connectors/spotify/fixtures/spotify.savedTracks.small.json, same commit.
  const fixture = mapLorebookSnapshot(LOREBOOK_DESKTOP_FIXTURE_APP, {
    "spotify.savedTracks": { savedTracks: [{ name: "A", artists: [{ name: "B" }] }] },
  });
  assert.equal(fixture.kind === "desktop-fixture" && fixture.savedTracks.total, 1);
  assert.throws(() =>
    mapLorebookSnapshot(LOREBOOK_QUICK_APP, { "chatgpt.conversations": {} }),
  );
});

test("maps a Spotify profile into the quick Lorebook chapter", () => {
  assert.deepEqual(mapSpotifyProfile({
    "spotify.profile": {
      id: "sam",
      display_name: "Sam",
      followers: 12,
      following: 4,
      images: ["https://i.scdn.co/image/sam"],
    },
  }), {
    displayName: "Sam",
    followers: 12,
    following: 4,
    imageUrl: "https://i.scdn.co/image/sam",
  });
});

test("summarizes ChatGPT conversation metadata without exposing message contents", () => {
  const lore = mapConversationLore({
    "chatgpt.conversations": {
      conversations: [
        { title: "Designing a garden studio", message_count: 8, messages: [{ content: "private" }] },
        { title: "Garden planting plan", messages: [{}, {}, {}] },
        { title: "API design review", message_count: 5 },
      ],
      total: 3,
    },
  });
  assert.equal(lore.totalConversations, 3);
  assert.equal(lore.totalMessages, 16);
  assert.equal(lore.themes[0], "Garden");
  assert.deepEqual(lore.recentTitles, [
    "Designing a garden studio",
    "Garden planting plan",
    "API design review",
  ]);
  assert.ok(!JSON.stringify(lore).includes("private"));
});

test("maps only a small proof from a real saved-tracks payload", () => {
  const mapped = mapSpotifySavedTracks({
    "spotify.savedTracks": {
      savedTracks: [
        { name: "Track one", artists: [{ name: "Artist one" }], uri: "private:one" },
        { name: "Track two", artists: [{ name: "Artist two" }] },
        { name: "Track three", artists: [] },
        { name: "Track four", artists: [{ name: "Artist four" }] },
      ],
      total: 27,
    },
  });

  assert.deepEqual(mapped, {
    total: 27,
    recentTracks: [
      { name: "Track one", artist: "Artist one" },
      { name: "Track two", artist: "Artist two" },
      { name: "Track three", artist: "Unknown artist" },
    ],
    topArtists: [
      { name: "Artist four", tracks: 1 },
      { name: "Artist one", tracks: 1 },
      { name: "Artist two", tracks: 1 },
    ],
  });
  assert.equal(JSON.stringify(mapped).includes("private:one"), false);
});

test("normalizes and byte-bounds untrusted saved-track display fields", () => {
  const oversizedName = `  Cafe\u0301 ${"🎵".repeat(100)} trailing secret  `;
  const oversizedArtist = `  ${"藝術家".repeat(100)}  `;
  const mapped = mapSpotifySavedTracks({
    savedTracks: [
      { name: oversizedName, artists: [{ name: oversizedArtist }] },
      { name: "   ", artists: [{ name: "ignored" }] },
    ],
    total: 2,
  });

  assert.equal(mapped.recentTracks.length, 1);
  const [track] = mapped.recentTracks;
  assert.ok(track);
  assert.ok(track.name.startsWith("Café "));
  assert.equal(track.name.includes("trailing secret"), false);
  assert.ok(new TextEncoder().encode(track.name).byteLength <= DISPLAY_FIELD_MAX_BYTES);
  assert.ok(new TextEncoder().encode(track.artist).byteLength <= DISPLAY_FIELD_MAX_BYTES);
  assert.equal(track.name, track.name.normalize("NFC"));
  assert.equal(track.artist, track.artist.normalize("NFC"));
});
