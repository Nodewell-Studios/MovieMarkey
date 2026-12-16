// Privacy rules worked out once per read (supabase/migrations/0037_rules_once_per_read.sql),
// run in a real Postgres (PGlite) the same way migrations-sql.test.js does it.
// Titus and Sam are friends. Blocked Bo was Titus's friend until Titus blocked him.
// Stranger is nobody's friend.
//
// If you do this: put a per-row check like private.is_friend(me, owner_id) back in a read rule
// Then this happens: the second test fails, because that check runs once for every row in the
// table and opening the site gets slower with every new member.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const TITUS = "00000000-0000-0000-0000-00000000000a";
const SAM = "00000000-0000-0000-0000-00000000000b";
const STRANGER = "00000000-0000-0000-0000-00000000000c";
const BO = "00000000-0000-0000-0000-00000000000d";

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
  for (const [id, name] of [[TITUS, "Titus"], [SAM, "Sam"], [STRANGER, "Stranger"], [BO, "Bo"]]) {
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [id, { full_name: name }]);
  }
  await db.query("insert into friendships values ($1, $2, 'accepted'), ($3, $1, 'accepted')", [TITUS, SAM, BO]);
  for (const who of [TITUS, SAM, STRANGER, BO]) {
    await db.query("insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', 'Good', 1)", [who]);
    await db.query("insert into lists (owner_id, name) values ($1, 'Faves')", [who]);
    await db.query("insert into list_movies (list_id, movie_id) select id, 'heat-1995' from lists where owner_id = $1", [who]);
  }
  // Sam hosts a night with Titus invited; Stranger hosts one alone.
  await db.query("insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now() + interval '1 day'), ($2, 'heat-1995', now() + interval '1 day')", [SAM, STRANGER]);
  await db.query("insert into movie_night_invites (night_id, person_id) select id, $1 from movie_nights where host_id = $2", [TITUS, SAM]);
  await db.query("insert into movie_night_comments (night_id, person_id, text) select id, host_id, 'Bring snacks' from movie_nights");
  // Sam sent Titus a movie and replied under it; Stranger sent Bo one.
  await db.query("insert into recs (from_id, to_id, movie_id, at) values ($1, $2, 'heat-1995', 1), ($3, $4, 'heat-1995', 1)", [SAM, TITUS, STRANGER, BO]);
  await db.query("insert into rec_replies (rec_id, from_id, text, at) select id, from_id, 'Watch it', 1 from recs");
  // Titus blocks Bo (this also ends their friendship).
  await db.query("insert into blocks (blocker, blocked) values ($1, $2)", [TITUS, BO]);
  return db;
}

async function as(db, userId, sql, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
}
const ids = async (db, who, sql) => (await as(db, who, sql)).rows.map((r) => r.id).sort();

test("everyone still sees exactly what the old rules showed", async () => {
  const db = await setup();
  assert.deepEqual(await ids(db, TITUS, "select id from people"), [TITUS, SAM], "me and my friend, not the blocked or the stranger");
  assert.deepEqual(await ids(db, BO, "select id from people"), [BO], "the blocked one sees only himself");
  assert.deepEqual(await ids(db, STRANGER, "select person_id as id from reviews"), [STRANGER]);
  assert.deepEqual(await ids(db, TITUS, "select person_id as id from reviews"), [TITUS, SAM]);
  assert.deepEqual(await ids(db, SAM, "select owner_id as id from lists"), [TITUS, SAM]);
  assert.deepEqual(await ids(db, SAM, "select l.owner_id as id from list_movies m join lists l on l.id = m.list_id"), [TITUS, SAM]);
  assert.equal((await as(db, STRANGER, "select 1 from list_movies")).rows.length, 1, "only his own list");

  // Movie nights: the host and the invited, nobody else.
  assert.deepEqual(await ids(db, TITUS, "select host_id as id from movie_nights"), [SAM]);
  assert.deepEqual(await ids(db, SAM, "select host_id as id from movie_nights"), [SAM]);
  assert.equal((await as(db, BO, "select 1 from movie_nights")).rows.length, 0);
  assert.equal((await as(db, TITUS, "select 1 from movie_night_invites")).rows.length, 1);
  assert.equal((await as(db, BO, "select 1 from movie_night_invites")).rows.length, 0);
  assert.deepEqual(await ids(db, TITUS, "select person_id as id from movie_night_comments"), [SAM]);
  assert.deepEqual(await ids(db, STRANGER, "select person_id as id from movie_night_comments"), [STRANGER]);

  // Replies under a sent movie: the two people on it.
  assert.deepEqual(await ids(db, TITUS, "select from_id as id from rec_replies"), [SAM]);
  assert.deepEqual(await ids(db, BO, "select from_id as id from rec_replies"), [STRANGER]);
  assert.equal((await as(db, SAM, "select 1 from rec_replies")).rows.length, 1);

  // Signed out (no id): nothing.
  assert.equal((await as(db, null, "select 1 from people")).rows.length, 0);
});

test("read rules make one list per read instead of a check per row", async () => {
  const db = await setup();
  const rows = (await db.query(`select tablename, policyname, qual from pg_policies
    where schemaname = 'public' and cmd in ('SELECT', 'ALL')
      and tablename in ('people', 'reviews', 'lists', 'list_movies', 'movie_nights', 'movie_night_invites', 'movie_night_comments', 'rec_replies')`)).rows;
  const perRow = /private\.(can_see_person|is_friend|in_night|on_rec|list_owner)\(/;
  assert.deepEqual(rows.filter((r) => perRow.test(r.qual || "")).map((r) => `${r.tablename}: ${r.policyname}`), []);
  // The helpers can't be called by signed-out visitors.
  for (const fn of ["my_people", "my_nights", "my_recs", "my_lists"]) {
    assert.equal((await db.query(`select has_function_privilege('anon', 'private.${fn}()', 'execute') as ok`)).rows[0].ok, false, fn);
  }
});

test("the spare lists index is gone; the one that covers it stays", async () => {
  const db = await setup();
  const names = (await db.query("select indexname from pg_indexes where tablename = 'lists'")).rows.map((r) => r.indexname);
  assert.ok(!names.includes("lists_owner"));
  assert.ok(names.includes("lists_owner_name"));
});
