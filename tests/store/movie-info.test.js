// A movie's extra facts in the store (src/store/movie-info.js): Find it on TMDB, adding one,
// details, where to watch and trigger warnings. Each is read when asked, cleaned, and kept for
// the visit; anything odd from the database is dropped, never shown.
import test from "node:test";
import assert from "node:assert/strict";
import { movieInfoMethods } from "../../src/store/movie-info.js";

// The store's insides that movie-info.js uses. `seen` records what it did.
function fakeCore(adapter, { canChange = true } = {}) {
  const seen = { emits: 0, posters: 0, problems: [], took: [] };
  const core = {
    state: { added: new Map(), details: new Map(), watch: new Map(), triggers: new Map(), note: "" },
    adapter,
    emit: () => seen.emits++,
    emitPosters: () => seen.posters++,
    problem: (e) => seen.problems.push(e),
    canChange: () => canChange,
    takePosters: (p) => seen.took.push(p),
  };
  return { store: movieInfoMethods(core), seen, state: core.state };
}

test("Find it on TMDB: up to 10 clean matches, junk dropped", async () => {
  const raw = [
    { tmdbId: 949, title: "Heat", year: 1995, posterPath: "/heat.jpg" },
    { tmdbId: -1, title: "Bad number" },
    { tmdbId: 7, title: 42 },
    { tmdbId: 8, title: "T".repeat(200), year: "1999", posterPath: 5 },
    ...Array.from({ length: 12 }, (_, i) => ({ tmdbId: 100 + i, title: `Film ${i}` })),
  ];
  const { store } = fakeCore({ findMovies: async (q) => (q === "heat" ? raw : "not a list") });
  const found = await store.findMovies("heat");
  assert.equal(found.length, 10);
  assert.deepEqual(found[0], { tmdbId: 949, title: "Heat", year: 1995, posterPath: "/heat.jpg" });
  assert.deepEqual(found[1], { tmdbId: 8, title: "T".repeat(120), year: null, posterPath: null }, "a long title is cut, a bad year or poster is null");
  assert.deepEqual(await store.findMovies("other"), [], "an answer that isn't a list finds nothing");
  await assert.rejects(fakeCore({}).store.findMovies("heat"), { code: "unavailable" });
});

test("Adding from TMDB keeps the movie, its poster and its TMDB number", async () => {
  const movie = { id: "heat-1995", title: "Heat", year: 1995, genres: ["Crime"] };
  const { store, seen, state } = fakeCore({ addFromTmdb: async (n) => ({ movie, posterPath: "/heat.jpg", tmdbId: n }) });
  const added = await store.addFromTmdb(949);
  assert.equal(added.id, "heat-1995");
  assert.equal(state.added.get("heat-1995"), added);
  assert.deepEqual(seen.took, [{ posters: { "heat-1995": "/heat.jpg" }, tmdbIds: { "heat-1995": 949 } }]);
  assert.deepEqual([seen.posters, seen.emits], [1, 1]);
  const noNumber = fakeCore({ addFromTmdb: async () => ({ movie }) });
  await noNumber.store.addFromTmdb(949);
  assert.deepEqual(noNumber.seen.took, [{ posters: { "heat-1995": null }, tmdbIds: {} }]);
});

test("Adding from TMDB: the server's own words show; any other failure is reported", async () => {
  const told = fakeCore({ addFromTmdb: async () => { throw { code: "unavailable", message: "Too many new movies were added today" }; } });
  assert.equal(await told.store.addFromTmdb(949), null);
  assert.equal(told.state.note, "Too many new movies were added today");
  assert.deepEqual([told.seen.emits, told.seen.problems.length], [1, 0]);
  const junk = fakeCore({ addFromTmdb: async () => ({ movie: { id: "../bad", title: "x" } }) });
  assert.equal(await junk.store.addFromTmdb(949), null, "a movie that fails the checkpoint isn't kept");
  assert.deepEqual(junk.seen.problems, [{ code: "unavailable" }]);
  assert.equal(junk.state.added.size, 0);
  const calls = [];
  const adapter = { addFromTmdb: async (n) => calls.push(n) };
  assert.equal(await fakeCore(adapter).store.addFromTmdb("949"), null, "a number only");
  assert.equal(await fakeCore(adapter, { canChange: false }).store.addFromTmdb(949), null);
  assert.equal(await fakeCore({}).store.addFromTmdb(949), null);
  assert.deepEqual(calls, []);
});

test("Details are read once per movie; an empty or failed read isn't kept", async () => {
  const calls = [];
  const docs = { a: { overview: "A heist.", cast: [{ name: "Al Pacino", role: "Vincent" }] }, b: { overview: "", cast: [] } };
  const { store, state } = fakeCore({ getDetails: async (id) => { calls.push(id); if (id === "c") throw new Error("down"); return docs[id]; } });
  const a = await store.getDetails("a");
  assert.equal(a.overview, "A heist.");
  assert.equal(await store.getDetails("a"), a, "the second ask is answered from memory");
  assert.equal(await store.getDetails("b"), null, "nothing to show isn't kept");
  assert.equal(await store.getDetails("c"), null, "a failed read is treated as missing");
  assert.deepEqual(calls, ["a", "b", "c"]);
  assert.deepEqual([...state.details.keys()], ["a"]);
});

test("Where to watch: asked once per visit; a failed ask is tried again next time", async () => {
  let fail = true;
  const calls = [];
  const { store, state } = fakeCore({
    getWatch: async (id) => {
      calls.push(id);
      if (fail) throw new Error("down");
      return { link: "https://www.themoviedb.org/movie/949/watch", stream: [{ provider_name: "Max", logo_path: "/max.jpg" }] };
    },
  });
  assert.equal(await store.getWatch("heat-1995"), null);
  assert.equal(state.watch.size, 0, "not remembered");
  fail = false;
  const where = await store.getWatch("heat-1995");
  assert.deepEqual(where.stream.map((p) => p.name), ["Max"]);
  assert.equal(await store.getWatch("heat-1995"), where);
  assert.deepEqual(calls, ["heat-1995", "heat-1995"]);
  assert.equal(await fakeCore({}).store.getWatch("heat-1995"), null, "no way to ask, nothing to show");
});

test("Trigger warnings: looked up only when asked, kept, and a bad answer throws", async () => {
  const calls = [];
  const { store } = fakeCore({
    getTriggers: async (id) => {
      calls.push(id);
      return id === "bad" ? "nonsense" : { found: true, dtddId: 12, topics: [{ name: "A dog dies", yes: 3, no: 1 }] };
    },
  });
  const t = await store.getTriggers("heat-1995");
  assert.deepEqual(t, { found: true, dtddId: 12, topics: [{ name: "A dog dies", yes: 3, no: 1 }] });
  assert.equal(await store.getTriggers("heat-1995"), t);
  await assert.rejects(store.getTriggers("bad"), { code: "unavailable" });
  assert.deepEqual(calls, ["heat-1995", "bad"]);
  await assert.rejects(fakeCore({}).store.getTriggers("heat-1995"), { code: "unavailable" });
});
