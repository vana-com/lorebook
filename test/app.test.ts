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
  PDPP_SPOTIFY_STREAM_SCOPES,
} from "../src/lib/vana/constants";

// PDPP stream rows as the connectors emit them. Field names and nullability come
// from vana-com/data-connectors at 308abe370f3c4a799c06444a5e393a4c9d8f4903, the
// commit the remote collector pins: connectors/spotify/schemas.ts and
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

const context = (uri: string, last_played_time: number) => ({
  id: uri,
  uri,
  last_played_time,
  last_played_track_uri: null,
});

const topArtist = (id: string, name: string, time_range: string, genres: unknown[] = []) => ({
  id,
  uri: `spotify:artist:${id}`,
  name,
  genres,
  popularity: null,
  followers: null,
  time_range,
});

const topTrack = (id: string, name: string, artist_names: string[], time_range: string) => ({
  id,
  uri: `spotify:track:${id}`,
  name,
  artist_names,
  album_name: null,
  duration_ms: null,
  time_range,
});

/** The mapper reads every Spotify stream; Lorebook's own request asks for the profile only. */
const SPOTIFY_ALL_STREAMS_APP = { ...LOREBOOK_SPOTIFY_APP, scopes: PDPP_SPOTIFY_STREAM_SCOPES };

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
      images: [{ url: "https://i.scdn.co/image/sam", width: null, height: null }],
      following: null,
    },
  ]),
  "pdpp.spotify.saved_tracks": stream("spotify", [
    savedTrack("t1", "Oldest", ["Ada", "Bo"], "2024-01-01T00:00:00Z"),
    savedTrack("t2", "Newest", ["Ada"], "2026-01-01T00:00:00Z"),
    savedTrack("t3", "No date", [], null),
  ]),
  "pdpp.spotify.playlist_items": stream("spotify", [
    {
      id: "p1:0",
      playlist_id: "p1",
      track_id: "t1",
      uri: "spotify:track:t1",
      position: 0,
      added_at: null,
      added_by: "someone-private",
      name: "Oldest",
      artist_names: ["Ada"],
      album_name: null,
      duration_ms: null,
    },
  ]),
  "pdpp.spotify.recently_played_contexts": stream("spotify", [
    context("spotify:album:unknown", 1720000000123),
    context("spotify:playlist:p3", 1710000000000),
    context("spotify:artist:a2", 1730000000000),
  ]),
  "pdpp.spotify.top_artists": stream("spotify", [
    topArtist("a1", "Cleo", "short_term", ["indie folk", "chamber pop"]),
    topArtist("a1", "Cleo", "long_term", ["indie folk", "chamber pop"]),
    topArtist("a2", "Bo", "long_term", ["chamber pop", "chamber pop", 7]),
    topArtist("a3", "Ada", "short_term", ["jazz"]),
  ]),
  "pdpp.spotify.top_tracks": stream("spotify", [
    topTrack("t2", "Newest", ["Bo"], "short_term"),
    topTrack("t4", "Always", ["Bo", "Ada"], "short_term"),
    topTrack("t4", "Always", ["Bo", "Ada"], "long_term"),
  ]),
};

const message = (node_id: string, role: string, on_current_branch: boolean) => ({
  id: `c1:${node_id}`,
  node_id,
  conversation_id: "c1",
  parent_id: null,
  children_ids: [],
  role,
  content: "private message text",
  non_string_parts: [],
  content_type: "text",
  model_slug: null,
  create_time: null,
  finish_reason: null,
  citations: [],
  tool_calls: [],
  attachment_ids: [],
  on_current_branch,
});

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
  "pdpp.chatgpt.messages": stream("chatgpt", [
    message("n1", "system", true),
    message("n2", "user", true),
    message("n3", "assistant", false),
    message("n4", "assistant", true),
    message("n5", "tool", true),
  ]),
  "pdpp.chatgpt.custom_gpts": stream("chatgpt", [
    { id: "g1", display_name: "private gpt", instructions: "private gpt text", tools: [], tags: [] },
  ]),
  "pdpp.chatgpt.custom_instructions": stream("chatgpt", [
    { id: "ci", about_user: "private about me", response_style: null, enabled: true, updated_at: null },
  ]),
  "pdpp.chatgpt.shared_conversations": stream("chatgpt", [
    { id: "s1", conversation_id: "c1", share_url: "https://private.example", title: "private share" },
    { id: "s2", conversation_id: null, share_url: null, title: null },
  ]),
  "pdpp.chatgpt.account_plan": stream("chatgpt", [
    { id: "account_plan:work", is_default: false, plan_type: "team", plan_display_name: "Team" },
    { id: "account_plan", is_default: true, plan_type: "plus", plan_display_name: null },
  ]),
  "pdpp.chatgpt.account_profile": stream("chatgpt", [
    { id: "account_profile", tenure_months: 31, country: "XX" },
  ]),
  "pdpp.chatgpt.usage_summary": stream("chatgpt", [
    { id: "usage_summary", active_days: 140, longest_streak_days: 12 },
  ]),
};

test("maps the full Spotify set into one portrait without private row fields", () => {
  const snapshot = mapLorebookSnapshot(SPOTIFY_ALL_STREAMS_APP, SPOTIFY_STREAMS);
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
    playlistTracks: 1,
    // By top tracks: Bo has two, Ada one. Cleo has none, in either time range.
    // Genres count each artist once, not each time range or duplicate tag.
    topArtists: { names: ["Bo", "Ada", "Cleo"], genres: ["chamber pop", "indie folk", "jazz"] },
    topTracks: {
      tracks: [{ name: "Always", artist: "Bo" }, { name: "Newest", artist: "Bo" }],
    },
    // Latest first. The album is counted, but no stream names it.
    recentlyPlayed: { total: 3, names: ["Bo", "Long one"] },
  });
  assert.deepEqual(Object.keys(SPOTIFY_STREAMS).sort(), [...PDPP_SPOTIFY_STREAM_SCOPES].sort());
  assert.ok(!JSON.stringify(snapshot).includes("private"));
});

test("the Moksha Spotify request reads the top artists and nothing else", () => {
  const artists = "pdpp.spotify.top_artists";
  const snapshot = mapLorebookSnapshot(LOREBOOK_SPOTIFY_APP, { [artists]: SPOTIFY_STREAMS[artists] });
  assert.ok(snapshot.kind === "quick");
  // No top tracks to rank by, so both time ranges come first, then by name.
  assert.deepEqual(snapshot.topArtists, {
    names: ["Cleo", "Ada", "Bo"],
    genres: ["chamber pop", "indie folk", "jazz"],
  });
  assert.equal(snapshot.spotify, null);
  assert.equal(snapshot.playlists, null);
  assert.throws(
    () => mapLorebookSnapshot(LOREBOOK_SPOTIFY_APP, SPOTIFY_STREAMS),
    /cannot read pdpp\.spotify\./,
  );
});

test("maps the full ChatGPT set and never returns private text", () => {
  const snapshot = mapLorebookSnapshot(LOREBOOK_CHATGPT_APP, CHATGPT_STREAMS);
  assert.deepEqual(snapshot, {
    kind: "deep",
    conversations: {
      totalConversations: 2,
      totalMessages: 9,
      themes: ["Garden", "Plan", "Planting"],
      recentTitles: ["Garden planting plan"],
    },
    messages: 2,
    memories: 1,
    customGpts: 1,
    customInstructions: true,
    sharedConversations: 2,
    plan: "Plus",
    tenureMonths: 31,
    usage: { activeDays: 140, longestStreakDays: 12 },
  });
  assert.deepEqual(Object.keys(CHATGPT_STREAMS).sort(), [...LOREBOOK_CHATGPT_APP.scopes].sort());
  assert.ok(!JSON.stringify(snapshot).includes("private"));
});

test("any one stream can be the only one with data", () => {
  for (const [app, streams] of [
    [SPOTIFY_ALL_STREAMS_APP, SPOTIFY_STREAMS],
    [LOREBOOK_CHATGPT_APP, CHATGPT_STREAMS],
  ] as const) {
    for (const [scope, body] of Object.entries(streams)) {
      const { kind: _kind, ...parts } = mapLorebookSnapshot(app, { [scope]: body });
      const present = Object.values(parts).filter((part) => part !== null);
      assert.equal(present.length, 1, scope);
    }
  }
});

test("a missing stream does not break the ones that use it", () => {
  const { "pdpp.spotify.top_tracks": _tracks, "pdpp.spotify.playlists": _playlists, ...rest } =
    SPOTIFY_STREAMS;
  const snapshot = mapLorebookSnapshot(SPOTIFY_ALL_STREAMS_APP, rest);
  assert.ok(snapshot.kind === "quick");
  assert.equal(snapshot.topTracks, null);
  assert.deepEqual(snapshot.topArtists, {
    names: ["Cleo", "Ada", "Bo"],
    genres: ["chamber pop", "indie folk", "jazz"],
  });
  assert.deepEqual(snapshot.recentlyPlayed, { total: 3, names: ["Bo"] });
});

test("empty streams and malformed bodies map to empty results", () => {
  for (const body of [stream("spotify", []), {}, null, "text", { records: "no" }, { records: [null, 3, {}] }]) {
    const spotify = mapLorebookSnapshot(
      SPOTIFY_ALL_STREAMS_APP,
      Object.fromEntries(PDPP_SPOTIFY_STREAM_SCOPES.map((scope) => [scope, body])),
    );
    assert.ok(spotify.kind === "quick");
    assert.equal(spotify.spotify?.followers, null);
    assert.deepEqual(spotify.savedTracks?.topArtists, []);
    assert.deepEqual(spotify.playlists?.names, []);
    assert.deepEqual(spotify.topArtists, { names: [], genres: [] });
    assert.deepEqual(spotify.topTracks, { tracks: [] });
    assert.deepEqual(spotify.recentlyPlayed?.names, []);
    const chatgpt = mapLorebookSnapshot(
      LOREBOOK_CHATGPT_APP,
      Object.fromEntries(LOREBOOK_CHATGPT_APP.scopes.map((scope) => [scope, body])),
    );
    assert.ok(chatgpt.kind === "deep");
    assert.equal(chatgpt.conversations?.totalMessages, 0);
    assert.equal(chatgpt.messages, 0);
    assert.equal(chatgpt.customInstructions, false);
    assert.equal(chatgpt.plan, null);
    assert.equal(chatgpt.usage, null);
    assert.equal(chatgpt.tenureMonths, null);
  }
  assert.deepEqual(mapSpotifyPlaylists(stream("spotify", [])), { total: 0, names: [] });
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
