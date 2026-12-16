// v2 database rules (supabase/migrations/0001_init.sql), run in a real Postgres (PGlite).
// Three people sign up: Titus, Sam and a stranger. Then each one tries things they
// should and shouldn't be able to do.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { fail } from "../src/store/adapters/db-rows.js";
import { LIMITS, fullSays } from "../src/logic/limits.js";

const TITUS = "00000000-0000-0000-0000-00000000000a";
const SAM = "00000000-0000-0000-0000-00000000000b";
const STRANGER = "00000000-0000-0000-0000-00000000000c";

// Just enough of Supabase's own setup for the migration to run.
const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}');
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null); -- 2FA apps (0015)
  create role authenticated nologin;
  create role anon nologin;
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create publication supabase_realtime;
`;
// Supabase's defaults: full access to every new table for both roles. The migration has
// to take these away itself, so the tests start from the same place a real project does.
const SUPABASE_DEFAULTS = `
  grant usage on schema public, auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;

const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);
const runMigration = async (db, file) => db.exec(await readFile(new URL(file, MIGRATIONS), "utf8"));
// before: stop at this migration file (to test what it does to data that's already there).
async function setup({ before = null } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(SUPABASE_DEFAULTS);
  const dir = MIGRATIONS;
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql") && (!before || f < before)).sort()) {
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  }
  for (const [id, name] of [[TITUS, "Titus"], [SAM, "Sam"], [STRANGER, "Stranger"]]) {
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [id, { full_name: name, avatar_url: "javascript:alert(1)" }]);
  }
  await db.query(`update people set doc = $2 where id = $1`, [TITUS, { entries: { "heat-1995": { s: "watched", r: 5 } } }]);
  await db.query(`update people set doc = $2 where id = $1`, [SAM, { entries: { "heat-1995": { s: "watched", r: 4 }, "nope-2022": { s: "watched", r: 5 } } }]);
  await db.query(`insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', 'That diner scene', 1), ($1, 'nope-2022', 'SPOILER ending', 2)`, [SAM]);
  return db;
}

// Run SQL as a signed-in person.
async function as(db, userId, sql, params = [], role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
}
const fails = async (p) => { await assert.rejects(p); };

test("sign-up makes a profile and a record; unsafe avatar links are dropped", async () => {
  const db = await setup();
  const { rows } = await db.query("select display_name, avatar_url from profiles where id = $1", [SAM]);
  assert.deepEqual(rows[0], { display_name: "Sam", avatar_url: null });
});

test("strangers see names only; friends see movies after a request is accepted", async () => {
  const db = await setup();
  // 0022: the table shows only your own row, so nobody can list the members...
  assert.deepEqual((await as(db, TITUS, "select id from profiles")).rows, [{ id: TITUS }]);
  // ...and names come one known id at a time, with nothing but the name and picture.
  const cards = (await as(db, TITUS, "select * from profile_cards($1)", [[SAM, STRANGER]])).rows;
  assert.deepEqual(cards.map((c) => Object.keys(c).sort().join()), ["avatar_url,display_name,id", "avatar_url,display_name,id"]);
  assert.equal(cards.find((c) => c.id === SAM).display_name, "Sam");
  assert.equal((await as(db, TITUS, "select * from profile_cards($1)", [[]])).rows.length, 0);
  assert.equal((await as(db, TITUS, "select * from profile_cards($1)", [Array.from({ length: 201 }, () => SAM)])).rows.length, 0, "no giant asks");
  await fails(as(db, null, "select * from profile_cards($1)", [[SAM]], "anon"));
  assert.equal((await as(db, TITUS, "select id from people")).rows.length, 1); // only himself

  await as(db, TITUS, "insert into friendships (requester, addressee) values ($1, $2)", [TITUS, SAM]);
  await fails(as(db, TITUS, "insert into friendships (requester, addressee, status) values ($1, $2, 'accepted')", [TITUS, STRANGER]));
  // Titus can't accept his own request; only Sam can.
  await as(db, TITUS, "update friendships set status = 'accepted' where requester = $1", [TITUS]);
  assert.equal((await db.query("select status from friendships")).rows[0].status, "pending");
  await as(db, SAM, "update friendships set status = 'accepted' where requester = $1 and addressee = $2", [TITUS, SAM]);

  const seen = (await as(db, TITUS, "select id from people order by id")).rows.map((r) => r.id);
  assert.deepEqual(seen, [TITUS, SAM]);
  assert.equal((await as(db, STRANGER, "select id from people")).rows.length, 1);
});

test("reviews are a database rule: friends read all of them, strangers none (NOD-479, NOD-484)", async () => {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  const visible = (await as(db, TITUS, "select movie_id from reviews where person_id = $1 order by movie_id", [SAM])).rows.map((r) => r.movie_id);
  assert.deepEqual(visible, ["heat-1995", "nope-2022"]); // Nope too, though Titus hasn't watched it
  assert.equal((await as(db, STRANGER, "select movie_id from reviews where person_id = $1", [SAM])).rows.length, 0);
  // 0026: Sam's profile set to Everyone still gives a stranger nothing, even after the
  // stranger writes "watched" for every movie into their own record (NOD-484).
  await db.query("update profiles set profile_visibility = 'everyone' where id = $1", [SAM]);
  const wrote = await as(db, STRANGER, "update people set doc = $2 where id = $1",
    [STRANGER, { entries: { "heat-1995": { s: "watched", r: 3 }, "nope-2022": { s: "watched", r: 3 }, "up-2009": { s: "watched", r: 3 } } }]);
  assert.equal(wrote.affectedRows, 1, "the stranger really did mark them all watched");
  assert.equal((await as(db, STRANGER, "select movie_id from reviews where person_id <> $1", [STRANGER])).rows.length, 0, "no one else's reviews");
  assert.deepEqual((await as(db, STRANGER, "select id from people")).rows, [{ id: STRANGER }], "no one else's record, and no list of open profiles");
  // Titus is still Sam's friend: still all of them.
  assert.equal((await as(db, TITUS, "select movie_id from reviews where person_id = $1", [SAM])).rows.length, 2);
  // Sam blocks Titus: no reviews at all, not even of a movie Titus watched.
  await db.query("insert into blocks (blocker, blocked) values ($1, $2)", [SAM, TITUS]);
  assert.equal((await as(db, TITUS, "select movie_id from reviews where person_id = $1", [SAM])).rows.length, 0);
});

test("nobody can change someone else's things", async () => {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  const r = await as(db, TITUS, "update people set doc = '{}' where id = $1", [SAM]);
  assert.equal(r.affectedRows, 0);
  await fails(as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, 'up-2009', 'fake', 1)", [SAM]));
  await fails(as(db, TITUS, "insert into details (movie_id, doc) values ('heat-1995', '{}')"));
});

test("recommendations: only to friends, only seen by sender and receiver", async () => {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  await as(db, TITUS, "insert into recs (from_id, to_id, movie_id, note, at) values ($1, $2, 'up-2009', 'cry', 1)", [TITUS, SAM]);
  await fails(as(db, TITUS, "insert into recs (from_id, to_id, movie_id, at) values ($1, $2, 'up-2009', 1)", [TITUS, STRANGER]));
  await fails(as(db, TITUS, "insert into recs (from_id, to_id, movie_id, at) values ($1, $2, 'up-2009', 1)", [SAM, TITUS]));
  assert.equal((await as(db, SAM, "select id from recs")).rows.length, 1);
  assert.equal((await as(db, STRANGER, "select id from recs")).rows.length, 0);
});

test("movie notes: only the two people on a sent movie can read or reply, and only as friends", async () => {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  const rec = (await as(db, TITUS, "insert into recs (from_id, to_id, movie_id, note, at) values ($1, $2, 'up-2009', 'cry', 1) returning id", [TITUS, SAM])).rows[0].id;
  const reply = "insert into rec_replies (rec_id, from_id, text, at) values ($1, $2, $3, 2) returning id";

  // Both people on it can reply; each sees both replies.
  const samsReply = (await as(db, SAM, reply, [rec, SAM, "I did cry"])).rows[0].id;
  await as(db, TITUS, reply, [rec, TITUS, "Told you"]);
  assert.equal((await as(db, SAM, "select id from rec_replies")).rows.length, 2);
  assert.equal((await as(db, TITUS, "select id from rec_replies")).rows.length, 2);

  // A stranger can't read them, can't reply, and can't reply pretending to be Sam.
  assert.equal((await as(db, STRANGER, "select id from rec_replies")).rows.length, 0);
  await fails(as(db, STRANGER, reply, [rec, STRANGER, "hi"]));
  await fails(as(db, STRANGER, reply, [rec, SAM, "hi"]));
  await fails(as(db, TITUS, reply, [rec, SAM, "words in Sam's mouth"]));
  // Signed-out visitors get nothing at all.
  await fails(as(db, null, "select id from rec_replies", [], "anon"));

  // Empty, spaces-only and too-long replies are refused. Nobody can edit a reply.
  await fails(as(db, SAM, reply, [rec, SAM, ""]));
  await fails(as(db, SAM, reply, [rec, SAM, "   "]));
  await fails(as(db, SAM, reply, [rec, SAM, "x".repeat(281)]));
  await fails(as(db, SAM, "update rec_replies set text = 'changed' where id = $1", [samsReply]));

  // You can delete your own reply, not your friend's.
  await as(db, TITUS, "delete from rec_replies where id = $1", [samsReply]);
  assert.equal((await db.query("select id from rec_replies")).rows.length, 2);
  await as(db, SAM, "delete from rec_replies where id = $1", [samsReply]);
  assert.equal((await db.query("select id from rec_replies")).rows.length, 1);

  // Once they stop being friends, no new replies. The old ones can still be read and deleted.
  await db.query("delete from friendships");
  await fails(as(db, SAM, reply, [rec, SAM, "still there?"]));
  assert.equal((await as(db, SAM, "select id from rec_replies")).rows.length, 1);

  // Deleting the sent movie takes its replies with it.
  await as(db, TITUS, "delete from recs where id = $1", [rec]);
  assert.equal((await db.query("select id from rec_replies")).rows.length, 0);
});

test("bad data is refused by the database too", async () => {
  const db = await setup();
  await fails(as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, '__proto__/../x', 'hi', 1)", [TITUS]));
  await fails(as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', '', 1)", [TITUS]));
  await fails(as(db, TITUS, "insert into friendships (requester, addressee) values ($1, $1)", [TITUS]));
});

test("accepting a request can't swap who sent it (no forced friendships)", async () => {
  const db = await setup();
  await as(db, TITUS, "insert into friendships (requester, addressee) values ($1, $2)", [TITUS, SAM]);
  // Sam tries to turn Titus's request into an accepted friendship with the stranger.
  await fails(as(db, SAM, "update friendships set requester = $1, status = 'accepted' where requester = $2", [STRANGER, TITUS]));
  await fails(as(db, SAM, "update friendships set addressee = $1 where requester = $2", [SAM, TITUS]));
  const rows = (await db.query("select requester, status from friendships")).rows;
  assert.deepEqual(rows, [{ requester: TITUS, status: "pending" }]);
});

test("signed-out visitors can't read or write anything", async () => {
  const db = await setup();
  for (const table of ["profiles", "people", "friendships", "reviews", "recs", "movies", "details", "private_prefs", "movie_nights", "movie_night_invites", "movie_night_comments", "lists", "list_movies", "reactions", "public_profiles"]) {
    await fails(as(db, null, `select * from ${table}`, [], "anon"));
  }
  await fails(as(db, null, "insert into movies (id, doc) values ('x-2000', '{}')", [], "anon"));
  // The one exception: the keep-awake row, which holds no one's data.
  assert.deepEqual((await as(db, null, "select id from heartbeat", [], "anon")).rows, [{ id: 1 }]);
  await fails(as(db, null, "update heartbeat set note = 'hacked'", [], "anon"));
  await fails(as(db, null, "insert into heartbeat (id) values (2)", [], "anon"));
});

test("the helper checks can't be called directly to snoop", async () => {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  // Stranger asking "has Sam watched Nope?" or "are Titus and Sam friends?"
  await fails(as(db, STRANGER, "select private.has_watched($1, 'nope-2022')", [SAM], "anon"));
  await fails(as(db, STRANGER, "select private.handle_new_user()"));
  // Nothing helper-like is left in the public schema, which is what the web API exposes.
  // The one function there on purpose: public_profile, the public profile link's only way
  // in (0014). It answers one handle with the safe fields, nothing else. And
  // my_original_number (0017): your own place among the first 100 members, nothing else.
  const ON_PURPOSE = new Set(["public_profile", "my_original_number", "find_people", "profile_cards", "spend_budget", "take_turn",
    "patch_me"]); // 0029: save only what changed in your own record, as you (every rule on people applies)
  const { rows } = await db.query("select proname from pg_proc join pg_namespace n on n.oid = pronamespace where nspname = 'public'");
  assert.deepEqual(rows.filter((r) => !ON_PURPOSE.has(r.proname)), []);
});

test("people can only change the parts of their profile the site edits", async () => {
  const db = await setup();
  await as(db, TITUS, "update profiles set display_name = 'T', profile_visibility = 'everyone' where id = $1", [TITUS]);
  await fails(as(db, TITUS, "update profiles set created_at = now() - interval '9 years' where id = $1", [TITUS]));
  await fails(as(db, TITUS, "update profiles set avatar_url = 'javascript:alert(1)' where id = $1", [TITUS]));
  // 0022: a picture is a drawn one or a Google sign-in photo. Any other website could be
  // used to watch who looks at it (their browser would load it from that website).
  await fails(as(db, TITUS, "update profiles set avatar_url = 'https://evil.example/track.png' where id = $1", [TITUS]));
  await fails(as(db, TITUS, "update profiles set avatar_url = 'https://moviemarkey.com/av/../x' where id = $1", [TITUS]));
  await fails(as(db, TITUS, "update profiles set avatar_url = 'https://lh3.googleusercontent.com.evil.example/a' where id = $1", [TITUS]));
  await as(db, TITUS, "update profiles set avatar_url = 'https://moviemarkey.com/av/popcorn' where id = $1", [TITUS]);
  await as(db, TITUS, "update profiles set avatar_url = 'https://lh3.googleusercontent.com/a/ACg8ocK_x-Y=s96-c' where id = $1", [TITUS]);
  await as(db, TITUS, "update profiles set avatar_url = null where id = $1", [TITUS]);
  await fails(as(db, TITUS, "insert into movies (id, doc, added_by) values ('huge-2000', $1, $2)", [{ junk: "x".repeat(40000) }, TITUS]));
});

test("people can add, change and delete their own reviews", async () => {
  const db = await setup();
  await as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', 'Great', 1)", [TITUS]);
  await as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', 'Even better', 2) on conflict (person_id, movie_id) do update set text = excluded.text, at = excluded.at", [TITUS]);
  assert.equal((await as(db, TITUS, "select text from reviews where person_id = $1", [TITUS])).rows[0].text, "Even better");
  await as(db, TITUS, "delete from reviews where person_id = $1 and movie_id = 'heat-1995'", [TITUS]);
  assert.equal((await as(db, TITUS, "select 1 from reviews where person_id = $1", [TITUS])).rows.length, 0);
  // and still can't delete Sam's
  const r = await as(db, TITUS, "delete from reviews where person_id = $1", [SAM]);
  assert.equal(r.affectedRows, 0);
});

test("triggers: only the server function can read or write them, not visitors or signed-in people", async () => {
  const db = await setup();
  for (const role of ["anon", "authenticated"]) {
    const who = role === "anon" ? null : TITUS;
    await fails(as(db, who, "select * from triggers", [], role));
    await fails(as(db, who, `insert into triggers (movie_id, doc) values ('heat-1995', '{"found":true,"topics":[]}')`, [], role));
  }
  // The server (no role switch) can save one, and odd ids are refused.
  await db.query(`insert into triggers (movie_id, doc) values ('heat-1995', '{"found":true,"topics":[]}')`);
  await assert.rejects(db.query(`insert into triggers (movie_id, doc) values ('../evil', '{}')`));
});

// ---- movie nights (0009_movie_nights.sql) -----------------------------------
const FOURTH = "00000000-0000-0000-0000-00000000000d";
const NIGHT = "11111111-1111-1111-1111-111111111111";
// Titus is friends with Sam and with a fourth person (Ana). The stranger is nobody's friend.
// Titus hosts a night for Heat tomorrow and invites Sam.
async function withNight() {
  const db = await setup();
  await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [FOURTH, { full_name: "Ana" }]);
  await db.query("insert into friendships values ($1, $2, 'accepted'), ($1, $3, 'accepted')", [TITUS, SAM, FOURTH]);
  await as(db, TITUS, "insert into movie_nights (id, host_id, movie_id, starts_at, note) values ($1, $2, 'heat-1995', now() + interval '1 day', 'My place')", [NIGHT, TITUS]);
  await as(db, TITUS, "insert into movie_night_invites (night_id, person_id) values ($1, $2)", [NIGHT, SAM]);
  return db;
}

test("movie nights: only the host and the people invited can see a night", async () => {
  const db = await withNight();
  for (const who of [TITUS, SAM]) {
    assert.equal((await as(db, who, "select id from movie_nights")).rows.length, 1);
    assert.equal((await as(db, who, "select person_id from movie_night_invites")).rows.length, 1);
  }
  // Ana is Titus's friend but wasn't invited; the stranger is nobody. Neither sees a thing.
  for (const who of [FOURTH, STRANGER]) {
    assert.equal((await as(db, who, "select id from movie_nights")).rows.length, 0);
    assert.equal((await as(db, who, "select person_id from movie_night_invites")).rows.length, 0);
    assert.equal((await as(db, who, "select id from movie_night_comments")).rows.length, 0);
  }
});

test("movie nights: only the host invites, and only their own friends", async () => {
  const db = await withNight();
  await fails(as(db, TITUS, "insert into movie_night_invites (night_id, person_id) values ($1, $2)", [NIGHT, STRANGER]));
  // Sam is invited, not hosting: he can't bring anyone, even his host's friend.
  await fails(as(db, SAM, "insert into movie_night_invites (night_id, person_id) values ($1, $2)", [NIGHT, FOURTH]));
  // Nobody invites themselves to a night they can't see.
  await fails(as(db, STRANGER, "insert into movie_night_invites (night_id, person_id) values ($1, $2)", [NIGHT, STRANGER]));
  // An invite can't arrive already answered.
  await fails(as(db, TITUS, "insert into movie_night_invites (night_id, person_id, reply) values ($1, $2, 'going')", [NIGHT, FOURTH]));
  await as(db, TITUS, "insert into movie_night_invites (night_id, person_id) values ($1, $2)", [NIGHT, FOURTH]);
  assert.equal((await as(db, FOURTH, "select id from movie_nights")).rows.length, 1);
});

test("movie nights: you can't host one as someone else, in the past, or with junk in it", async () => {
  const db = await withNight();
  await fails(as(db, TITUS, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now() + interval '1 day')", [SAM]));
  await fails(as(db, TITUS, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now() - interval '3 days')", [TITUS]));
  await fails(as(db, TITUS, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now() + interval '3 years')", [TITUS]));
  await fails(as(db, TITUS, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, '../evil', now() + interval '1 day')", [TITUS]));
  await fails(as(db, TITUS, "insert into movie_nights (host_id, movie_id, starts_at, note) values ($1, 'heat-1995', now() + interval '1 day', $2)", [TITUS, "x".repeat(281)]));
});

test("movie nights: you answer only your own invite, and can't change anything else about it", async () => {
  const db = await withNight();
  await as(db, SAM, "update movie_night_invites set reply = 'going' where night_id = $1 and person_id = $2", [NIGHT, SAM]);
  assert.equal((await db.query("select reply from movie_night_invites")).rows[0].reply, "going");
  // The host can't answer for Sam.
  const r = await as(db, TITUS, "update movie_night_invites set reply = 'no' where night_id = $1 and person_id = $2", [NIGHT, SAM]);
  assert.equal(r.affectedRows, 0);
  await fails(as(db, SAM, "update movie_night_invites set reply = 'maybe' where person_id = $1", [SAM]));
  // Sam can't hand his invite to someone else, or change the night itself.
  await fails(as(db, SAM, "update movie_night_invites set person_id = $1 where person_id = $2", [STRANGER, SAM]));
  await fails(as(db, SAM, "update movie_nights set note = 'hacked' where id = $1", [NIGHT]));
  await fails(as(db, TITUS, "update movie_nights set movie_id = 'up-2009' where id = $1", [NIGHT]));
});

test("movie nights: the chat is for the host and the invited, and you delete only your own lines", async () => {
  const db = await withNight();
  await as(db, TITUS, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'Bring snacks')", [NIGHT, TITUS]);
  await as(db, SAM, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'On it')", [NIGHT, SAM]);
  assert.equal((await as(db, SAM, "select id from movie_night_comments")).rows.length, 2);
  // Not invited: can't read it, can't write in it.
  await fails(as(db, FOURTH, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'hi')", [NIGHT, FOURTH]));
  await fails(as(db, STRANGER, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'hi')", [NIGHT, STRANGER]));
  // Can't speak as someone else, send nothing, or send an essay.
  await fails(as(db, SAM, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'fake')", [NIGHT, TITUS]));
  await fails(as(db, SAM, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, '')", [NIGHT, SAM]));
  await fails(as(db, SAM, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, $3)", [NIGHT, SAM, "x".repeat(281)]));
  await fails(as(db, SAM, "update movie_night_comments set text = 'edited' where person_id = $1", [SAM]));
  // Sam can't delete Titus's line, but can delete his own.
  assert.equal((await as(db, SAM, "delete from movie_night_comments where person_id = $1", [TITUS])).affectedRows, 0);
  assert.equal((await as(db, SAM, "delete from movie_night_comments where person_id = $1", [SAM])).affectedRows, 1);
});

test("movie nights: only the host cancels, and the guest list and chat go with it", async () => {
  const db = await withNight();
  await as(db, SAM, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'On it')", [NIGHT, SAM]);
  assert.equal((await as(db, SAM, "delete from movie_nights where id = $1", [NIGHT])).affectedRows, 0);
  // Sam can leave, though: then he no longer sees the night.
  await as(db, SAM, "delete from movie_night_invites where night_id = $1 and person_id = $2", [NIGHT, SAM]);
  assert.equal((await as(db, SAM, "select id from movie_nights")).rows.length, 0);
  assert.equal((await as(db, TITUS, "delete from movie_nights where id = $1", [NIGHT])).affectedRows, 1);
  assert.equal((await db.query("select 1 from movie_night_invites")).rows.length, 0);
  assert.equal((await db.query("select 1 from movie_night_comments")).rows.length, 0);
});

// ---- custom lists (0011_lists.sql) ------------------------------------------
const LIST = "00000000-0000-0000-0000-0000000001a1";
// Titus and Sam are friends; Titus makes "Best heists" with Heat on it.
async function withList() {
  const db = await setup();
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  await as(db, TITUS, "insert into lists (id, owner_id, name) values ($1, $2, 'Best heists')", [LIST, TITUS]);
  await as(db, TITUS, "insert into list_movies (list_id, movie_id) values ($1, 'heat-1995')", [LIST]);
  return db;
}

test("lists: the owner and their friends see a list and its movies; a stranger sees nothing", async () => {
  const db = await withList();
  for (const who of [TITUS, SAM]) {
    assert.deepEqual((await as(db, who, "select name from lists")).rows, [{ name: "Best heists" }]);
    assert.deepEqual((await as(db, who, "select movie_id from list_movies")).rows, [{ movie_id: "heat-1995" }]);
  }
  assert.equal((await as(db, STRANGER, "select id from lists")).rows.length, 0);
  assert.equal((await as(db, STRANGER, "select 1 from list_movies")).rows.length, 0);
  // Unfriending takes the lists away straight away.
  await db.query("delete from friendships");
  assert.equal((await as(db, SAM, "select id from lists")).rows.length, 0);
  assert.equal((await as(db, SAM, "select 1 from list_movies")).rows.length, 0);
});

test("lists: a friend can look but can't add, take off, rename or delete", async () => {
  const db = await withList();
  await fails(as(db, SAM, "insert into list_movies (list_id, movie_id) values ($1, 'nope-2022')", [LIST]));
  await fails(as(db, STRANGER, "insert into list_movies (list_id, movie_id) values ($1, 'nope-2022')", [LIST]));
  assert.equal((await as(db, SAM, "delete from list_movies where list_id = $1", [LIST])).affectedRows, 0);
  assert.equal((await as(db, SAM, "update lists set name = 'Hacked' where id = $1", [LIST])).affectedRows, 0);
  assert.equal((await as(db, SAM, "delete from lists where id = $1", [LIST])).affectedRows, 0);
  // Nobody makes a list in someone else's name, and the owner can't hand one over.
  await fails(as(db, SAM, "insert into lists (owner_id, name) values ($1, 'Fake')", [TITUS]));
  await fails(as(db, TITUS, "update lists set owner_id = $1 where id = $2", [SAM, LIST]));
  await fails(as(db, TITUS, "update list_movies set movie_id = 'up-2009' where list_id = $1", [LIST]));
  assert.deepEqual((await db.query("select name, owner_id from lists")).rows, [{ name: "Best heists", owner_id: TITUS }]);
});

test("lists: the owner renames, takes movies off and deletes; the movies go with the list", async () => {
  const db = await withList();
  assert.equal((await as(db, TITUS, "update lists set name = 'Heists' where id = $1", [LIST])).affectedRows, 1);
  await as(db, TITUS, "insert into list_movies (list_id, movie_id) values ($1, 'nope-2022')", [LIST]);
  assert.equal((await as(db, TITUS, "delete from list_movies where list_id = $1 and movie_id = 'nope-2022'", [LIST])).affectedRows, 1);
  assert.equal((await as(db, TITUS, "delete from lists where id = $1", [LIST])).affectedRows, 1);
  assert.equal((await db.query("select 1 from list_movies")).rows.length, 0);
});

test("lists: bad names, bad movie ids, doubles and too many are refused", async () => {
  const db = await withList();
  for (const name of ["", "   ", " Padded ", "x".repeat(61)]) {
    await fails(as(db, TITUS, "insert into lists (owner_id, name) values ($1, $2)", [TITUS, name]));
  }
  await fails(as(db, TITUS, "insert into lists (owner_id, name) values ($1, 'best HEISTS')", [TITUS]));
  await as(db, SAM, "insert into lists (owner_id, name) values ($1, 'Best heists')", [SAM]); // a different person may use the same name
  await fails(as(db, TITUS, "insert into list_movies (list_id, movie_id) values ($1, '../evil')", [LIST]));
  await fails(as(db, TITUS, "insert into list_movies (list_id, movie_id) values ($1, 'heat-1995')", [LIST]));
  await db.query("insert into lists (owner_id, name) select $1, 'L' || g from generate_series(2, 100) g", [TITUS]);
  await fails(as(db, TITUS, "insert into lists (owner_id, name) values ($1, 'One too many')", [TITUS]));
  await db.query("insert into list_movies (list_id, movie_id) select $1, 'm-' || g from generate_series(2, 500) g", [LIST]);
  await fails(as(db, TITUS, "insert into list_movies (list_id, movie_id) values ($1, 'up-2009')", [LIST]));
});

test("lists: deleting the person deletes their lists", async () => {
  const db = await withList();
  await db.query("delete from people where id = $1", [TITUS]);
  assert.equal((await db.query("select 1 from lists")).rows.length, 0);
  assert.equal((await db.query("select 1 from list_movies")).rows.length, 0);
});

// ---- the diary (0010_diary.sql): rewatches live in your own record --------------------
const DIARY = { "heat-1995": { r1: 5, again: [{ id: "k3j9x2ab", d: "2026-12-11", r: 4.5 }, { id: "q8w7e6r5", d: "2026-12-12", r: null }] } };

test("diary: you save rewatches in your own record, and friends read them like your other movies", async () => {
  const db = await setup();
  await as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { entries: { "heat-1995": { s: "watched", r: 4.5, at: 1 } }, diary: DIARY }]);
  const { rows } = await db.query("select doc -> 'diary' as diary from people where id = $1", [TITUS]);
  assert.deepEqual(rows[0].diary, DIARY);
  // Sam isn't Titus's friend yet: no diary. The stranger never sees it.
  assert.equal((await as(db, SAM, "select doc from people where id = $1", [TITUS])).rows.length, 0);
  await db.query("insert into friendships (requester, addressee, status) values ($1, $2, 'accepted')", [TITUS, SAM]);
  assert.deepEqual((await as(db, SAM, "select doc -> 'diary' as diary from people where id = $1", [TITUS])).rows[0].diary, DIARY);
  assert.equal((await as(db, STRANGER, "select doc from people where id = $1", [TITUS])).rows.length, 0);
  // Nobody but Titus can change it, friend or not.
  const r = await as(db, SAM, "update people set doc = jsonb_set(doc, '{diary}', '{}') where id = $1", [TITUS]);
  assert.equal(r.affectedRows, 0);
});

test("diary: the database refuses a diary with junk in it", async () => {
  const db = await setup();
  const save = (diary) => as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { entries: {}, diary }]);
  const many = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`m-${i}`, { again: [{ id: "abcd", d: "2026-01-01" }] }]));
  const tooOften = Array.from({ length: 101 }, (_, i) => ({ id: `id${String(i).padStart(3, "0")}`, d: "2026-01-01" }));
  for (const bad of [
    [],                                                        // a list, not movies
    "a diary",
    { "heat-1995": { again: [] } },                            // a movie with no rewatches
    { "heat-1995": { again: "often" } },
    { "heat-1995": { again: [{ id: "<b>", d: "2026-01-01" }] } },
    { "heat-1995": { again: [{ id: "abcd", d: "yesterday" }] } },
    { "heat-1995": { again: [{ id: "abcd", d: "2026-01-01", r: 9 }] } },
    { "heat-1995": { again: [{ id: "abcd", d: "2026-01-01", r: "five" }] } },
    { "heat-1995": { r1: "five", again: [{ id: "abcd", d: "2026-01-01" }] } },
    { "<script>": { again: [{ id: "abcd", d: "2026-01-01" }] } },
    { "heat-1995": { again: tooOften } },
    many,
  ]) await fails(save(bad));
  // A record with no diary at all, and a normal one, are fine.
  await as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { entries: {} }]);
  await save(DIARY);
});

// ---- challenges are gone (0033_drop_challenges_fast_rules.sql, NOD-493) ----------
test("challenges: the tables are gone, and blocking someone still works without them", async () => {
  const db = await setup();
  for (const t of ["challenges", "challenge_members"]) {
    assert.equal((await db.query("select to_regclass($1) as t", [`public.${t}`])).rows[0].t, null, t);
  }
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  await db.query("insert into blocks (blocker, blocked) values ($1, $2)", [SAM, TITUS]); // runs after_block
  assert.equal((await db.query("select 1 from friendships")).rows.length, 0);
});

test("rules on lists and movie nights call auth.uid() once per query, not once per row", async () => {
  const db = await setup();
  // Count the calls: every auth.uid() must sit inside "(select auth.uid())". One bare call anywhere fails.
  const rows = (await db.query("select tablename, policyname, coalesce(qual, '') || ' ' || coalesce(with_check, '') as txt from pg_policies where schemaname = 'public'")).rows;
  const bad = rows.filter((r) => (r.txt.match(/auth\.uid\(\)/gi) || []).length > (r.txt.match(/\( ?select auth\.uid\(\)/gi) || []).length)
    .map((r) => `${r.tablename}: ${r.policyname}`);
  assert.deepEqual(bad, []);
});

// ---- public profile link (0014_public_profile.sql, NOD-443) ----
test("public profile: off until you turn it on, and only you can change yours", async () => {
  const db = await setup();
  const ask = (who, role, h = "titus-k") => as(db, who, "select public.public_profile($1) as p", [h], role);
  // Nothing public yet: the link answers null, signed in or not.
  assert.equal((await ask(null, "anon")).rows[0].p, null);
  assert.equal((await ask(STRANGER)).rows[0].p, null);

  const turnOn = "insert into public_profiles (owner_id, handle, favs, genres, badges, accent, watched) values ($1, $2, $3, $4, $5, 'teal', 12)";
  const favs = JSON.stringify([{ id: "heat-1995", title: "Heat", year: 1995 }]);
  // Nobody can turn it on for someone else.
  await fails(as(db, SAM, turnOn, [TITUS, "titus-k", favs, ["Crime"], ["favs-1"]]));
  await as(db, TITUS, turnOn, [TITUS, "titus-k", favs, ["Crime", "Drama"], ["favs-1"]]);
  // Handles are unique, so Sam can't take Titus's.
  await fails(as(db, SAM, turnOn, [SAM, "titus-k", "[]", [], []]));
  // Sam can't change or delete Titus's.
  assert.equal((await as(db, SAM, "update public_profiles set handle = 'stolen' where owner_id = $1", [TITUS])).affectedRows, 0);
  assert.equal((await as(db, SAM, "delete from public_profiles where owner_id = $1", [TITUS])).affectedRows, 0);
  assert.equal((await db.query("select handle from public_profiles")).rows[0].handle, "titus-k");
  // Nobody can move a row to another person.
  await fails(as(db, TITUS, "update public_profiles set owner_id = $1", [SAM]));
});

test("public profile: strangers get exactly the safe fields, one handle at a time", async () => {
  const db = await setup();
  await db.query("insert into posters (movie_id, path) values ('heat-1995', '/heat.jpg'), ('nope', null)");
  await db.query("update profiles set display_name = 'Titus Kenobi Smith' where id = $1", [TITUS]);
  await as(db, TITUS, "insert into public_profiles (owner_id, handle, favs, genres, badges, accent, watched) values ($1, 'titus-k', $2, '{Crime}', '{favs-1}', 'teal', 12)",
    [TITUS, JSON.stringify([{ id: "heat-1995", title: "Heat", year: 1995 }, { id: "nope", title: "Nope", year: null }])]);

  // A signed-out visitor with the link (any capitals or spaces) gets the page.
  const p = (await as(db, null, "select public.public_profile(' Titus-K ') as p", [], "anon")).rows[0].p;
  assert.deepEqual(p, {
    handle: "titus-k", name: "Titus", accent: "teal", watched: 12, genres: ["Crime"], badges: ["favs-1"],
    favs: [{ id: "heat-1995", title: "Heat", year: 1995, poster: "/heat.jpg" }, { id: "nope", title: "Nope", year: null, poster: null }],
  });
  // First name only: never the full name, photo, email, ratings or reviews.
  assert.doesNotMatch(JSON.stringify(p), /Kenobi|Smith|avatar|email|That diner scene|"r"/);

  // Nobody can list the table: not signed-out visitors, not other people.
  await fails(as(db, null, "select handle from public_profiles", [], "anon"));
  assert.equal((await as(db, STRANGER, "select handle from public_profiles")).rows.length, 0);
  assert.equal((await as(db, TITUS, "select handle from public_profiles")).rows.length, 1);
  // Signed-out visitors can't read anyone's record or reviews either.
  await fails(as(db, null, "select doc from people", [], "anon"));
  await fails(as(db, null, "select text from reviews", [], "anon"));

  // Turning it off deletes the row, and the link stops working.
  await as(db, TITUS, "delete from public_profiles where owner_id = $1", [TITUS]);
  assert.equal((await as(db, null, "select public.public_profile('titus-k') as p", [], "anon")).rows[0].p, null);
});

test("public profile: the database refuses anything but the safe shape", async () => {
  const db = await setup();
  const put = (favs, genres = [], badges = [], handle = "titus-k") =>
    as(db, TITUS, "insert into public_profiles (owner_id, handle, favs, genres, badges) values ($1, $2, $3, $4, $5)", [TITUS, handle, JSON.stringify(favs), genres, badges]);
  const fav = (n) => ({ id: `m-${n}`, title: `Movie ${n}`, year: 2000 });
  // A review (or anything else) slipped into a favourite is refused.
  await fails(put([{ ...fav(1), review: "SPOILER ending" }]));
  await fails(put([{ id: "heat-1995", title: "Heat" }]));
  await fails(put([fav(1), fav(2), fav(3), fav(4), fav(5)]));
  await fails(put([{ ...fav(1), title: "" }]));
  await fails(put([{ ...fav(1), id: "<script>" }]));
  await fails(put([{ ...fav(1), year: "1995" }]));
  await fails(put({ not: "a list" }));
  // Genres must be MovieMarkey's own (up to 3); badges look like badge ids (up to 3).
  await fails(put([], ["Crime", "My phone number is 555"]));
  await fails(put([], ["Crime", "Drama", "War", "Horror"]));
  await fails(put([], [], ["a", "b", "c", "d"]));
  await fails(put([], [], ["Not A Badge!"]));
  // Handles: 3 to 30 lower-case letters, numbers and dashes.
  for (const bad of ["ab", "Titus", "-titus", "titus-", "ti tus", "x".repeat(31)]) await fails(put([], [], [], bad));
  // The good shape goes in.
  await put([fav(1), fav(2), fav(3), fav(4)], ["Crime", "Drama", "Sci-Fi"], ["favs-1", "streak-2", "bio-1"]);
  assert.equal((await db.query("select count(*)::int as n from public_profiles")).rows[0].n, 1);
});

// ---- Certified Original (0017_certified_original.sql) ----
test("certified original: you hear only your own place, and only if you're in the first 100", async () => {
  const db = await setup();
  const ask = (who, role) => as(db, who, "select public.my_original_number() as n", [], role);
  // Make the join order clear: Titus first, then Sam, then the stranger.
  await db.query("update profiles set created_at = now() - interval '3 days' where id = $1", [TITUS]);
  await db.query("update profiles set created_at = now() - interval '2 days' where id = $1", [SAM]);
  await db.query("update profiles set created_at = now() - interval '1 day' where id = $1", [STRANGER]);
  assert.equal((await ask(TITUS)).rows[0].n, 1);
  assert.equal((await ask(SAM)).rows[0].n, 2);
  // One number each, never a list and never a count of accounts.
  assert.equal((await ask(TITUS)).rows.length, 1);
  // Signed out: not allowed at all.
  await fails(ask(null, "anon"));
  // Number 101 gets nothing back (null), so the badge never appears.
  for (let i = 0; i < 100; i++) {
    const id = `00000000-0000-0000-0000-${String(1000 + i).padStart(12, "0")}`;
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, '{}')", [id]);
  }
  await db.query("update profiles set created_at = now() - interval '1 hour' where id <> $1 and id <> $2 and id <> $3", [TITUS, SAM, STRANGER]);
  await db.query("update profiles set created_at = now() where id = $1", [STRANGER]); // now 103rd
  assert.equal((await ask(TITUS)).rows[0].n, 1);
  assert.equal((await ask(STRANGER)).rows[0].n, null);
});

// ---- phone pop-ups (0019_push.sql) ----
test("pop-ups: you add, see and remove only your own devices; nobody reads the sent notes", async () => {
  const db = await setup();
  const add = "insert into push_subs (endpoint, person_id, p256dh, auth) values ($1, $2, 'BOr5-key_abcdefghijklmnopqrstuvwxyz', 'auth_secret_123')";
  await as(db, TITUS, add, ["https://fcm.googleapis.com/fcm/send/titus", TITUS]);
  // Not as someone else, and not with a junk address.
  await fails(as(db, SAM, add, ["https://fcm.googleapis.com/fcm/send/fake", TITUS]));
  await fails(as(db, TITUS, add, ["javascript:alert(1)", TITUS]));
  // Sam can't see or remove Titus's device.
  assert.equal((await as(db, SAM, "select * from push_subs")).rows.length, 0);
  assert.equal((await as(db, SAM, "delete from push_subs")).affectedRows, 0);
  assert.equal((await as(db, TITUS, "select endpoint from push_subs")).rows[0].endpoint, "https://fcm.googleapis.com/fcm/send/titus");
  // Nobody changes a device row, and the website can't touch the "already sent" notes.
  await fails(as(db, TITUS, "update push_subs set person_id = $1", [SAM]));
  await fails(as(db, TITUS, "select * from push_sent"));
  await fails(as(db, TITUS, "insert into push_sent (key) values ('x')"));
  // Nor the server's key pair (0020).
  await db.query(`insert into push_keys (keys) values ('{"privateKey":{"d":"secret"}}')`);
  await fails(as(db, TITUS, "select * from push_keys"));
  await fails(as(db, null, "select * from push_keys", [], "anon"));
  // At most 10 devices each.
  for (let i = 0; i < 9; i += 1) await as(db, TITUS, add, [`https://fcm.googleapis.com/fcm/send/t${i}`, TITUS]);
  await fails(as(db, TITUS, add, ["https://fcm.googleapis.com/fcm/send/one-too-many", TITUS]));
  assert.equal((await as(db, TITUS, "delete from push_subs")).affectedRows, 10);
  // Signed out: nothing.
  await fails(as(db, null, "select * from push_subs", [], "anon"));
});

// ---- limits (0023_limits.sql, NOD-470) ----
test("limits: a record with 5,000 movies saves, and a far bigger one is still refused", async () => {
  const db = await setup();
  const entries = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`some-long-movie-title-number-${i}-1999`, { s: "watched", r: 4.5, at: 1765500000000 + i, l: true }]));
  await as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { entries }]);
  assert.equal((await db.query("select count(*)::int as n from people, jsonb_object_keys(doc -> 'entries') where id = $1", [TITUS])).rows[0].n, 5000);
  await fails(as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { junk: "x".repeat(1100000) }]));
});

test("limits: one person can't add rows without end, and it never stops anyone else", async () => {
  const db = await setup();
  await db.query("insert into movie_nights (host_id, movie_id, starts_at) select $1, 'heat-1995', now() + interval '1 day' from generate_series(1, 200)", [TITUS]);
  const refused = await as(db, TITUS, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now() + interval '1 day')", [TITUS]).catch((e) => e);
  // The refusal the site reads (store/adapters/db-rows.js) names the table, so it says the right cap.
  assert.deepEqual([refused.code, refused.message, refused.hint], ["P0001", "row_limit", "At most 200 in movie_nights"]);
  assert.throws(() => fail(refused), (e) => e.code === "full" && fullSays(e.table) === LIMITS.nightsPlanned.says);
  await as(db, SAM, "insert into movie_nights (host_id, movie_id, starts_at) values ($1, 'heat-1995', now() + interval '1 day')", [SAM]);
});

test("limits: the daily budget counts for the whole site and only the server can spend it", async () => {
  const db = await setup();
  assert.equal((await db.query("select public.spend_budget('triggers', 2) as ok")).rows[0].ok, true);
  assert.equal((await db.query("select public.spend_budget('triggers', 2) as ok")).rows[0].ok, true);
  assert.equal((await db.query("select public.spend_budget('triggers', 2) as ok")).rows[0].ok, false);
  assert.equal((await db.query("select public.spend_budget('add', 2) as ok")).rows[0].ok, true); // each kind has its own count
  await db.query("insert into fn_budget (day, kind, n) values (current_date - 90, 'add', 7)");
  await db.query("select public.spend_budget('add', 2)");
  assert.equal((await db.query("select count(*)::int as n from fn_budget where day < current_date - 60")).rows[0].n, 0); // old days are tidied
  await fails(as(db, TITUS, "select public.spend_budget('triggers', 2)"));
  await fails(as(db, TITUS, "select * from fn_budget"));
  await fails(as(db, null, "select public.spend_budget('triggers', 2)", [], "anon"));
});

test("limits that last: counted in a table, keyed by a hash, only the server can count (0031)", async () => {
  const db = await setup();
  const turn = async (k) => (await db.query("select public.take_turn($1, 2, 300) as ok", [k])).rows[0].ok;
  assert.deepEqual([await turn("movies:titus"), await turn("movies:titus"), await turn("movies:titus")], [true, true, false]);
  assert.equal(await turn("movies:sam"), true, "one person's loop never slows anyone else");
  // The id itself is never saved, only its hash.
  const { rows } = await db.query("select key from fn_rate");
  assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.key)));
  // Salted: a plain sha256 of the key (easy to reverse for an internet address) isn't what's saved.
  const plain = createHash("sha256").update("movies:titus").digest("hex");
  assert.ok(!rows.some((r) => r.key === plain), "keys are salted");
  await fails(as(db, TITUS, "select * from private.rate_salt"));
  // Old rows go on the next count, not "some day".
  await db.query("update fn_rate set started = now() - interval '2 hours'");
  await turn("movies:sam");
  assert.equal((await db.query("select count(*)::int as n from fn_rate where started < now() - interval '1 hour'")).rows[0].n, 0, "old counts are erased");
  // A window that ended starts again at 1.
  await db.query("update fn_rate set started = now() - interval '10 minutes'");
  assert.equal(await turn("movies:titus"), true);
  await fails(as(db, TITUS, "select public.take_turn('movies:sam', 2, 300)"));
  await fails(as(db, TITUS, "select * from fn_rate"));
  await fails(as(db, null, "select public.take_turn('tv-start:1.2.3.4', 2, 300)", [], "anon"));
});

// ---- the last loose ends from the hack test (0024_tighten.sql, NOD-470) ----
test("public profile: made-up words can't ride along as a favourite's title", async () => {
  const db = await setup();
  await db.query("insert into posters (movie_id, path) values ('heat-1995', '/heat.jpg'), ('amelie-2001', null)");
  await db.query("insert into movies (id, doc, added_by) values ('my-home-movie-2020', $1, $2)", [{ id: "my-home-movie-2020", title: "My Home Movie", year: 2020 }, TITUS]);
  await as(db, TITUS, "insert into public_profiles (owner_id, handle, favs) values ($1, 'titus-k', $2)", [TITUS, JSON.stringify([
    { id: "heat-1995", title: "Call 555-0199 for a good time", year: 1995 }, // real movie, made-up title
    { id: "call-me-now", title: "Call me now", year: null },                  // made-up movie
    { id: "amelie-2001", title: "Amélie", year: 2001 },                       // real, with an accent
    { id: "my-home-movie-2020", title: "Anything at all", year: 2020 },       // added movie: its own title is used
  ])]);
  // An id keeps only 80 letters of a title, so words tacked on after them must not pass.
  const long = "a".repeat(80);
  await db.query("insert into posters (movie_id, path) values ($1, null)", [`${long}-1999`]);
  await as(db, TITUS, "update public_profiles set favs = (favs - 0) || $2::jsonb where owner_id = $1", [TITUS, JSON.stringify([{ id: `${long}-1999`, title: `${long} call 555-0199 for a good time tonight`, year: 1999 }])]);
  const p = (await as(db, null, "select public.public_profile('titus-k') as p", [], "anon")).rows[0].p;
  assert.deepEqual(p.favs.map((f) => [f.id, f.title]), [["amelie-2001", "Amélie"], ["my-home-movie-2020", "My Home Movie"]]);
});

test("the database makes a movie's id from its title the same way the site does", async () => {
  const db = await setup();
  const { makeMovieId } = await import("../src/logic/catalog.js");
  const { CATALOG } = await import("../src/data/movies.js");
  const odd = [["Spider-Man: Into the Spider-Verse", 2018], ["Amélie", 2001], ["WALL·E", 2008], ["  ¡Three Amigos!  ", 1986], ["8½", 1963], ["No Year", null], ["x".repeat(120), 1999]];
  const sample = [...odd, ...CATALOG.filter((_, i) => i % 40 === 0).map((m) => [m.title, m.year])];
  const { rows } = await db.query("select t.title, t.year, private.movie_slug(t.title, t.year) as slug from jsonb_to_recordset($1::jsonb) as t(title text, year numeric)",
    [JSON.stringify(sample.map(([title, year]) => ({ title, year })))]);
  assert.ok(rows.length > 200);
  for (const r of rows) assert.equal(r.slug, makeMovieId(r.title, r.year === null ? null : Number(r.year)), r.title);
});

test("a pop-up device must be a real push service address", async () => {
  const db = await setup();
  const add = "insert into push_subs (endpoint, person_id, p256dh, auth) values ($1, $2, 'BKq1x1x1x1x1x1x1x1x1x1x1', 'abcdefgh1234')";
  for (const ok of ["https://web.push.apple.com/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc", "https://wns2-by3p.notify.windows.com/w/?token=abc"]) await as(db, TITUS, add, [ok, TITUS]);
  for (const bad of ["https://attacker.example/hook", "https://fcm.googleapis.com.evil.example/x", "https://evil.example/fcm.googleapis.com/"]) await fails(as(db, TITUS, add, [bad, TITUS]));
});

test("private settings: only you read them; friends get your taste without them (NOD-485, 0027)", async () => {
  const db = await setup();
  await as(db, TITUS, "insert into friendships (requester, addressee) values ($1, $2)", [TITUS, SAM]);
  await as(db, SAM, "update friendships set status = 'accepted' where requester = $1 and addressee = $2", [TITUS, SAM]);
  // An old page that still sends everything in one record: the private parts never land there.
  const all = {
    entries: { "heat-1995": { s: "watched", r: 5 } },
    ignored: [STRANGER], hidden: { "nope-2022": 1 }, starter: { love: ["Drama"], skip: [], era: "any" }, ai: { used: 2 }, picks: null, seen: { r1: "dismissed" }, welcomed: false, toured: false,
    settings: { exclude: { people: ["Someone"], genres: [], movies: [] }, maxRating: "PG-13", hideUnrated: true, excludeInSearch: true, profileVisibility: "friends", findable: false, bellOff: ["recs"] },
  };
  await as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, all]);
  const kept = (await db.query("select doc from people where id = $1", [TITUS])).rows[0].doc;
  for (const k of ["ignored", "hidden", "starter", "ai", "picks", "seen", "welcomed", "toured"]) assert.equal(k in kept, false, k);
  assert.deepEqual(kept.settings, { profileVisibility: "friends", findable: false, bellOff: ["recs"] });
  assert.equal(kept.entries["heat-1995"].r, 5);

  // Titus saves his private half where only he can read it.
  const priv = { ignored: [STRANGER], hidden: { "nope-2022": 1 }, settings: { maxRating: "PG-13", exclude: { people: ["Someone"], genres: [], movies: [] } } };
  await as(db, TITUS, "insert into private_prefs (owner_id, doc) values ($1, $2)", [TITUS, priv]);
  assert.deepEqual((await as(db, TITUS, "select doc from private_prefs")).rows.map((r) => r.doc), [priv]);
  // His friend gets his taste, and 0 rows of private settings; so does a stranger.
  const samSees = (await as(db, SAM, "select doc from people where id = $1", [TITUS])).rows[0].doc;
  assert.equal(samSees.entries["heat-1995"].r, 5);
  assert.equal("ignored" in samSees || "hidden" in samSees || "maxRating" in samSees.settings, false);
  assert.equal((await as(db, SAM, "select * from private_prefs")).rows.length, 0);
  assert.equal((await as(db, STRANGER, "select * from private_prefs")).rows.length, 0);
  await fails(as(db, null, "select * from private_prefs", [], "anon"));
  // Nobody writes, changes or deletes someone else's.
  await fails(as(db, SAM, "insert into private_prefs (owner_id, doc) values ($1, '{}')", [TITUS]));
  await as(db, SAM, "update private_prefs set doc = '{}' where owner_id = $1", [TITUS]);
  await as(db, SAM, "delete from private_prefs where owner_id = $1", [TITUS]);
  assert.deepEqual((await db.query("select doc from private_prefs where owner_id = $1", [TITUS])).rows[0].doc, priv);
  await fails(as(db, TITUS, "update private_prefs set owner_id = $2 where owner_id = $1", [TITUS, SAM]));
  await fails(as(db, TITUS, "update private_prefs set doc = '[1]' where owner_id = $1", [TITUS])); // must be an object
  // You delete your own, and deleting the person takes it too.
  await as(db, TITUS, "delete from private_prefs where owner_id = $1", [TITUS]);
  assert.equal((await db.query("select count(*)::int as n from private_prefs")).rows[0].n, 0);
  await as(db, SAM, "insert into private_prefs (owner_id, doc) values ($1, '{\"hidden\": {}}')", [SAM]);
  await db.query("delete from auth.users where id = $1", [SAM]);
  assert.equal((await db.query("select count(*)::int as n from private_prefs")).rows[0].n, 0);
});

test("private settings: the move takes what's in people records now and leaves the rest (0027)", async () => {
  const db = await setup();
  const { rows } = await db.query(`select private.pick_private($1) as p, private.strip_private($1) as s`, [{
    entries: { "heat-1995": { s: "watched", r: 5 } }, hidden: { x: 1 }, settings: { maxRating: "R", bellOff: [] }, profile: { line: "hi" },
  }]);
  assert.deepEqual(rows[0].p, { hidden: { x: 1 }, settings: { maxRating: "R" } });
  assert.deepEqual(rows[0].s, { entries: { "heat-1995": { s: "watched", r: 5 } }, settings: { bellOff: [] }, profile: { line: "hi" } });
  assert.deepEqual((await db.query(`select private.pick_private('{"entries": {}}') as p`)).rows[0].p, {});
  // An odd record (not an object) can't stop the move.
  for (const odd of ["[1, 2]", "3", "null"]) {
    const r = (await db.query(`select private.pick_private($1::jsonb) as p, private.strip_private($1::jsonb) as s`, [odd])).rows[0];
    assert.deepEqual(r.p, {}, odd);
    assert.deepEqual(r.s, JSON.parse(odd), odd);
  }
});

test("private settings: the website's save (insert, or update on a second save) works for the owner (0027)", async () => {
  const db = await setup();
  const save = "insert into private_prefs (owner_id, doc, updated_at) values ($1, $2, now()) on conflict (owner_id) do update set owner_id = excluded.owner_id, doc = excluded.doc, updated_at = excluded.updated_at";
  await as(db, TITUS, save, [TITUS, { hidden: { a: 1 } }]);
  await as(db, TITUS, save, [TITUS, { hidden: { b: 2 } }]);
  assert.deepEqual((await as(db, TITUS, "select doc from private_prefs")).rows[0].doc, { hidden: { b: 2 } });
  await fails(as(db, SAM, save, [TITUS, {}]));
});

// ---- 0039: privacy leftovers (NOD-533) --------------------------------------------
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
  const { splitPrivate, joinPrivate } = await import("../src/logic/private-prefs.js");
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
});

test("privacy leftovers: an old page saving its private half can't undo a finished tutorial (0039)", async () => {
  const db = await setup();
  const save = "insert into private_prefs (owner_id, doc, updated_at) values ($1, $2, now()) on conflict (owner_id) do update set owner_id = excluded.owner_id, doc = excluded.doc, updated_at = excluded.updated_at";
  await as(db, TITUS, save, [TITUS, { hidden: { a: 1 }, toured: true, welcomed: true }]);
  // The old page's private half has no notes in it (and a no can't undo a yes either).
  await as(db, TITUS, save, [TITUS, { hidden: { b: 2 }, welcomed: false }]);
  assert.deepEqual(await prefsOf(db, TITUS), { hidden: { b: 2 }, toured: true, welcomed: true });
  // Copying the notes in a record never writes into someone else's private settings.
  assert.equal((await as(db, TITUS, "update people set doc = $2 where id = $1", [SAM, { welcomed: true }])).affectedRows, 0);
  assert.equal(await prefsOf(db, SAM), undefined);
  await fails(as(db, TITUS, "select private.done_notes('{}')"));
});

// ---- 0029: save one movie at a time (NOD-488) ----------------------------------
const patch = (db, who, p, role) => as(db, who, "select public.patch_me($1)", [p], role);
const docOf = async (db, id) => (await db.query("select doc from people where id = $1", [id])).rows[0].doc;

test("patch_me: changes one movie and leaves the rest of the record alone", async () => {
  const db = await setup();
  await db.query("update people set doc = $2 where id = $1", [TITUS, { joinedAt: 1, entries: { "heat-1995": { s: "watched", r: 5, at: 1 }, "up-2009": { s: "want", r: null, at: 2 } }, profile: { tagline: "hi" } }]);
  await patch(db, TITUS, { entries: { "nope-2022": { s: "watched", r: 4.5, at: 3, l: true }, "up-2009": null }, set: { badgesSince: 7 } });
  const d = await docOf(db, TITUS);
  assert.deepEqual(Object.keys(d.entries).sort(), ["heat-1995", "nope-2022"]);
  assert.equal(d.entries["heat-1995"].r, 5);
  assert.equal(d.entries["nope-2022"].r, 4.5);
  assert.equal(d.badgesSince, 7);
  assert.equal(d.profile.tagline, "hi");
  // A record with no entries yet gets them.
  await db.query("update people set doc = '{}' where id = $1", [SAM]);
  await patch(db, SAM, { entries: { "heat-1995": { s: "want", r: null, at: 1 } } });
  assert.equal((await docOf(db, SAM)).entries["heat-1995"].s, "want");
});

test("patch_me: two devices saving one after the other keep both marks", async () => {
  // The cold review's repro: mark A on one device, B on another that had the old copy.
  const db = await setup();
  await patch(db, TITUS, { entries: { "a-2001": { s: "watched", r: 4, at: 1 } } });
  await patch(db, TITUS, { entries: { "b-2002": { s: "want", r: null, at: 2 } } });
  const d = await docOf(db, TITUS);
  assert.ok(d.entries["a-2001"] && d.entries["b-2002"] && d.entries["heat-1995"]);
});

test("patch_me: only your own record, signed in, with 2FA when you have it", async () => {
  const db = await setup();
  await fails(patch(db, null, { entries: { "x-2000": { s: "want", r: null, at: 1 } } }, "anon"));
  await fails(patch(db, null, { entries: { "x-2000": { s: "want", r: null, at: 1 } } }));
  // Sam's patch only ever reaches Sam's row: there's no way to name someone else.
  await patch(db, SAM, { entries: { "x-2000": { s: "want", r: null, at: 1 } } });
  assert.equal((await docOf(db, TITUS)).entries["x-2000"], undefined);
  // An authenticator app turned on, signed in without the code: refused.
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [TITUS]);
  await fails(patch(db, TITUS, { entries: { "y-2000": { s: "want", r: null, at: 1 } } }));
  assert.equal((await docOf(db, TITUS)).entries["y-2000"], undefined);
});

test("patch_me: odd entries and shapes are refused, and nothing is saved", async () => {
  const db = await setup();
  const bad = [
    { entries: { "x-2000": { s: "loved", r: null, at: 1 } } },
    { entries: { "x-2000": {} } }, // no status at all (0030)
    { entries: { "x-2000": { r: 4, at: 1 } } },
    { entries: { "x-2000": { s: "watched", r: 7, at: 1 } } },
    { entries: { "x-2000": { s: "watched", r: 3.3, at: 1 } } },
    { entries: { "x-2000": { s: "watched", r: "5", at: 1 } } },
    { entries: { "x-2000": { s: "want", r: null, at: -1 } } },
    { entries: { "x-2000": { s: "want", r: null, at: 1, l: "yes" } } },
    JSON.parse('{ "entries": { "__proto__": { "s": "want", "r": null, "at": 1 } } }'), // (a JS literal would set the prototype instead)
    { entries: { "<script>": { s: "want", r: null, at: 1 } } },
    { entries: { "x-2000": "watched" } },
    { entries: [] },
    { set: "toured" },
    { diary: { "heat-1995": { again: "lots" } } }, // the diary's own shape check (0010)
    { set: { huge: "x".repeat(1100000) } }, // over the 1 MB record limit (0023)
  ];
  for (const p of bad) await assert.rejects(patch(db, TITUS, p), undefined, JSON.stringify(p).slice(0, 80));
  const d = await docOf(db, TITUS);
  assert.deepEqual(Object.keys(d.entries), ["heat-1995"]);
  // set can't sneak whole entries past the per-movie checks.
  await patch(db, TITUS, { set: { entries: { "x-2000": { s: "loved" } }, toured: true } });
  assert.deepEqual(Object.keys((await docOf(db, TITUS)).entries), ["heat-1995"]);
});

test("patch_me: diary rewatches go movie by movie too", async () => {
  const db = await setup();
  const again = { r1: 4, again: [{ id: "abcd", d: "2026-12-01", r: 5 }] };
  await patch(db, TITUS, { diary: { "heat-1995": again } });
  assert.deepEqual((await docOf(db, TITUS)).diary, { "heat-1995": again });
  await patch(db, TITUS, { diary: { "heat-1995": null } });
  assert.deepEqual((await docOf(db, TITUS)).diary, {});
});

// ---- 0034 / 0035: the movie list is locked, every save is checked (NOD-501) ----------
test("0035: nobody signed in can add to the shared movie list; the server function still can", async () => {
  const db = await setup();
  await fails(as(db, TITUS, "insert into movies (id, doc, added_by) values ('fake-2000', '{}', $1)", [TITUS]));
  await fails(as(db, SAM, "insert into movies (id, doc) values ('fake-2001', '{}')"));
  await fails(as(db, TITUS, "insert into movies (id, doc, added_by) values ('heat-1995', '{}', $1) on conflict (id) do nothing", [TITUS]));
  await db.query("insert into movies (id, doc) values ('from-the-server-2000', $1)", [{ title: "From the server" }]); // the movies function
  const { rows } = await as(db, SAM, "select id from movies");
  assert.deepEqual(rows.map((r) => r.id), ["from-the-server-2000"]);
});

test("0034: a direct save of your record is checked like patch_me", async () => {
  const db = await setup();
  const direct = (doc) => as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, doc]);
  await fails(direct({ entries: { "heat-1995": { s: "watched", r: 5 }, "x-2000": { s: "loved", r: null, at: 1 } } }));
  await fails(direct({ entries: { "x-2000": {} } }));
  await fails(direct({ entries: { "<script>": { s: "want", r: null, at: 1 } } }));
  await fails(direct({ entries: "lots" }));
  assert.deepEqual(Object.keys((await docOf(db, TITUS)).entries), ["heat-1995"]);
  await direct({ entries: { "heat-1995": { s: "watched", r: 5 }, "x-2000": { s: "want", r: null, at: 1 } } });
  assert.deepEqual(Object.keys((await docOf(db, TITUS)).entries).sort(), ["heat-1995", "x-2000"]);
  await direct({}); // "delete all my data" still works
  // An odd entry saved before this check doesn't block later saves that leave it alone.
  await db.exec("alter table people disable trigger entries_check");
  await db.query("update people set doc = $2 where id = $1", [SAM, { entries: { "old-2000": { s: "loved" } } }]);
  await db.exec("alter table people enable trigger entries_check");
  await as(db, SAM, "select public.patch_me($1)", [{ entries: { "y-2000": { s: "want", r: null, at: 2 } } }]);
});
