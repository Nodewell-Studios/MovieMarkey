// A movie's extras through the database (src/store/adapters/movies-db.js): what it asks the
// movies server function and the shared tables, and how a failure comes back. The database
// here is a pretend one, so nothing reaches the live site.
import test from "node:test";
import assert from "node:assert/strict";
import { movieMethods } from "../../src/store/adapters/movies-db.js";

// A pretend Supabase client. `invoke` answers the movies function; `tables` answers reads.
function fakeSupabase({ invoke = async () => ({ data: null, error: null }), tables = {} } = {}) {
  const asked = [];
  const supabase = {
    functions: { invoke: async (name, opts) => { asked.push([name, opts.body]); return invoke(opts.body); } },
    from(table) {
      const q = { table, filters: [] };
      const chain = {
        select: (cols) => { q.cols = cols; return chain; },
        eq: (col, v) => { q.filters.push(["eq", col, v]); return chain; },
        in: (col, v) => { q.filters.push(["in", col, v]); asked.push([table, q.filters.at(-1)]); return tables[table](q); },
        maybeSingle: () => tables[table](q),
      };
      return chain;
    },
  };
  return { db: movieMethods({ supabase }), asked };
}

// The error the Supabase client hands back when a function answers with an error and a body.
const refused = (body) => ({ message: "refused", context: { json: async () => body } });

test("Find it on TMDB asks the movies function with at most 100 letters", async () => {
  const { db, asked } = fakeSupabase({ invoke: async () => ({ data: { results: [{ tmdbId: 949 }] }, error: null }) });
  assert.deepEqual(await db.findMovies("h".repeat(150)), [{ tmdbId: 949 }]);
  assert.deepEqual(asked, [["movies", { search: "h".repeat(100) }]]);
  assert.deepEqual(await fakeSupabase().db.findMovies("heat"), [], "no results, an empty list");
  await assert.rejects(fakeSupabase({ invoke: async () => ({ error: refused({}) }) }).db.findMovies("heat"), { code: "unavailable" });
});

test("Adding one and trigger warnings pass on the server's own words, cut to 120 letters", async () => {
  for (const ask of ["addFromTmdb", "getTriggers"]) {
    const ok = fakeSupabase({ invoke: async (body) => ({ data: { body }, error: null }) });
    assert.deepEqual(await ok.db[ask](949), { body: ask === "addFromTmdb" ? { tmdbId: 949 } : { triggers: 949 } });
    const told = fakeSupabase({ invoke: async () => ({ error: refused({ error: `Too many today${"!".repeat(200)}` }) }) });
    await assert.rejects(told.db[ask](949), (e) => e.code === "unavailable" && e.message.length === 120 && e.message.startsWith("Too many today"));
    const odd = fakeSupabase({ invoke: async () => ({ error: refused({ error: { not: "words" } }) }) });
    await assert.rejects(odd.db[ask](949), { code: "unavailable", message: "" }, "only words are passed on");
    const noBody = fakeSupabase({ invoke: async () => ({ error: { context: { json: async () => { throw new Error("empty"); } } } }) });
    await assert.rejects(noBody.db[ask](949), { code: "unavailable", message: "" });
    const bare = fakeSupabase({ invoke: async () => ({ error: { message: "network" } }) });
    await assert.rejects(bare.db[ask](949), { code: "unavailable", message: "" });
  }
});

test("Details come from the details table; a database error is thrown in the store's words", async () => {
  let answer = { data: { doc: { overview: "A heist." } }, error: null };
  const { db } = fakeSupabase({ tables: { details: async (q) => { assert.deepEqual(q.filters, [["eq", "movie_id", "heat-1995"]]); return answer; } } });
  assert.deepEqual(await db.getDetails("heat-1995"), { overview: "A heist." });
  answer = { data: null, error: null };
  assert.equal(await db.getDetails("heat-1995"), null);
  answer = { data: null, error: { code: "42501", message: "row-level security" } };
  await assert.rejects(db.getDetails("heat-1995"), { code: "invalid_argument" });
});

test("Posters are read only for the movies asked, 150 at a time, and a failed read gives none", async () => {
  const ids = Array.from({ length: 320 }, (_, i) => `m${i}`);
  const { db, asked } = fakeSupabase({
    tables: { posters: async (q) => ({ data: q.filters[0][2].map((id) => ({ movie_id: id, path: id === "m0" ? "/m0.jpg" : null, tmdb_id: id === "m1" ? 11 : null })), error: null }) },
  });
  const got = await db.getPosters([...ids, 42, null]);
  assert.deepEqual(asked.map(([, f]) => f[2].length), [150, 150, 20], "3 reads for 320 ids; ids that aren't text are left out");
  assert.equal(Object.keys(got.posters).length, 320);
  assert.equal(got.posters.m0, "/m0.jpg");
  assert.deepEqual(got.tmdbIds, { m1: 11 }, "only real TMDB numbers");
  assert.deepEqual(await db.getPosters(), { posters: {}, tmdbIds: {} }, "nothing asked, nothing read");
  const down = fakeSupabase({ tables: { posters: async () => ({ data: null, error: { message: "down" } }) } });
  assert.deepEqual(await down.db.getPosters(["m1"]), { posters: {}, tmdbIds: {} });
});

test("Finding posters and where to watch ask the movies function; odd answers become empty", async () => {
  const { db, asked } = fakeSupabase({
    invoke: async (body) => ({ data: body.posters ? { posters: { a: "/a.jpg" }, tmdbIds: "junk" } : { watch: { stream: [] } }, error: null }),
  });
  assert.deepEqual(await db.findPosters([{ id: "a", title: "A", year: 2001 }]), { posters: { a: "/a.jpg" }, tmdbIds: {} });
  assert.deepEqual(await db.getWatch("heat-1995"), { stream: [] });
  assert.deepEqual(asked.map(([, b]) => Object.keys(b)[0]), ["posters", "watch"]);
  assert.equal(await fakeSupabase({ invoke: async () => ({ data: {}, error: null }) }).db.getWatch("x"), null);
  const down = fakeSupabase({ invoke: async () => ({ error: { message: "down" } }) });
  await assert.rejects(down.db.findPosters([]), { code: "unavailable" });
  await assert.rejects(down.db.getWatch("x"), { code: "unavailable" });
});
