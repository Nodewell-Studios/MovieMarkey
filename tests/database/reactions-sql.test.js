// Reactions (NOD-399): the database rules in supabase/migrations/0012_reactions.sql, run in
// a real Postgres (PGlite), the same way migrations-sql.test.js does it.
// Titus and Sam are friends. Sam watched Heat and Nope and reviewed both. Titus watched
// Heat only. Friends can read (and react to) all of each other's reviews (NOD-479).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const TITUS = "00000000-0000-0000-0000-00000000000a";
const SAM = "00000000-0000-0000-0000-00000000000b";
const STRANGER = "00000000-0000-0000-0000-00000000000c";

const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}');
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null); -- 2FA apps (0015)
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

async function setup() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  }
  for (const id of [TITUS, SAM, STRANGER]) await db.query("insert into auth.users (id) values ($1)", [id]);
  await db.query("update people set doc = $2 where id = $1", [TITUS, { entries: { "heat-1995": { s: "watched", r: 5 } } }]);
  await db.query("update people set doc = $2 where id = $1", [SAM, { entries: { "heat-1995": { s: "watched", r: 4 }, "nope-2022": { s: "watched", r: 5 }, "up-2009": { s: "want" } } }]);
  await db.query("update people set doc = $2 where id = $1", [STRANGER, { entries: { "heat-1995": { s: "watched", r: 3 } } }]);
  await db.query("insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', 'That diner scene', 1), ($1, 'nope-2022', 'SPOILER ending', 2)", [SAM]);
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  return db;
}

async function as(db, userId, sql, params = [], role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
}
const fails = async (p) => { await assert.rejects(p); };
const REACT = "insert into reactions (from_id, to_id, movie_id, target, kind, at) values ($1, $2, $3, $4, $5, 1)";
const count = async (db) => Number((await db.query("select count(*)::int as n from reactions")).rows[0].n);

test("a friend can react to your watched, rating and marked movies", async () => {
  const db = await setup();
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]);
  await as(db, TITUS, REACT, [TITUS, SAM, "nope-2022", "mark", "scream"]); // a rating
  await as(db, TITUS, REACT, [TITUS, SAM, "up-2009", "mark", "laugh"]);    // a Marked movie
  await as(db, SAM, REACT, [SAM, TITUS, "heat-1995", "mark", "laugh"]);
  assert.equal(await count(db), 4);
});

test("reviews: a friend can react to any review, watched or not (NOD-479)", async () => {
  const db = await setup();
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "review", "popcorn"]);
  // Titus hasn't watched Nope, but friends read all reviews, so he can react to it.
  await as(db, TITUS, REACT, [TITUS, SAM, "nope-2022", "review", "scream"]);
  // No review of Up exists, so there's nothing to react to.
  await fails(as(db, TITUS, REACT, [TITUS, SAM, "up-2009", "review", "laugh"]));
  // A stranger (not a friend) can't react to a review, even one of a movie they watched.
  await fails(as(db, STRANGER, REACT, [STRANGER, SAM, "heat-1995", "review", "laugh"]));
});

test("no reacting to things that aren't there, to yourself, or as someone else", async () => {
  const db = await setup();
  await fails(as(db, TITUS, REACT, [TITUS, SAM, "jaws-1975", "mark", "popcorn"]));   // Sam doesn't have Jaws
  await fails(as(db, TITUS, REACT, [TITUS, TITUS, "heat-1995", "mark", "popcorn"])); // yourself
  await fails(as(db, TITUS, REACT, [SAM, TITUS, "heat-1995", "mark", "popcorn"]));   // pretending to be Sam
  await fails(as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "heart"]));     // not one of the three
  await fails(as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "story", "popcorn"]));  // not mark or review
  assert.equal(await count(db), 0);
});

test("only friends: strangers can't react, and an ex-friend can't react any more", async () => {
  const db = await setup();
  await fails(as(db, STRANGER, REACT, [STRANGER, SAM, "heat-1995", "mark", "popcorn"]));
  await fails(as(db, TITUS, REACT, [TITUS, STRANGER, "heat-1995", "mark", "popcorn"]));
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]);
  await db.query("delete from friendships");
  await fails(as(db, TITUS, REACT, [TITUS, SAM, "nope-2022", "mark", "popcorn"]));
  // Swapping the emoji is refused too; the old reaction stays as it was.
  await fails(as(db, TITUS, "update reactions set kind = 'laugh' where from_id = $1", [TITUS]));
  assert.equal((await db.query("select kind from reactions")).rows[0].kind, "popcorn");
});

test("only the two people on a reaction can see it; signed-out visitors get nothing", async () => {
  const db = await setup();
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]);
  assert.equal((await as(db, TITUS, "select kind from reactions")).rows.length, 1);
  assert.equal((await as(db, SAM, "select kind from reactions")).rows.length, 1);
  assert.equal((await as(db, STRANGER, "select kind from reactions")).rows.length, 0);
  await fails(as(db, null, "select kind from reactions", [], "anon"));
});

test("one per update: swap the emoji, and only your own; nothing else can be changed", async () => {
  const db = await setup();
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]);
  await fails(as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "laugh"])); // a second row for the same update
  // The site swaps by changing just the emoji and time of the row already there (NOD-552).
  await as(db, TITUS, `update reactions set kind = 'laugh', at = 2
    where from_id = $1 and to_id = $2 and movie_id = 'heat-1995' and target = 'mark'`, [TITUS, SAM]);
  assert.equal((await db.query("select kind from reactions")).rows[0].kind, "laugh");
  // Sam can't change Titus's reaction, and nobody can move it to another movie or person.
  await as(db, SAM, "update reactions set kind = 'scream'");
  assert.equal((await db.query("select kind from reactions")).rows[0].kind, "laugh");
  await fails(as(db, TITUS, "update reactions set movie_id = 'nope-2022'"));
  await fails(as(db, TITUS, "update reactions set to_id = $1", [STRANGER]));
});

test("taking it away: the one who reacted, or the friend it was on; not a stranger", async () => {
  const db = await setup();
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]);
  await as(db, TITUS, REACT, [TITUS, SAM, "nope-2022", "mark", "popcorn"]);
  await as(db, STRANGER, "delete from reactions");
  assert.equal(await count(db), 2);
  await as(db, TITUS, "delete from reactions where movie_id = 'heat-1995'");
  await as(db, SAM, "delete from reactions where movie_id = 'nope-2022'");
  assert.equal(await count(db), 0);
});

test("a deleted review takes its reactions with it; the rating's reactions stay", async () => {
  const db = await setup();
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "review", "popcorn"]);
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "laugh"]);
  await as(db, SAM, "delete from reviews where person_id = $1 and movie_id = 'heat-1995'", [SAM]);
  assert.deepEqual((await db.query("select target from reactions")).rows, [{ target: "mark" }]);
});

test("deleting an account takes every reaction to and from it", async () => {
  const db = await setup();
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]);
  await as(db, SAM, REACT, [SAM, TITUS, "heat-1995", "mark", "laugh"]);
  await db.query("delete from auth.users where id = $1", [SAM]);
  assert.equal(await count(db), 0);
});

// If you do this: save a reaction from the site with supabase .upsert()
// Then this happens: Supabase sends "on conflict do update set" with EVERY column, the
// database refuses it (you may only change kind and at), and no reaction ever saves.
// That was NOD-552: every tap on the live site came back "permission denied".
test("the site's upsert is refused, so the site must save with a plain insert (NOD-552)", async () => {
  const db = await setup();
  const UPSERT = `${REACT} on conflict (from_id, to_id, movie_id, target) do update set
    from_id = excluded.from_id, to_id = excluded.to_id, movie_id = excluded.movie_id,
    target = excluded.target, kind = excluded.kind, at = excluded.at`;
  await assert.rejects(as(db, TITUS, UPSERT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]), /permission denied/);
  await as(db, TITUS, REACT, [TITUS, SAM, "heat-1995", "mark", "popcorn"]);
  assert.equal(await count(db), 1);
});
