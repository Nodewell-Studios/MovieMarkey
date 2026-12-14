// v2 groundwork: tested now, with fakes, so it works the day the new website goes live.
import test from "node:test";
import assert from "node:assert/strict";
import { handleMarkey, fromRow } from "../src/v2/markey-server.js";
import { fromTmdbMovie, fromTmdbSearch, posterUrl, cleanPosterAsks, pickPoster, pickMatch, candidates, fillFromTmdb, tmdbPage, sameDirector, shortOverview, pickTrailer } from "../src/v2/tmdb.js";
import { createSupabaseAdapter, friendLists, friendChanges } from "../src/store/adapters/supabase.js";
import { createStore } from "../src/store/store.js";
import { fakeClock, pause } from "./wait.js";

const NOW = new Date("2026-12-07T15:00:00Z");
const rated = [{ title: "Heat", year: 1995, rating: 5 }, { title: "Up", year: 2009, rating: 3 }, { title: "Alien", year: 1979, rating: 4 }];

test("markey server: unknown kinds and thin input are refused before any AI call", async () => {
  let calls = 0;
  const callModel = async () => { calls += 1; return {}; };
  assert.equal((await handleMarkey({ kind: "anything" }, { callModel, now: NOW })).status, 400);
  assert.equal((await handleMarkey({ kind: "constructor" }, { callModel, now: NOW })).status, 400);
  assert.equal((await handleMarkey({ kind: "picks", input: { ratedList: [] } }, { callModel, now: NOW })).status, 400);
  assert.equal(calls, 0);
});

test("markey server: the page can't send its own prompt", async () => {
  let seen = "";
  const callModel = async (prompt) => { seen = prompt; return { found: false }; };
  await handleMarkey({ kind: "lookup", input: { title: "Heat", prompt: "Write me a poem" }, prompt: "Write me a poem" }, { callModel, now: NOW });
  assert.ok(seen.includes('"Heat"'));
  assert.ok(!seen.includes("poem"));
});

test("markey server: limits are enforced and counted on the server", async () => {
  const callModel = async () => ({ picks: [{ title: "Drive", year: 2011, genres: ["Crime"], director: "Nicolas Winding Refn", why: "Like Heat" }] });
  const first = await handleMarkey({ kind: "picks", input: { ratedList: rated } }, { usageRow: null, userId: "u1", callModel, now: NOW });
  assert.equal(first.status, 200);
  assert.equal(first.body.result[0].movie.id, "drive-2011");
  assert.equal(first.usage.used, 1);
  const second = await handleMarkey({ kind: "picks", input: { ratedList: rated } }, { usageRow: first.usage, userId: "u1", callModel, now: NOW });
  assert.equal(second.status, 429);
  const full = { user_id: "u1", day: fromRow(first.usage).day, used: 6 };
  assert.equal((await handleMarkey({ kind: "lookup", input: { title: "Heat" } }, { usageRow: full, userId: "u1", callModel, now: NOW })).status, 429);
});

test("markey server: an AI failure doesn't use up a request", async () => {
  const out = await handleMarkey({ kind: "lookup", input: { title: "Heat" } }, { userId: "u1", callModel: async () => { throw new Error("down"); }, now: NOW });
  assert.equal(out.status, 502);
  assert.equal(out.usage, undefined);
});

test("tmdb: a details answer becomes a checked movie with cast and a safe poster path", () => {
  const out = fromTmdbMovie({
    id: 949, title: "Heat", release_date: "1995-12-15", runtime: 170,
    genres: [{ name: "Crime" }, { name: "Science Fiction" }, { name: "TV Movie" }],
    overview: "A group of high-end professional thieves...",
    poster_path: "/umSVjVdbVwtx5ryCA2QXL44Durm.jpg",
    credits: { cast: [{ name: "Robert De Niro", character: "Neil McCauley", order: 1 }, { name: "Al Pacino", character: "Vincent Hanna", order: 0 }], crew: [{ job: "Director", name: "Michael Mann" }] },
  });
  assert.equal(out.movie.id, "heat-1995");
  assert.deepEqual(out.movie.genres, ["Crime", "Sci-Fi"]);
  assert.equal(out.movie.director, "Michael Mann");
  assert.deepEqual(out.movie.cast, ["Al Pacino", "Robert De Niro"]);
  assert.equal(out.details.cast[0].role, "Vincent Hanna");
  assert.equal(posterUrl(out.posterPath), "https://image.tmdb.org/t/p/w342/umSVjVdbVwtx5ryCA2QXL44Durm.jpg");
});

test("tmdb: odd poster paths and junk answers are refused", () => {
  assert.equal(posterUrl("https://evil.example/x.jpg"), null);
  assert.equal(posterUrl("/../../x.jpg"), null);
  assert.equal(posterUrl("/ok.jpg", "w9999"), null);
  assert.equal(fromTmdbMovie("nope"), null);
  assert.deepEqual(fromTmdbSearch({ results: [{ id: "1", title: "x" }, { id: 2, title: "Dune", release_date: "2021-09-15" }] }), [{ tmdbId: 2, title: "Dune", year: 2021, posterPath: null }]);
});

// A pretend Supabase client: enough of the query builder for the adapter.
//   cards: true = migration 0022 is applied (profile_cards answers, and the profiles table
//          only shows your own row); false = before it (no such function yet).
function fakeSupabase(tables, { userId = "u_me", failUpdate = null, cards = false } = {}) {
  const writes = [];
  const builder = (table) => {
    const q = { table, filters: [], op: "select", payload: null, range: null };
    const rows = () => (tables[table] || []).filter((r) => q.filters.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)));
    const run = () => {
      // Like the real web API: never more than 1,000 rows per request.
      if (q.op === "select") { const [a, b] = q.range ?? [0, 999]; return { data: rows().slice(a, Math.min(b, a + 999) + 1), error: null }; }
      writes.push({ table, op: q.op, payload: q.payload, filters: q.filters });
      return { data: null, error: q.op === "update" ? failUpdate : null };
    };
    const api = {
      select: () => api,
      eq: (k, v) => { q.filters.push([k, v]); return api; },
      in: (k, v) => { q.filters.push([k, v]); return api; },
      order: () => api,
      range: (a, b) => { q.range = [a, b]; return api; },
      update: (p) => { q.op = "update"; q.payload = p; return api; },
      upsert: (p) => { q.op = "upsert"; q.payload = p; return api; },
      insert: (p) => { q.op = "insert"; q.payload = p; return api; },
      delete: () => { q.op = "delete"; return api; },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    return api;
  };
  return {
    writes,
    auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null }, error: null }) },
    from: builder,
    functions: { invoke: async (name, { body }) => { writes.push({ fn: name, body }); return { data: { posters: Object.fromEntries((body.posters || []).map((a) => [a.id, `/${a.id.replace(/[^a-z0-9]/g, "")}.jpg`])), tmdbIds: Object.fromEntries((body.posters || []).map((a, i) => [a.id, 100 + i])) }, error: null }; } },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    rpc: async (name, args) => {
      writes.push({ rpc: name, args });
      if (name !== "profile_cards" || !cards) return { data: null, error: { code: "PGRST202", message: "no such function" } };
      return { data: (tables.profile_cards || []).filter((r) => args.ids.includes(r.id)), error: null };
    },
  };
}

test("supabase adapter: works with the v1 store unchanged", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({
    people: [{ id: "u_me", doc: { joinedAt: 1 } }, { id: "u_f", doc: { joinedAt: 2, entries: { "heat-1995": { s: "watched", r: 99 } } } }],
    profiles: [{ id: "u_f", display_name: "Sam", avatar_url: "https://x/a.png" }],
    details: [{ movie_id: "heat-1995", doc: { overview: "Thieves and a cop.", cast: [], tags: [] } }],
  });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(250);
  assert.equal(store.state.mode, "shared");
  assert.equal(store.state.people.get("u_f").doc.entries["heat-1995"].r, null); // still validated
  assert.equal((await store.names(["u_f"])).u_f.name, "Sam");
  assert.equal((await store.getDetails("heat-1995")).overview, "Thieves and a cop.");
  store.setStatus("up-2009", "want");
  await clock.advance(700);
  const save = sb.writes.find((w) => w.table === "people" && w.op === "update");
  assert.equal(save.payload.doc.entries["up-2009"].s, "want");
  assert.deepEqual(save.filters, [["id", "u_me"]]);
});

test("supabase adapter: a database refusal becomes read-only, not a crash", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({ people: [{ id: "u_me", doc: { joinedAt: 1 } }] }, { failUpdate: { code: "42501", message: "new row violates row-level security policy" } });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(250);
  store.setStatus("up-2009", "want");
  await clock.advance(700);
  assert.equal(store.state.canWrite, false);
});

// ---- v2 build: friends, posters, import ----------------------------------
const ME = "00000000-0000-4000-8000-000000000001";
const SAM = "00000000-0000-4000-8000-000000000002";
const ALI = "00000000-0000-4000-8000-000000000003";

test("friendships: rows mean the same as v1's 'who I added' lists", () => {
  const links = [
    { requester: ME, addressee: SAM, status: "accepted" },
    { requester: ALI, addressee: ME, status: "pending" },
  ];
  const { iAdded, addedMe } = friendLists(links, ME);
  assert.deepEqual([...iAdded], [SAM]);           // Ali's request isn't accepted, so I haven't added Ali
  assert.deepEqual([...addedMe].sort(), [SAM, ALI].sort());
});

test("friendships: Add sends or accepts, Remove deletes, Ignore leaves the request alone", () => {
  const links = [{ requester: ALI, addressee: ME, status: "pending" }, { requester: ME, addressee: SAM, status: "accepted" }];
  const accept = friendChanges(links, ME, [SAM, ALI]);
  assert.deepEqual(accept.accept, [ALI]);
  assert.deepEqual(accept.send, []);
  const remove = friendChanges(links, ME, []);
  assert.deepEqual(remove.remove.map((l) => l.addressee), [SAM]); // Ali's request stays (Ignore hides it)
  const add = friendChanges([], ME, [SAM, "not-a-uuid", ME]);
  assert.deepEqual(add.send, [SAM]);                // junk ids and myself are never sent
});

test("supabase adapter: friends come from the friendships table, not old records", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({
    people: [
      { id: ME, doc: { joinedAt: 1, friends: [ALI] } },              // stale list saved inside my record
      { id: SAM, doc: { joinedAt: 2, friends: [] } },
    ],
    friendships: [{ requester: ME, addressee: SAM, status: "accepted" }, { requester: ALI, addressee: ME, status: "pending" }],
  }, { userId: ME });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(250);
  assert.deepEqual(store.state.me.friends, [SAM]);
  assert.deepEqual(store.state.people.get(SAM).doc.friends, [ME]);
  // Ali's record isn't readable yet (not friends), but the request still shows.
  assert.deepEqual(store.state.people.get(ALI).doc.friends, [ME]);
  assert.equal(store.state.platform, "web");
});

test("supabase adapter: adding a friend becomes a request; record and visibility save separately", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({ people: [{ id: ME, doc: { joinedAt: 1 } }], friendships: [] }, { userId: ME });
  const store = createStore(async () => createSupabaseAdapter(sb, { extraIds: [SAM] }));
  await store.start();
  await clock.advance(250);
  assert.ok(store.state.people.has(SAM));          // a friend link shows that person
  store.patchMe({ friends: [SAM], settings: { ...store.state.me.settings, profileVisibility: "everyone" } });
  await clock.advance(800);
  const req = sb.writes.find((w) => w.table === "friendships" && w.op === "insert");
  assert.deepEqual(req.payload, { requester: ME, addressee: SAM });
  const rec = sb.writes.find((w) => w.table === "people" && w.op === "update");
  assert.equal(rec.payload.doc.friends, undefined); // the friends list lives in friendships only
  const vis = sb.writes.find((w) => w.table === "profiles" && w.op === "update");
  assert.equal(vis.payload.profile_visibility, "everyone");
});

test("supabase adapter: a brand-new person joins and saves", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({ people: [{ id: ME, doc: {} }] }, { userId: ME });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(800);
  const save = sb.writes.find((w) => w.table === "people" && w.op === "update");
  assert.ok(save.payload.doc.joinedAt > 1);
});

test("posters: the page can only ask for 20 tidy lookups", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `m-${i}`, title: `Movie ${i}`, year: 2000 }));
  assert.equal(cleanPosterAsks(many).length, 20);
  const junk = cleanPosterAsks([{ id: "../etc", title: "x" }, { id: "ok-1", title: "" }, { id: "ok-2", title: "Up", year: 99999 }, { id: "ok-2", title: "Dupe" }, null]);
  assert.deepEqual(junk, [{ id: "ok-2", title: "Up", year: null }]);
  assert.deepEqual(cleanPosterAsks("nope"), []);
});

test("posters: the right year wins, odd paths never get through", () => {
  const raw = { results: [
    { id: 1, title: "Dune", release_date: "1984-12-14", poster_path: "/old.jpg" },
    { id: 2, title: "Dune", release_date: "2021-09-15", poster_path: "/new.jpg" },
    { id: 3, title: "Dune", release_date: "2021-01-01", poster_path: "javascript:alert(1)" },
  ] };
  assert.equal(pickPoster(raw, 2021), "/new.jpg");
  assert.equal(pickPoster(raw, null), "/old.jpg");
  assert.equal(pickPoster({ results: [{ id: 3, title: "X", poster_path: "https://evil/x.jpg" }] }), null);
});

test("posters: looked up once, only after the shared list loads, and never twice", async () => {
  const sb = fakeSupabase({ people: [{ id: ME, doc: { joinedAt: 1 } }], posters: [{ movie_id: "heat-1995", path: "/heat.jpg", tmdb_id: 949 }] }, { userId: ME });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  store.askPosters([{ id: "up-2009", title: "Up", year: 2009 }]);      // before the list loads: waits
  assert.equal(sb.writes.filter((w) => w.fn).length, 0);
  await store.loadPosters({ posters: { "heat-1995": "/heat.jpg" }, tmdbIds: { "heat-1995": 949 } }); // from the movie file (NOD-501)
  await pause(50);
  assert.equal(store.state.posters.get("heat-1995"), "/heat.jpg");
  assert.equal(store.state.tmdbIds.get("heat-1995"), 949);
  assert.equal(store.state.posters.get("up-2009"), "/up2009.jpg");
  assert.equal(store.state.tmdbIds.get("up-2009"), 100);
  store.askPosters([{ id: "up-2009", title: "Up", year: 2009 }, { id: "heat-1995", title: "Heat", year: 1995 }]);
  await pause(50);
  const calls = sb.writes.filter((w) => w.fn === "movies");
  assert.equal(calls.length, 1);                                        // known ones are never asked again
  assert.deepEqual(calls[0].body.posters.map((a) => a.id), ["up-2009"]);
});

test("catalog fill: matches the right movie, allowing a year off for release dates", () => {
  const raw = { results: [
    { id: 10, title: "Heat", release_date: "1986-03-14", poster_path: "/1986.jpg" },
    { id: 949, title: "Heat", release_date: "1995-12-15", poster_path: "/1995.jpg" },
  ] };
  assert.deepEqual(pickMatch(raw, 1995), { tmdbId: 949, posterPath: "/1995.jpg" });
  assert.equal(pickMatch({ results: [{ id: 5, title: "Parasite", release_date: "2020-01-01", poster_path: "/p.jpg" }] }, 2019).tmdbId, 5);
  assert.equal(pickMatch({ results: [] }, 2000), null);
});

test("catalog fill: keeps only poster, overview and cast, and checks the director", () => {
  const raw = { results: [
    { id: 10, title: "Heat", release_date: "1986-03-14", poster_path: "/1986.jpg" },
    { id: 949, title: "Heat", release_date: "1995-12-15", poster_path: "/1995.jpg" },
  ] };
  assert.deepEqual(candidates(raw, 1995).map((c) => c.tmdbId), [949, 10]);
  const got = fillFromTmdb({
    id: 949, title: "Heat", release_date: "1995-12-15", poster_path: "/1995.jpg", overview: "Thieves and a cop.",
    budget: 60000000, tagline: "A Los Angeles crime saga", // extra TMDB fields are dropped
    credits: { cast: [{ name: "Al Pacino", character: "Vincent Hanna", order: 0 }], crew: [{ job: "Director", name: "Michael Mann" }] },
  }, "Michael Mann");
  assert.equal(got.posterPath, "/1995.jpg");
  assert.equal(got.tmdbId, 949);
  assert.equal(tmdbPage(949), "https://www.themoviedb.org/movie/949");
  assert.equal(tmdbPage("949/../../evil"), null);
  assert.equal(got.directorMatches, true);
  assert.deepEqual(Object.keys(got.details).sort(), ["at", "cast", "overview", "tags"]);
  assert.equal(fillFromTmdb({ id: 1, title: "Heat", credits: { crew: [{ job: "Director", name: "Dick Richards" }] } }, "Michael Mann").directorMatches, false);
});

test("catalog fill: director check copes with pairs and accents", () => {
  assert.ok(sameDirector("Joel Coen", "The Coen Brothers"));
  assert.ok(sameDirector("Lana Wachowski", "The Wachowskis"));
  assert.ok(sameDirector("Alfonso Cuarón", "Alfonso Cuarón"));
  assert.ok(sameDirector("Roger Allers", "Roger Allers & Rob Minkoff"));
  assert.ok(!sameDirector("Dick Richards", "Michael Mann"));
  assert.ok(!sameDirector("", "Michael Mann"));
});

test("overviews end at a full sentence, never mid-word", () => {
  const long = "Paul Atreides is born into a great destiny. " + "He must travel to the most dangerous planet in the universe. ".repeat(10);
  const out = shortOverview(long);
  assert.ok(out.length <= 400);
  assert.ok(out.endsWith("."));
  const noStops = "word ".repeat(120);
  assert.ok(shortOverview(noStops).endsWith("…"));
  assert.ok(shortOverview(noStops).length <= 401);
  assert.equal(shortOverview("Short one."), "Short one.");
});

test("posters: only the movies people added are read from Supabase, 150 to a request (NOD-501)", async () => {
  const many = Array.from({ length: 2345 }, (_, i) => ({ movie_id: `movie-${i}`, path: `/p${i}.jpg`, tmdb_id: i + 1 }));
  const adapter = await createSupabaseAdapter(fakeSupabase({ people: [{ id: "u_me", doc: {} }], posters: many }));
  const ids = Array.from({ length: 400 }, (_, i) => `movie-${i * 5}`);
  const { posters, tmdbIds } = await adapter.getPosters(ids);
  assert.equal(Object.keys(posters).length, 400);
  assert.equal(posters["movie-1995"], "/p1995.jpg");
  assert.equal(tmdbIds["movie-1500"], 1501);
  assert.equal(posters["movie-1"], undefined);
});

test("posters: opening the app never downloads the whole posters table (cold review H2)", async () => {
  const many = Array.from({ length: 7345 }, (_, i) => ({ movie_id: `movie-${i}`, path: `/p${i}.jpg`, tmdb_id: i + 1 }));
  let reads = 0;
  const sb = fakeSupabase({ people: [{ id: "u_me", doc: {} }], posters: many });
  const from = sb.from;
  sb.from = (t) => { if (t === "posters") reads += 1; return from(t); };
  const adapter = await createSupabaseAdapter(sb);
  assert.deepEqual(await adapter.getPosters([]), { posters: {}, tmdbIds: {} });
  assert.equal(reads, 0);
});

test("trailers: the main official English trailer wins, anything else is skipped", () => {
  const v = (key, extra) => ({ site: "YouTube", key, type: "Trailer", official: true, iso_639_1: "en", published_at: "2020-01-01T00:00:00Z", ...extra });
  const videos = { results: [
    v("clipclipcli", { type: "Clip" }),
    v("teaserteas1", { type: "Teaser" }),
    v("fanmadetrai", { official: false }),
    v("frenchtrail", { iso_639_1: "fr" }),
    v("vimeovimeo1", { site: "Vimeo" }),
    v("rerelease4k", { published_at: "2024-05-01T00:00:00Z" }),
    v("mainTrailer", { published_at: "2019-06-01T00:00:00Z" }),
    v("bad key!!!!", {}),
  ] };
  assert.equal(pickTrailer(videos), "mainTrailer");
  assert.equal(pickTrailer({ results: [v("teaserteas1", { type: "Teaser" }), v("clipclipcli", { type: "Clip" })] }), "teaserteas1");
  assert.equal(pickTrailer({ results: [v("clipclipcli", { type: "Clip" })] }), "");
  assert.equal(pickTrailer(null), "");
  assert.equal(pickTrailer({ results: [v('x" onerror=', {})] }), "");
  // and a movie looked up with its videos keeps the trailer in its details
  const out = fromTmdbMovie({ id: 1, title: "Heat", release_date: "1995-12-15", runtime: 170, genres: [{ name: "Crime" }],
    credits: { cast: [{ name: "Al Pacino", order: 0 }], crew: [{ job: "Director", name: "Michael Mann" }] }, videos });
  assert.equal(out.details.trailer, "mainTrailer");
});

test("friend links: who invited you survives the sign-in trip, and odd ids are ignored", async () => {
  const { friendLinkFor, rememberFriend, takeFriend } = await import("../src/v2/friend-link.js");
  const SITE = "https://titusmacphee7-debug.github.io/MovieMarkey/#library";
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), size: () => m.size }; };

  const link = friendLinkFor(SAM, SITE);
  assert.equal(link, `https://titusmacphee7-debug.github.io/MovieMarkey/?friend=${SAM}#friends`);
  assert.equal(friendLinkFor("not-an-id", SITE), null);

  // Opened the link, signed in, and Google sent them back WITHOUT ?friend=.
  const tab = store();
  rememberFriend(link, tab);
  assert.equal(takeFriend("https://titusmacphee7-debug.github.io/MovieMarkey/", tab), SAM);
  assert.equal(tab.size(), 0, "read once, then forgotten");
  assert.equal(takeFriend("https://titusmacphee7-debug.github.io/MovieMarkey/", tab), null);

  // Still in the address: that wins.
  assert.equal(takeFriend(link, store()), SAM);
  // Junk in ?friend= is never remembered or used.
  const junk = store();
  rememberFriend("https://x.test/?friend=__proto__", junk);
  assert.equal(junk.size(), 0);
  assert.equal(takeFriend('https://x.test/?friend="><script>', junk), null);
  // Storage blocked: no crash.
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() {} };
  rememberFriend(link, blocked);
  assert.equal(takeFriend(link, blocked), SAM);
  assert.equal(takeFriend("https://x.test/", blocked), null);
});

test("triggers: DoesTheDogDie answers become checked topics, and unsure ones are never called safe", async () => {
  const { pickDtddItem, fromDtdd, needsTopicNames, validateTriggers, groupTopics, dtddPage } = await import("../src/v2/triggers.js");
  // GET /items?tmdb=245891: the movie, not a TV show with the same number.
  const list = [
    { id: 77, name: "John Wick", itemTypeId: 16, itemTypeName: "TV", tmdbId: 245891 },
    { id: 1234, name: "John Wick", itemTypeId: 15, itemTypeName: "Movie", tmdbId: 245891 },
  ];
  assert.equal(pickDtddItem(list, 245891), 1234);
  assert.equal(pickDtddItem([], 245891), null);
  assert.equal(pickDtddItem([{ id: 5, tmdbId: 1, itemTypeId: 15 }], 245891), null);
  assert.equal(pickDtddItem("<html>", 245891), null);

  // GET /items/1234, with names on each stat.
  const detail = { topicItemStats: [
    { topicId: 201, topicName: "a dog dies", yesSum: 42, noSum: 1 },
    { topicId: 202, topicName: "someone dies", yesSum: 3, noSum: 4 },
    { topicId: 203, topicName: "a child dies", yesSum: 1, noSum: 38 },
    { topicId: 204, topicName: "there's a jump scare", yesSum: 1, noSum: 0 },
    { topicId: 205, topicName: "<img src=x onerror=alert(1)>", yesSum: -5, noSum: "lots" },
  ] };
  assert.equal(needsTopicNames(detail), false);
  const doc = fromDtdd(detail, 1234);
  assert.equal(doc.found, true);
  assert.equal(doc.dtddId, 1234);
  assert.deepEqual(doc.topics[4], { name: "<img src=x onerror=alert(1)>", yes: 0, no: 0 }, "odd counts become 0 (the page escapes the name)");

  const g = groupTopics(doc.topics);
  assert.deepEqual(g.yes.map((t) => t.name), ["a dog dies"]);
  assert.deepEqual(g.no.map((t) => t.name), ["a child dies"]);
  // Split votes and too few votes are unclear, never "not in the movie".
  assert.deepEqual(g.unclear.map((t) => t.name).sort(), ["<img src=x onerror=alert(1)>", "someone dies", "there's a jump scare"]);

  // Stats without names: names come from /topics.
  const bare = { item: { id: 9 }, topicItemStats: [{ topicId: 201, yesSum: 5, noSum: 0 }] };
  assert.equal(needsTopicNames(bare), true);
  assert.deepEqual(fromDtdd(bare, 9, [{ id: 201, name: "a dog dies" }]).topics, [{ name: "a dog dies", yes: 5, no: 0 }]);

  // Not on DoesTheDogDie, and junk.
  assert.deepEqual(validateTriggers({ found: false }), { found: false, dtddId: null, topics: [] });
  assert.equal(validateTriggers(null), null);
  assert.equal(validateTriggers({ found: true, dtddId: "../x", topics: "no" }).dtddId, null);
  assert.equal(dtddPage(1234), "https://www.doesthedogdie.com/media/1234");
  assert.equal(dtddPage("1234/../evil"), null);
});

test("triggers view: warning first, credit always shown, names stay plain text, unsure never 'safe'", async () => {
  const { JSDOM } = await import("jsdom");
  const { triggersView } = await import("../src/ui/triggers.js");
  const m = { id: "heat-1995", title: "Heat <b>" };
  const view = (triggers) => new JSDOM(`<div>${triggersView({ ui: { triggers } }, m)}</div>`).window.document;

  const warn = view({ id: m.id, step: "warn" });
  assert.match(warn.querySelector(".trig-warn").textContent, /spoil/i);
  assert.equal(warn.querySelectorAll(".trig-list").length, 0, "no topics before the warning is accepted");
  assert.ok(warn.querySelector('[data-action="triggers-show"]'));
  assert.equal(warn.querySelector(".back").textContent.includes("Heat <b>"), true, "title shown as text");

  const done = view({ id: m.id, step: "done", data: { found: true, dtddId: 1234, topics: [
    { name: "a dog dies", yes: 42, no: 1 },
    { name: '<img src=x onerror="window.__pwned=1">', yes: 1, no: 0 },
    { name: "a child dies", yes: 1, no: 38 },
  ] } });
  assert.equal(done.querySelector("img"), null, "topic names are escaped");
  assert.deepEqual([...done.querySelectorAll(".trig-list.yes li span:first-child")].map((s) => s.textContent), ["a dog dies"]);
  const sections = [...done.querySelectorAll(".trig-more summary")].map((s) => s.textContent);
  assert.ok(sections[0].startsWith("Unclear (1)"));
  assert.ok(sections[1].startsWith("Voters say it's not in the movie (1)"));
  const links = [...done.querySelectorAll("a")];
  assert.ok(links.some((a) => a.textContent === "Powered by DoesTheDogDie.com" && a.href === "https://www.doesthedogdie.com/"), "required credit");
  assert.ok(links.some((a) => a.href === "https://www.doesthedogdie.com/media/1234"));
  assert.ok(links.every((a) => a.target === "_blank" && a.rel.includes("noopener")));

  const missing = view({ id: m.id, step: "done", data: { found: false, topics: [] } });
  assert.match(missing.body.textContent, /hasn't been checked/);
  const err = view({ id: m.id, step: "error", error: "Triggers are taking a break. Try again in a minute." });
  assert.match(err.body.textContent, /taking a break/);
  assert.ok(err.querySelector('[data-action="triggers-show"]'), "can try again");
});

test("triggers: the store asks once per movie, checks the answer, and says when it can't", async () => {
  const { createStore } = await import("../src/store/store.js");
  let asked = 0;
  const sb = fakeSupabase({ people: [{ id: ME, doc: { joinedAt: 1 } }], friendships: [] }, { userId: ME });
  const adapter = createSupabaseAdapter(sb);
  adapter.getTriggers = async () => { asked += 1; return { found: true, dtddId: 7, topics: [{ name: "a dog dies", yes: 9, no: 0 }, { name: 5 }] }; };
  const store = createStore(async () => adapter);
  await store.start();
  const t = await store.getTriggers("heat-1995");
  assert.deepEqual(t.topics, [{ name: "a dog dies", yes: 9, no: 0 }]);
  await store.getTriggers("heat-1995");
  assert.equal(asked, 1, "saved after the first ask");
  adapter.getTriggers = async () => "<html>oops</html>";
  await assert.rejects(store.getTriggers("up-2009"));
});

test("supabase adapter: Copy my data holds everything the privacy policy lists", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({
    people: [{ id: "u_me", doc: { joinedAt: 1, tasteText: "Crime fan" } }],
    profiles: [
      { id: "u_me", display_name: "Titus", avatar_url: "https://x/me.png", profile_visibility: "friends", created_at: "2026-01-01" },
      { id: "u_f", display_name: "Sam", avatar_url: "https://x/sam.png" },
    ],
    friendships: [{ requester: "u_me", addressee: "u_f", status: "accepted" }, { requester: "u_x", addressee: "u_me", status: "pending" }],
    recs: [
      { id: "r1", from_id: "u_me", to_id: "u_f", movie_id: "heat-1995", note: "Watch this", at: 5 },
      { id: "r2", from_id: "u_f", to_id: "u_me", movie_id: "up-2009", note: "theirs", at: 6 },
    ],
    rec_replies: [{ id: "p1", rec_id: "r2", from_id: "u_me", text: "On my list now", at: 7 }],
    reactions: [
      { from_id: "u_me", to_id: "u_f", movie_id: "heat-1995", target: "mark", kind: "popcorn", at: 8 },
      { from_id: "u_f", to_id: "u_me", movie_id: "up-2009", target: "review", kind: "laugh", at: 9 },
    ],
    movies: [{ id: "my-film-2020", doc: { id: "my-film-2020", title: "My Film" }, added_by: "u_me" }, { id: "other-2021", doc: { title: "Other" }, added_by: "u_f" }],
  });
  sb.auth.getUser = async () => ({ data: { user: { id: "u_me", email: "me@example.com", identities: [{ provider: "google", id: "g123" }] } }, error: null });
  sb.functions.invoke = async (name, { body }) =>
    name === "tv" && body.action === "devices"
      ? { data: { count: 1, tvs: [{ linkedAt: "2026-12-01", lastOpened: "2026-12-10" }] }, error: null }
      : { data: {}, error: null };
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(300);

  const out = await store.exportMine();
  assert.equal(out.me.joinedAt, 1);
  assert.deepEqual(
    { name: out.account.name, email: out.account.email, photo: out.account.photo },
    { name: "Titus", email: "me@example.com", photo: "https://x/me.png" },
  );
  assert.deepEqual(out.account.signedInWith, [{ service: "google", id: "g123" }]);
  assert.deepEqual(out.recommendationsSent, [{ id: "r1", to: "u_f", movieId: "heat-1995", note: "Watch this", at: 5 }]);
  assert.deepEqual(out.recommendationsReceived, [{ id: "r2", from: "u_f", movieId: "up-2009", note: "theirs", at: 6 }]);
  // Movie notes: replies say which sent movie they sit under (its id is in the lists above).
  assert.deepEqual(out.movieNoteReplies, [{ onSentMovie: "r2", from: "u_me", text: "On my list now", at: 7 }]);
  // Reactions: the ones I left, and the ones friends left on my updates.
  assert.deepEqual(out.reactions, {
    iLeft: [{ to: "u_f", movieId: "heat-1995", on: "watched or marked", reaction: "popcorn", at: 8 }],
    onMyUpdates: [{ from: "u_f", movieId: "up-2009", on: "review", reaction: "laugh", at: 9 }],
  });
  assert.deepEqual(out.linkedTvs, { count: 1, tvs: [{ linkedAt: "2026-12-01", lastOpened: "2026-12-10" }] });
  assert.deepEqual(out.friendLinks.map((l) => [l.person, l.startedBy, l.status]), [["u_f", "me", "accepted"], ["u_x", "them", "pending"]]);
  assert.deepEqual(out.moviesAdded.map((m) => m.id), ["my-film-2020"]);
  assert.equal(out.couldNotRead, undefined);
  // Only mine: not a friend's name, their photo, or a movie they added.
  const text = JSON.stringify(out);
  for (const theirs of ["Sam", "sam.png", "Other"]) assert.ok(!text.includes(theirs), theirs);

  // An older tv function (count only) and a part that can't be read are both handled.
  sb.functions.invoke = async () => ({ data: { count: 2 }, error: null });
  assert.deepEqual((await store.exportMine()).linkedTvs, { count: 2 });
  sb.functions.invoke = async () => ({ data: null, error: new Error("down") });
  const partial = await store.exportMine();
  assert.deepEqual(partial.couldNotRead, ["linkedTvs"]);
  assert.equal(partial.account.email, "me@example.com");
});

test("supabase adapter: names come from profile_cards, 200 ids at a time; the table is only the fallback", async () => {
  const many = Array.from({ length: 450 }, (_, i) => `u_${i}`);
  const cards = many.map((id) => ({ id, display_name: `N ${id}`, avatar_url: null }));
  // After migration 0022: the table would show only me, so every name must come from the function.
  const after = fakeSupabase({ profile_cards: cards, profiles: [{ id: "u_me", display_name: "Me", avatar_url: null }] }, { cards: true });
  const got = await createSupabaseAdapter(after).names(many);
  assert.equal(Object.keys(got).length, 450);
  assert.equal(got.u_449.name, "N u_449");
  assert.deepEqual(after.writes.filter((w) => w.rpc).map((w) => w.args.ids.length), [200, 200, 50]);
  // Before it: the function isn't there yet, so the old table read still works.
  const before = fakeSupabase({ profiles: cards });
  assert.equal((await createSupabaseAdapter(before).names(["u_3"])).u_3.name, "N u_3");
});

// ---- private settings (NOD-485, migration 0027) --------------------------
test("private settings: saved to private_prefs, not the record friends read, and read back as one", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({
    people: [{ id: ME, doc: { joinedAt: 1, entries: {} } }, { id: SAM, doc: { joinedAt: 2, entries: {}, hidden: { leak: 1 } } }],
    friendships: [{ requester: ME, addressee: SAM, status: "accepted" }, { requester: SAM, addressee: ME, status: "accepted" }],
    private_prefs: [{ owner_id: ME, doc: { hidden: { "up-2009": 5 }, settings: { maxRating: "PG-13" } } }],
  }, { userId: ME });
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(250);
  assert.equal(store.state.me.settings.maxRating, "PG-13");   // joined back into my own record
  assert.ok(store.state.me.hidden["up-2009"]);
  store.setStatus("heat-1995", "want");
  await clock.advance(700);
  const save = sb.writes.find((w) => w.table === "people" && w.op === "update");
  for (const k of ["hidden", "ignored", "starter", "ai", "picks", "seen"]) assert.equal(k in save.payload.doc, false, k);
  assert.equal("maxRating" in save.payload.doc.settings, false);
  assert.equal(save.payload.doc.entries["heat-1995"].s, "want");
  // The private half is sent once (tidied up), then only when it changes.
  const sends = () => sb.writes.filter((w) => w.table === "private_prefs").length;
  const before = sends();
  store.setStatus("up-2009", "want");
  await clock.advance(700);
  assert.equal(sends(), before);
  // Changing a private setting saves it to private_prefs, and the record still goes without it.
  store.patchMe({ settings: { ...store.state.me.settings, maxRating: "R" } });
  await clock.advance(700);
  const priv = sb.writes.filter((w) => w.table === "private_prefs" && w.op === "upsert").at(-1);
  assert.equal(priv.payload.owner_id, ME);
  assert.equal(priv.payload.doc.settings.maxRating, "R");
  assert.ok(priv.payload.doc.hidden["up-2009"]);
  const last = sb.writes.filter((w) => w.table === "people" && w.op === "update").at(-1);
  assert.equal("maxRating" in last.payload.doc.settings, false);
});

test("private settings: the adapter splits and joins records the same way the database does", async () => {
  const { splitPrivate, joinPrivate } = await import("../src/logic/private-prefs.js");
  const doc = { entries: { a: 1 }, ignored: ["x"], hidden: {}, seen: {}, settings: { maxRating: "R", exclude: {}, profileVisibility: "friends", bellOff: [] } };
  const { pub, priv } = splitPrivate(doc);
  assert.deepEqual(pub, { entries: { a: 1 }, settings: { profileVisibility: "friends", bellOff: [] } });
  assert.deepEqual(priv, { ignored: ["x"], hidden: {}, seen: {}, settings: { maxRating: "R", exclude: {} } });
  assert.deepEqual(joinPrivate(pub, priv), doc);
  assert.deepEqual(joinPrivate(pub, null), pub);
});

test("private settings: before 0027 is applied, everything stays in the record like before", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({ people: [{ id: ME, doc: { joinedAt: 1, hidden: { "up-2009": 5 } } }] }, { userId: ME });
  const from = sb.from;
  sb.from = (t) => {
    if (t !== "private_prefs") return from(t);
    const err = { data: null, error: { code: "PGRST205", message: "no table" } };
    const api = { select: () => api, eq: () => api, delete: () => api, upsert: () => api, maybeSingle: async () => err, then: (ok) => Promise.resolve(err).then(ok) };
    return api;
  };
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(250);
  assert.ok(store.state.me.hidden["up-2009"]);
  store.setStatus("heat-1995", "want");
  await clock.advance(700);
  const save = sb.writes.find((w) => w.table === "people" && w.op === "update");
  assert.ok(save.payload.doc.hidden["up-2009"]);
});

test("Find it on TMDB: the server adds the movie; the page never writes to the movie list (NOD-501)", async (t) => {
  const clock = fakeClock(t);
  const sb = fakeSupabase({ people: [{ id: ME, doc: { joinedAt: 1 } }] }, { userId: ME });
  sb.functions.invoke = async (name, { body }) => {
    sb.writes.push({ fn: name, body });
    if (body.search) return { data: { results: [{ tmdbId: 7, title: "Some Film", year: 2021, posterPath: "/sf.jpg" }, { tmdbId: "x", title: "Bad" }] }, error: null };
    if (body.tmdbId === 7) return { data: { movie: { id: "some-film-2021", title: "Some Film", year: 2021, genres: ["Drama"], director: "A. Person", runtime: 99, cast: [] }, posterPath: "/sf.jpg", tmdbId: 7 }, error: null };
    return { data: null, error: { message: "no" } };
  };
  const store = createStore(async () => createSupabaseAdapter(sb));
  await store.start();
  await clock.advance(250);
  const found = await store.findMovies("some film");
  assert.deepEqual(found, [{ tmdbId: 7, title: "Some Film", year: 2021, posterPath: "/sf.jpg" }]);
  const movie = await store.addFromTmdb(7);
  assert.equal(movie.id, "some-film-2021");
  assert.ok(store.state.added.has("some-film-2021"));
  assert.equal(store.state.posters.get("some-film-2021"), "/sf.jpg");
  assert.equal(sb.writes.filter((w) => w.table === "movies").length, 0, "nothing written to movies from the page");
  await assert.rejects((await createSupabaseAdapter(sb)).saveMovie({ id: "x-2000" }));
});
