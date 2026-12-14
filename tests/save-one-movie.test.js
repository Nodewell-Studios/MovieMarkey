// Save one movie at a time (NOD-488, migration 0029): a tap sends only what changed, two
// devices can't wipe each other's marks, and a live update re-reads only the row it names.
// The database side (patch_me itself) is tested in a real Postgres in sql.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store/store.js";
import { createSupabaseAdapter, publicPart } from "../src/store/adapters/supabase.js";
import { changesBetween, applyChanges } from "../src/store/changes.js";
import { fakeClock } from "./wait.js";

const seen = (r, at) => ({ s: "watched", r, at });
const want = (at) => ({ s: "want", r: null, at });

// A pretend Supabase that keeps one shared database, so two "devices" (two adapters) can
// use it at once. patch_me works like the real one (applyChanges). Live updates go to
// every device that listens, with the changed row's id, like Supabase sends them.
// carry: live updates carry the whole changed row, like real Supabase ones do (NOD-501).
function fakeDb(people, { patchMe = true, carry = false } = {}) {
  const db = { people, private_prefs: [] };
  const listeners = [];
  const log = [];
  const tell = (id) => {
    const row = db.people.find((r) => r.id === id);
    for (const fn of listeners) fn(carry && row ? { eventType: "UPDATE", new: structuredClone(row), errors: null } : { new: { id } });
  };
  // offline.deaf: that device hears no live updates.
  function client(userId, { offline = null } = {}) {
    const builder = (table) => {
      const q = { filters: [], op: "select", payload: null, range: null };
      const rows = () => (db[table] || []).filter((r) => q.filters.every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)));
      const run = () => {
        if (q.op === "select") { log.push({ who: userId, table, op: "select", filters: q.filters }); const [a, b] = q.range ?? [0, 999]; return { data: rows().slice(a, b + 1), error: null }; }
        log.push({ who: userId, table, op: q.op, payload: q.payload, size: JSON.stringify(q.payload).length });
        if (q.op === "update" && table === "people") { for (const r of rows()) r.doc = q.payload.doc; for (const r of rows()) tell(r.id); }
        return { data: null, error: null };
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
      auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
      from: builder,
      functions: { invoke: async () => ({ data: null, error: null }) },
      channel: () => ({ on(_kind, _opts, fn) { if (_opts?.table === "people") listeners.push((c) => { if (!offline?.deaf) fn(c); }); return this; }, subscribe() { return this; } }),
      rpc: async (name, args) => {
        log.push({ who: userId, rpc: name, args, size: JSON.stringify(args).length });
        if (name !== "patch_me" || !patchMe) return { data: null, error: { code: "PGRST202", message: "no such function" } };
        const row = db.people.find((r) => r.id === userId);
        row.doc = applyChanges(row.doc, args.p);
        tell(userId);
        return { data: null, error: null };
      },
    };
  }
  return { db, log, client };
}

// The store's timers run on fake time (wait.js): clock.advance(700) passes a save's 500 ms
// at once, and the same way on every machine.
async function device(clock, fake, userId = "u_me", offline = null) {
  const store = createStore(async () => createSupabaseAdapter(fake.client(userId, { offline })));
  await store.start();
  await clock.advance(250);
  return store;
}

test("changes: only what changed, movie by movie", () => {
  const before = { joinedAt: 1, toured: false, entries: { a: want(1), b: seen(4, 2) }, diary: {}, friends: ["x"] };
  const after = { joinedAt: 1, toured: true, entries: { b: seen(5, 2), c: want(3) }, diary: {}, friends: ["x", "y"] };
  const c = changesBetween(before, after);
  assert.deepEqual(c, { entries: { a: null, b: seen(5, 2), c: want(3) }, set: { toured: true } });
  assert.equal(changesBetween(after, after), null);
  const { friends, ...rest } = applyChanges(before, c);
  assert.deepEqual(rest, (({ friends: _f, ...r }) => r)(after)); // friends never travel in a patch
  assert.deepEqual(friends, ["x"]);
});

test("a private field (like Not interested) never goes in the people patch", () => {
  assert.deepEqual(publicPart({ set: { hidden: { a: 1 }, toured: true } }, { toured: true }), { set: { toured: true } });
  assert.equal(publicPart({ set: { hidden: { a: 1 } } }, { toured: true }), null);
});

// 4,999 movies, so the tap fills the Library to its 5,000 cap (movie 5,001 is refused:
// tests/silent-limits.test.js).
test("one tap in a 5,000-movie library sends under 2 KB", async (t) => {
  const clock = fakeClock(t);
  const entries = {};
  for (let i = 0; i < 4999; i += 1) entries[`movie-${i}-2000`] = seen(4, i);
  const fake = fakeDb([{ id: "u_me", doc: { joinedAt: 1, entries } }]);
  const store = await device(clock, fake);
  assert.equal(Object.keys(store.state.me.entries).length, 4999);
  store.setStatus("up-2009", "want");
  await clock.advance(700);
  const saves = fake.log.filter((w) => w.rpc === "patch_me" || (w.table === "people" && w.op === "update"));
  assert.equal(saves.length, 1);
  assert.equal(saves[0].rpc, "patch_me");
  assert.ok(saves[0].size < 2048, `sent ${saves[0].size} bytes`);
  assert.deepEqual(Object.keys(saves[0].args.p.entries), ["up-2009"]);
});

test("two devices: a mark made on one survives the other one's save (the cold review's repro)", async (t) => {
  const clock = fakeClock(t);
  const fake = fakeDb([{ id: "u_me", doc: { joinedAt: 1, entries: { "heat-1995": seen(5, 1) } } }]);
  const laptop = await device(clock, fake);
  const phoneLine = { deaf: false };
  const phone = await device(clock, fake, "u_me", phoneLine);
  phoneLine.deaf = true; // the phone stops hearing anything, so its copy stays old
  laptop.setStatus("a-2001", "watched"); // movie A, on the laptop
  await clock.advance(700);
  assert.ok(fake.db.people[0].doc.entries["a-2001"]);
  // The phone marks B without having heard about A, then reconnects and saves.
  assert.equal(phone.state.me.entries["a-2001"], undefined);
  phone.setStatus("b-2002", "want");
  await clock.advance(700);
  const saved = fake.db.people[0].doc.entries;
  assert.ok(saved["a-2001"], "A is still saved");
  assert.ok(saved["b-2002"], "B is saved");
  assert.ok(saved["heat-1995"]);
  // Back online, it hears again: both devices show both.
  phoneLine.deaf = false;
  await fake.client("u_me").from("people").update({ doc: fake.db.people[0].doc }).eq("id", "u_me");
  await clock.advance(300);
  for (const d of [laptop, phone]) assert.ok(d.state.me.entries["a-2001"] && d.state.me.entries["b-2002"]);
});

test("a live update re-reads only the row it names, not everyone's", async (t) => {
  const clock = fakeClock(t);
  const fake = fakeDb([
    { id: "u_me", doc: { joinedAt: 1 } },
    { id: "u_f", doc: { joinedAt: 2, entries: {} } },
    { id: "u_g", doc: { joinedAt: 3, entries: {} } },
  ]);
  const store = await device(clock, fake);
  const before = fake.log.length;
  // The friend marks a movie on their own device.
  fake.db.people[1].doc = { joinedAt: 2, entries: { "heat-1995": seen(4, 9) } };
  await fake.client("u_f").from("people").update({ doc: fake.db.people[1].doc }).eq("id", "u_f");
  await clock.advance(300);
  const reads = fake.log.slice(before).filter((w) => w.table === "people" && w.op === "select");
  assert.equal(reads.length, 1);
  assert.deepEqual(reads[0].filters, [["id", ["u_f"]]]);
  assert.equal(store.state.people.get("u_f").doc.entries["heat-1995"].r, 4);
  assert.ok(store.state.people.get("u_g").doc.joinedAt, "everyone else is still there");
});

test("before migration 0029 is applied, the whole record is saved like before", async (t) => {
  const clock = fakeClock(t);
  const fake = fakeDb([{ id: "u_me", doc: { joinedAt: 1, entries: { "heat-1995": seen(5, 1) } } }], { patchMe: false });
  const store = await device(clock, fake);
  store.setStatus("up-2009", "want");
  await clock.advance(700);
  const save = fake.log.find((w) => w.table === "people" && w.op === "update");
  assert.ok(save.payload.doc.entries["heat-1995"] && save.payload.doc.entries["up-2009"]);
  store.setStatus("nope-2022", "want");
  await clock.advance(700);
  assert.equal(fake.log.filter((w) => w.table === "people" && w.op === "update").length, 2);
  assert.equal(fake.log.filter((w) => w.rpc === "patch_me").length, 1, "asked for patch_me once, then stopped");
});

test("a save still on its way when you delete your data doesn't bring the old record back", async (t) => {
  const clock = fakeClock(t);
  const sent = [];
  let release = null;
  const adapter = {
    kind: "shared",
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(cb) { cb([{ id: "u_me", data: { joinedAt: 1, entries: { "heat-1995": seen(5, 1) } } }], { confirmed: true }); },
    watchReviews() {}, watchSentTo() {}, watchMovies() {},
    async saveMe(_id, _doc, changes) { sent.push(changes); if (!release) await new Promise((r) => { release = r; }); },
    async deleteAllMine() {},
    async names() { return {}; },
  };
  const store = createStore(async () => adapter);
  await store.start();
  store.setStatus("up-2009", "want");
  await clock.advance(600); // the save is on its way and hasn't finished
  assert.equal(await store.deleteMine(), true);
  release();
  await clock.advance(10);
  store.setStatus("nope-2022", "want");
  await clock.advance(600);
  // Worked out against the empty record: heat-1995 and up-2009 aren't "taken off" again,
  // because after the delete the server has nothing.
  assert.deepEqual(Object.keys(sent[1].entries), ["nope-2022"]);
});

// ---- NOD-501 (cold review H3): a live update that carries the record downloads nothing ----
test("a live update that carries the record is used as it is: nothing is downloaded again", async (t) => {
  const clock = fakeClock(t);
  const fake = fakeDb([
    { id: "u_me", doc: { joinedAt: 1 } },
    { id: "u_f", doc: { joinedAt: 2, entries: {} } },
  ], { carry: true });
  const store = await device(clock, fake);
  const before = fake.log.length;
  fake.db.people[1].doc = { joinedAt: 2, entries: { "heat-1995": seen(4, 9) } };
  await fake.client("u_f").from("people").update({ doc: fake.db.people[1].doc }).eq("id", "u_f");
  // Your own save coming back to you is not read again either (your private half included).
  store.setStatus("up-2009", "want");
  await clock.advance(700);
  const reads = fake.log.slice(before).filter((w) => w.op === "select" && (w.table === "people" || w.table === "private_prefs"));
  assert.deepEqual(reads, []);
  assert.ok(store.state.me.entries["up-2009"]);
});

test("a live update too big to carry its record (or a delete) still reads that one row", async (t) => {
  const clock = fakeClock(t);
  const fake = fakeDb([{ id: "u_me", doc: { joinedAt: 1 } }, { id: "u_f", doc: { joinedAt: 2, entries: {} } }]);
  await device(clock, fake);
  const before = fake.log.length;
  fake.db.people[1].doc = { joinedAt: 2, entries: { "heat-1995": seen(4, 9) } };
  await fake.client("u_f").from("people").update({ doc: fake.db.people[1].doc }).eq("id", "u_f"); // no record in it
  await clock.advance(300);
  const reads = fake.log.slice(before).filter((w) => w.table === "people" && w.op === "select");
  assert.equal(reads.length, 1);
  assert.deepEqual(reads[0].filters, [["id", ["u_f"]]]);
});
