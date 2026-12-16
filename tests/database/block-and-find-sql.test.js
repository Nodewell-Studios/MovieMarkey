// Find by name and Block (NOD-465): the database rules in
// supabase/migrations/0018_block_and_find.sql, run in a real Postgres (PGlite), the same
// way migrations-sql.test.js does it.
// Titus and Sam are friends. Sam's taste is open to everyone. Stranger is nobody's friend.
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

async function setup() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  }
  for (const [id, name] of [[TITUS, "Titus MacPhee"], [SAM, "Sam Rivers"], [STRANGER, "Stranger Sam"]]) {
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [id, { full_name: name }]);
  }
  await db.query("update people set doc = $2 where id = $1", [SAM, { entries: { "heat-1995": { s: "watched", r: 4 } } }]);
  await db.query("update profiles set profile_visibility = 'everyone' where id = $1", [SAM]);
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  return db;
}

async function as(db, userId, sql, params = [], role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
}
const fails = async (p) => { await assert.rejects(p); };
const find = async (db, who, q) => (await as(db, who, "select id, display_name from find_people($1)", [q])).rows;

test("find by name is off until you turn it on", async () => {
  const db = await setup();
  assert.deepEqual(await find(db, STRANGER, "Titus"), []);
  await as(db, TITUS, "update profiles set findable = true where id = $1", [TITUS]);
  assert.deepEqual(await find(db, STRANGER, "titus"), [{ id: TITUS, display_name: "Titus MacPhee" }]);
  assert.deepEqual(await find(db, STRANGER, "acph"), [{ id: TITUS, display_name: "Titus MacPhee" }], "the middle of a name works");
});

test("find by name needs 3 letters, never finds you, and only gives name and picture", async () => {
  const db = await setup();
  for (const id of [TITUS, SAM, STRANGER]) await db.query("update profiles set findable = true where id = $1", [id]);
  assert.deepEqual(await find(db, STRANGER, "sa"), [], "2 letters find nobody");
  assert.deepEqual(await find(db, STRANGER, "%%%"), [], "wildcards are plain letters");
  assert.deepEqual((await find(db, STRANGER, "sam")).map((r) => r.id), [SAM], "not yourself");
  const cols = (await as(db, STRANGER, "select * from find_people('sam')")).fields.map((f) => f.name);
  assert.deepEqual(cols, ["id", "display_name", "avatar_url"]);
  await fails(as(db, null, "select * from find_people('sam')", [], "anon"));
});

test("you can't switch on someone else's find-me switch", async () => {
  const db = await setup();
  await as(db, STRANGER, "update profiles set findable = true where id = $1", [TITUS]);
  const { rows } = await db.query("select findable from profiles where id = $1", [TITUS]);
  assert.equal(rows[0].findable, false);
});

test("blocking ends the friendship and hides your taste", async () => {
  const db = await setup();
  // Before: Titus reads Sam (friends). Stranger doesn't, even with Sam set to Everyone (0026).
  assert.equal((await as(db, TITUS, "select id from people where id = $1", [SAM])).rows.length, 1);
  assert.equal((await as(db, STRANGER, "select id from people where id = $1", [SAM])).rows.length, 0);
  await as(db, SAM, "insert into blocks (blocker, blocked) values ($1, $2), ($1, $3)", [SAM, TITUS, STRANGER]);
  assert.equal((await db.query("select * from friendships")).rows.length, 0, "the friendship is gone");
  assert.equal((await as(db, TITUS, "select id from people where id = $1", [SAM])).rows.length, 0);
  assert.equal((await as(db, STRANGER, "select id from people where id = $1", [SAM])).rows.length, 0, "even with taste open to everyone");
  assert.equal((await as(db, STRANGER, "select id from profile_cards($1)", [[SAM]])).rows.length, 0, "not even the name");
  // Sam still sees who's on the list.
  assert.equal((await as(db, SAM, "select id from profile_cards($1)", [[TITUS, STRANGER]])).rows.length, 2);
});

test("a blocked person can't send a request, find you, or see your block list", async () => {
  const db = await setup();
  await db.query("update profiles set findable = true where id = $1", [SAM]);
  await as(db, SAM, "insert into blocks (blocker, blocked) values ($1, $2)", [SAM, STRANGER]);
  await fails(as(db, STRANGER, "insert into friendships (requester, addressee) values ($1, $2)", [STRANGER, SAM]));
  await fails(as(db, SAM, "insert into friendships (requester, addressee) values ($1, $2)", [SAM, STRANGER]));
  assert.deepEqual(await find(db, STRANGER, "sam"), []);
  assert.deepEqual(await find(db, TITUS, "sam"), [{ id: SAM, display_name: "Sam Rivers" }]);
  assert.equal((await as(db, STRANGER, "select * from blocks")).rows.length, 0, "never told");
  await fails(as(db, STRANGER, "insert into blocks (blocker, blocked) values ($1, $2)", [SAM, TITUS]));
});

test("unblock: only your own, and then a request works again", async () => {
  const db = await setup();
  await as(db, SAM, "insert into blocks (blocker, blocked) values ($1, $2)", [SAM, STRANGER]);
  await as(db, STRANGER, "delete from blocks where blocker = $1", [SAM]);
  assert.equal((await db.query("select * from blocks")).rows.length, 1, "the blocked person can't undo it");
  await as(db, SAM, "delete from blocks where blocked = $1", [STRANGER]);
  await as(db, STRANGER, "insert into friendships (requester, addressee) values ($1, $2)", [STRANGER, SAM]);
  assert.equal((await db.query("select * from friendships where requester = $1", [STRANGER])).rows.length, 1);
});

// ---- 0024_tighten.sql (NOD-470): a block also clears nights and sent movies ----
test("blocking also removes sent movies and each other from movie nights", async () => {
  const db = await setup();
  await as(db, TITUS, "insert into recs (from_id, to_id, movie_id, at) values ($1, $2, 'heat-1995', 1)", [TITUS, SAM]);
  await as(db, SAM, "insert into recs (from_id, to_id, movie_id, at) values ($1, $2, 'heat-1995', 2)", [SAM, TITUS]);
  const night = (await as(db, SAM, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now()) returning id", [SAM])).rows[0].id;
  await as(db, SAM, "insert into movie_night_invites (night_id, person_id) values ($1, $2)", [night, TITUS]);
  await as(db, TITUS, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'I am in')", [night, TITUS]);
  await as(db, SAM, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'Great')", [night, SAM]);

  await as(db, SAM, "insert into blocks (blocker, blocked) values ($1, $2)", [SAM, TITUS]);
  assert.equal((await db.query("select * from recs")).rows.length, 0, "sent movies, both ways");
  assert.equal((await db.query("select * from movie_night_invites")).rows.length, 0, "off the guest list");
  assert.deepEqual((await db.query("select text from movie_night_comments")).rows, [{ text: "Great" }], "their chat lines go, the host's stay");
  assert.equal((await as(db, TITUS, "select id from movie_nights")).rows.length, 0, "the blocked person no longer sees the night");
  await fails(as(db, TITUS, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'still here?')", [night, TITUS]));
});

test("two guests at someone else's night: after a block neither sees the other's chat lines", async () => {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, STRANGER]);
  const night = (await as(db, TITUS, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now()) returning id", [TITUS])).rows[0].id;
  await as(db, TITUS, "insert into movie_night_invites (night_id, person_id) values ($1, $2), ($1, $3)", [night, SAM, STRANGER]);
  await as(db, SAM, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'from Sam')", [night, SAM]);
  await as(db, STRANGER, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'from Stranger')", [night, STRANGER]);
  await as(db, SAM, "insert into blocks (blocker, blocked) values ($1, $2)", [SAM, STRANGER]);
  const seen = async (who) => (await as(db, who, "select text from movie_night_comments order by text")).rows.map((r) => r.text);
  assert.deepEqual(await seen(SAM), ["from Sam"]);
  assert.deepEqual(await seen(STRANGER), ["from Stranger"]);
  assert.deepEqual(await seen(TITUS), ["from Sam", "from Stranger"], "the host, who blocked nobody, still sees both");
});
