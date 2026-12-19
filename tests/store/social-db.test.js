// The database side of movies you sent, movie notes, reactions and Find by name
// (src/store/adapters/social-db.js), against a pretend Supabase client that writes down
// every call. Nothing here reaches the real database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { socialMethods } from "../../src/store/adapters/social-db.js";
import { until } from "../wait.js";

// A pretend client. `answers[table]` is what a read of that table gets back; `fails[table]`
// is an error every write to it gets (or a function of the write's steps that picks one).
// Every query is written down in `calls`.
function fakeSupabase({ answers = {}, fails = {}, rpc = {} } = {}) {
  const calls = [];
  const channels = [];
  const query = (table) => {
    const call = { table, steps: [] };
    calls.push(call);
    const q = {};
    for (const step of ["select", "eq", "in", "order", "range", "insert", "upsert", "delete", "update"]) {
      q[step] = (...args) => { call.steps.push([step, ...args]); return q; };
    }
    const writes = () => call.steps.some(([s]) => ["insert", "upsert", "delete", "update"].includes(s));
    q.then = (ok, bad) => Promise.resolve(writes()
      ? { data: null, error: (typeof fails[table] === "function" ? fails[table](call.steps) : fails[table]) || null }
      : { data: answers[table] || [], error: null }).then(ok, bad);
    return q;
  };
  return {
    calls,
    channels,
    from: query,
    rpc: async (name, args) => { calls.push({ rpc: name, args }); return rpc[name] || { data: [], error: null }; },
    channel(name) {
      const ch = { name, on: () => ch, subscribe: () => { channels.push(name); return ch; } };
      return ch;
    },
  };
}
const methods = (supabase, pings = []) => socialMethods({ supabase, ping: (ask) => pings.push(ask) });
const stepsOf = (supabase, table) => supabase.calls.filter((c) => c.table === table).map((c) => c.steps);

test("movies I sent: only mine are read, and they arrive as { id, data } with plain names", async () => {
  const supabase = fakeSupabase({ answers: { recs: [{ id: "r1", to_id: "pal", movie_id: "heat-1995", note: "watch it", at: 5 }] } });
  let got = null;
  methods(supabase).watchMySent("me", (rows) => { got = rows; });
  await until(() => got);
  assert.deepEqual(got, [{ id: "r1", data: { to: "pal", movieId: "heat-1995", note: "watch it", at: 5 } }]);
  assert.deepEqual(stepsOf(supabase, "recs")[0].find(([s]) => s === "eq"), ["eq", "from_id", "me"], "only rows I sent");
  assert.deepEqual(supabase.channels, ["mysent:recs"], "recs are live");
});

test("movie notes: every reply I may read, read a page at a time", async () => {
  const supabase = fakeSupabase({ answers: { rec_replies: [{ id: "n1", rec_id: "r1", from_id: "pal", text: "loved it", at: 9 }] } });
  let got = null;
  methods(supabase).watchReplies((rows) => { got = rows; });
  await until(() => got);
  assert.deepEqual(got, [{ id: "n1", data: { recId: "r1", from: "pal", text: "loved it", at: 9 } }]);
  assert.ok(stepsOf(supabase, "rec_replies")[0].some(([s]) => s === "range"), "allRows reads past 1,000 rows");
});

test("reactions: read as plain objects, and the table isn't live (it's re-read quietly, 0028)", async () => {
  const supabase = fakeSupabase({ answers: { reactions: [{ from_id: "pal", to_id: "me", movie_id: "heat-1995", target: "review", kind: "lol", at: 3 }] } });
  let got = null;
  methods(supabase).watchReactions((rows) => { got = rows; });
  await until(() => got);
  assert.deepEqual(got, [{ from: "pal", to: "me", movieId: "heat-1995", target: "review", kind: "lol", at: 3 }]);
  assert.deepEqual(supabase.channels, [], "no live listener on a quiet table");
});

test("a reply is saved as mine, and deleting one only deletes my own", async () => {
  const supabase = fakeSupabase();
  const db = methods(supabase);
  await db.sendReply("me", { recId: "r1", text: "same", at: 7 });
  await db.deleteReply("me", "n1");
  const [sent, gone] = stepsOf(supabase, "rec_replies");
  assert.deepEqual(sent, [["insert", { rec_id: "r1", from_id: "me", text: "same", at: 7 }]]);
  assert.deepEqual(gone, [["delete"], ["eq", "id", "n1"], ["eq", "from_id", "me"]]);
});

test("a refused write comes back as a code the store understands", async () => {
  const db = methods(fakeSupabase({ fails: { rec_replies: { code: "42501", message: "row-level security" }, reactions: { code: "XX000", message: "down" } } }));
  await assert.rejects(db.sendReply("me", { recId: "r1", text: "hi", at: 1 }), { code: "invalid_argument" });
  await assert.rejects(db.react("me", { to: "pal", movieId: "heat-1995", target: "mark", kind: "wow", at: 1 }), { code: "unavailable" });
});

test("a reaction is a plain save, never an upsert (the database refuses those, NOD-552)", async () => {
  const supabase = fakeSupabase();
  const db = methods(supabase);
  const r = { to: "pal", movieId: "heat-1995", target: "mark", kind: "wow", at: 4 };
  await db.react("me", r);
  await db.unreact("me", r);
  const [added, removed] = stepsOf(supabase, "reactions");
  assert.deepEqual(added, [["insert", { from_id: "me", to_id: "pal", movie_id: "heat-1995", target: "mark", kind: "wow", at: 4 }]]);
  assert.deepEqual(removed, [["delete"], ["eq", "from_id", "me"], ["eq", "to_id", "pal"], ["eq", "movie_id", "heat-1995"], ["eq", "target", "mark"]]);
  assert.ok(!supabase.calls.some((c) => c.steps?.some(([s]) => s === "upsert")), "no upsert: 0012 only lets you change kind and at");
});

test("a new emoji on the same update changes just the emoji and time of my old one", async () => {
  const already = { code: "23505", message: "duplicate key" };
  const supabase = fakeSupabase({ fails: { reactions: (steps) => (steps[0][0] === "insert" ? already : null) } });
  await methods(supabase).react("me", { to: "pal", movieId: "heat-1995", target: "review", kind: "lol", at: 9 });
  const [, swapped] = stepsOf(supabase, "reactions");
  assert.deepEqual(swapped, [["update", { kind: "lol", at: 9 }], ["eq", "from_id", "me"], ["eq", "to_id", "pal"], ["eq", "movie_id", "heat-1995"], ["eq", "target", "review"]]);
});

test("sending a movie saves it, then pings my friend's phone; a failed send pings nobody", async () => {
  const pings = [];
  const supabase = fakeSupabase();
  await methods(supabase, pings).sendRec("me", { to: "pal", movieId: "heat-1995", note: "go", at: 2 }, { title: "Heat" });
  assert.deepEqual(stepsOf(supabase, "recs")[0], [["insert", { from_id: "me", to_id: "pal", movie_id: "heat-1995", note: "go", at: 2 }]]);
  assert.deepEqual(pings, [{ kind: "sent", to: "pal", movieId: "heat-1995", title: "Heat" }]);

  const quiet = [];
  const broken = methods(fakeSupabase({ fails: { recs: { code: "XX000", message: "down" } } }), quiet);
  await assert.rejects(broken.sendRec("me", { to: "pal", movieId: "heat-1995", note: "", at: 2 }), { code: "unavailable" });
  assert.deepEqual(quiet, [], "no pop-up for a movie that never arrived");
});

test("Find by name: names and pictures come back plain; a database hiccup says unavailable", async () => {
  const supabase = fakeSupabase({ rpc: { find_people: { data: [{ id: "p1", display_name: "Sam", avatar_url: null }], error: null } } });
  assert.deepEqual(await methods(supabase).findPeople("sam"), [{ id: "p1", name: "Sam", avatarUrl: "" }]);
  assert.deepEqual(supabase.calls.at(-1), { rpc: "find_people", args: { q: "sam" } });
  const down = fakeSupabase({ rpc: { find_people: { data: null, error: { message: "down" } } } });
  await assert.rejects(methods(down).findPeople("sam"), { code: "unavailable" });
});
