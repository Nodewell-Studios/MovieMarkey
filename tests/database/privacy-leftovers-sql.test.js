// Privacy leftovers (NOD-533, migration 0039_privacy_leftovers.sql). Markey's AI leftovers are
// gone, and the four getting-started notes (welcomed, friendTipDone, blankCanvas, toured) moved
// from people.doc, which friends download, to private_prefs, which only you can read.
// Run in a real Postgres (PGlite), as Titus, his friend Sam, and nobody signed in.
//
// If you do this: strip the notes without copying them first, or drop the notes_stay_done trigger
// Then this happens: the tests below fail, because everyone would get the welcome card again.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { splitPrivate, joinPrivate } from "../../src/logic/private-prefs.js";

const TITUS = "00000000-0000-0000-0000-00000000000a";
const SAM = "00000000-0000-0000-0000-00000000000b";
const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);

// Just enough of Supabase's own setup for the migrations to run (as in migrations-sql.test.js).
const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}');
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null);
  create role authenticated nologin;
  create role anon nologin;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create publication supabase_realtime;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;
const runMigration = async (db, file) => db.exec(await readFile(new URL(file, MIGRATIONS), "utf8"));

// before: stop at this migration file, to test what it does to data that's already there.
async function setup({ before = null } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const file of (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql") && (!before || f < before)).sort()) {
    await runMigration(db, file);
  }
  for (const [id, name] of [[TITUS, "Titus"], [SAM, "Sam"]]) {
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [id, { full_name: name }]);
  }
  return db;
}

// Run SQL as a signed-in person.
async function as(db, userId, sql, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
}
const fails = async (p) => { await assert.rejects(p); };
const docOf = async (db, id) => (await db.query("select doc from people where id = $1", [id])).rows[0].doc;

const NOTES = ["welcomed", "friendTipDone", "blankCanvas", "toured"];
const prefsOf = async (db, id) => (await db.query("select doc from private_prefs where owner_id = $1", [id])).rows[0]?.doc;

test("privacy leftovers: the move keeps everyone's getting-started notes and drops the AI's (0039)", async () => {
  const db = await setup({ before: "0039_privacy_leftovers.sql" });
  await db.query("update people set doc = $2 where id = $1", [TITUS, { joinedAt: 5, welcomed: true, toured: true, friendTipDone: false, entries: {} }]);
  await db.query("update people set doc = $2 where id = $1", [SAM, { joinedAt: 6, blankCanvas: true, entries: {} }]);
  await db.query("insert into private_prefs (owner_id, doc) values ($1, $2)", [TITUS, { hidden: { x: 1 }, ai: { used: 3 }, picks: { day: "2026-12-01", items: [] } }]);
  await db.query("insert into markey_usage (user_id, used) values ($1, 2)", [TITUS]);
  await runMigration(db, "0039_privacy_leftovers.sql");

  // The yes notes moved to private settings (a no is the same as none), next to what was there.
  assert.deepEqual(await prefsOf(db, TITUS), { hidden: { x: 1 }, welcomed: true, toured: true });
  assert.deepEqual(await prefsOf(db, SAM), { blankCanvas: true });
  // Nothing left in the record friends read, and joinedAt stays there.
  for (const id of [TITUS, SAM]) {
    const d = await docOf(db, id);
    for (const k of [...NOTES, "ai", "picks"]) assert.equal(k in d, false, k);
    assert.ok(d.joinedAt > 0);
  }
  // The AI's usage table is gone.
  assert.equal((await db.query("select to_regclass('public.markey_usage') as t")).rows[0].t, null);
});

test("privacy leftovers: a friend reading your record gets no getting-started notes (0039)", async () => {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  // An old page still sends the notes (and the AI's leftovers) inside the record.
  await as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { joinedAt: 5, welcomed: true, toured: true, ai: { used: 1 }, picks: null, entries: {} }]);
  const samSees = (await as(db, SAM, "select doc from people where id = $1", [TITUS])).rows[0].doc;
  for (const k of [...NOTES, "ai", "picks"]) assert.equal(k in samSees, false, k);
  assert.equal(samSees.joinedAt, 5);
  // The yes ones still count: they were kept in Titus's private settings, which Sam can't read.
  assert.deepEqual(await prefsOf(db, TITUS), { welcomed: true, toured: true });
  assert.equal((await as(db, SAM, "select * from private_prefs")).rows.length, 0);
});

// The private list lives twice: src/logic/private-prefs.js (the page) and private.pick_private /
// strip_private (the database). If they drift, the page saves a field where the database
// strips it (lost), or friends get one the page thinks is private.
test("privacy leftovers: the database and the website agree on which fields are private (0039)", async () => {
  const db = await setup();
  const doc = {
    entries: { "heat-1995": { s: "watched", r: 5 } }, joinedAt: 5, profile: { tagline: "hi" }, diary: {},
    ignored: [SAM], hidden: { x: 1 }, starter: { love: [] }, seen: { r1: "added" },
    welcomed: true, friendTipDone: false, blankCanvas: true, toured: true,
    settings: { exclude: { people: [] }, maxRating: "R", hideUnrated: true, excludeInSearch: false, profileVisibility: "friends", findable: true, bellOff: [] },
  };
  const { pub, priv } = splitPrivate(doc);
  const { rows } = await db.query("select private.pick_private($1) as p, private.strip_private($1) as s", [doc]);
  assert.deepEqual(rows[0].p, priv);
  assert.deepEqual(rows[0].s, pub);
  for (const k of NOTES) assert.equal(k in pub, false, k);
  assert.equal(pub.joinedAt, 5);
  // Read back as one, your own record is whole again.
  assert.deepEqual(joinPrivate(rows[0].s, rows[0].p), doc);
  // A record with no settings: the page and the database still agree.
  const bare = { joinedAt: 1, toured: true };
  const r2 = (await db.query("select private.pick_private($1) as p, private.strip_private($1) as s", [bare])).rows[0];
  assert.deepEqual({ pub: r2.s, priv: r2.p }, splitPrivate(bare));
  // An odd record (not an object) splits into nothing, and joins back to just the record.
  for (const odd of ["x", [1, 2], null, 3]) assert.deepEqual(splitPrivate(odd), { pub: {}, priv: {} }, String(odd));
  assert.deepEqual(joinPrivate({ joinedAt: 1 }, [1]), { joinedAt: 1 });
  assert.deepEqual(joinPrivate({ joinedAt: 1 }, { settings: { maxRating: "R" } }), { joinedAt: 1, settings: { maxRating: "R" } });
});

test("privacy leftovers: an old page saving its private half can't undo a finished tutorial (0039)", async () => {
  const db = await setup();
  const save = "insert into private_prefs (owner_id, doc, updated_at) values ($1, $2, now()) "
    + "on conflict (owner_id) do update set owner_id = excluded.owner_id, doc = excluded.doc, updated_at = excluded.updated_at";
  await as(db, TITUS, save, [TITUS, { hidden: { a: 1 }, toured: true, welcomed: true }]);
  // The old page's private half has no notes in it (and a no can't undo a yes either).
  await as(db, TITUS, save, [TITUS, { hidden: { b: 2 }, welcomed: false }]);
  assert.deepEqual(await prefsOf(db, TITUS), { hidden: { b: 2 }, toured: true, welcomed: true });
  // Copying the notes in a record never writes into someone else's private settings.
  assert.equal((await as(db, TITUS, "update people set doc = $2 where id = $1", [SAM, { welcomed: true }])).affectedRows, 0);
  assert.equal(await prefsOf(db, SAM), undefined);
  await fails(as(db, TITUS, "select private.done_notes('{}')"));
});
