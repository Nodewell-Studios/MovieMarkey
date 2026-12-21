// The block list in the database (NOD-497): supabase/migrations/0032_block_words.sql, run
// in a real Postgres (PGlite) like the other -sql tests. The page check (src/logic/words.js)
// and the database check must give the same answer on the same words.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { hasBlockedWord, wordProblem } from "../../src/logic/words.js";
import { BLOCKED } from "../../src/data/blocked-words.js";
import { ALLOWED_PHRASES } from "../../src/data/allowed-phrases.js";
import { MULAN } from "../words-samples.js";

const TITUS = "00000000-0000-0000-0000-00000000000a";
const SAM = "00000000-0000-0000-0000-00000000000b";
const ROTTEN = "00000000-0000-0000-0000-00000000000c";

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

let shared;
async function setup() {
  if (shared) return shared;
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  }
  for (const [id, name] of [[TITUS, "Titus MacPhee"], [SAM, "Sam Rivers"], [ROTTEN, "Shit Head"]]) {
    await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [id, { full_name: name }]);
  }
  await db.query("insert into friendships values ($1, $2, 'accepted')", [TITUS, SAM]);
  shared = db;
  return db;
}

async function as(db, userId, sql, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
}
const refused = async (p) => { await assert.rejects(p, (e) => e.code === "MM001"); };
const bad = async (db, t, strict) => (await db.query("select private.words_bad($1, $2) as b", [t, strict])).rows[0].b;

test("the database and the page agree, word for word", async () => {
  const db = await setup();
  const samples = [
    MULAN, "True enthusiasts mark shit down.", "Scunthorpe", "class act", "assassin", "spicing", "spic",
    "fuuuuck", "f u c k", "F.U.C.K", "sh1t", "$hit", "a55", "asssss", "shiitake", "n1gg3r", "sandniggers",
    "wh0re", "PORNHUB", "Fuck Face", "xXFuckerXx", "mr-shithead", "Dick Tracy", "Hitchcock", "Raccoon City",
    "Pénis", "I give it a 5/5", "", "   ", "😭😭", "Cassie's bitchin list",
    "Carrie Coon was robbed", "Coon Carrie", "coon carrie coon", "Kick-Ass 2 kick ass", "Porno", "MILF", "xXx",
    "make a porno", "Zero fucks", "W.S. Van Dyke and Dick Van Dyke", "Shane van Dyke", "van", "dyke van",
  ];
  for (const p of ALLOWED_PHRASES) {
    const words = p.split(/\s+/);
    samples.push(p, `I love ${p}!`, words.slice(1).join(" "), words.slice(0, -1).join(" "), `${p} shit`);
  }
  for (const level of ["always", "names"]) for (const how of ["exact", "word", "inside"]) {
    for (const w of BLOCKED[level][how]) samples.push(w, `${w}s`, `${w}ing`, `x${w}x`, `${w[0]} ${w.slice(1).split("").join(" ")}`);
  }
  for (const t of samples) for (const strict of [false, true]) {
    assert.equal(await bad(db, t, strict), hasBlockedWord(t, strict), `${JSON.stringify(t)} strict=${strict}`);
  }
});

test("a review can swear (Titus's Mulan review saves), but not use slurs or sexual words", async () => {
  const db = await setup();
  await as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, 'mulan-1998', $2, 1)", [TITUS, MULAN]);
  await refused(as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', 'total p0rn', 1)", [TITUS]));
  await refused(as(db, TITUS, "update reviews set text = 'what a slut' where person_id = $1", [TITUS]));
});

test("names and titles are strict", async () => {
  const db = await setup();
  await refused(as(db, TITUS, "update profiles set display_name = 'Fuck Face' where id = $1", [TITUS]));
  await as(db, TITUS, "update profiles set display_name = 'Titus M' where id = $1", [TITUS]);
  await refused(as(db, TITUS, "insert into lists (owner_id, name) values ($1, 'Shit movies')", [TITUS]));
  await as(db, TITUS, "insert into lists (owner_id, name) values ($1, 'Heist movies')", [TITUS]);
  await refused(as(db, TITUS, "insert into public_profiles (owner_id, handle) values ($1, 'fuck-you')", [TITUS]));
});

test("real titles and names from the catalog save, written out in full (NOD-561)", async () => {
  const db = await setup();
  // [text, refused as a name, refused in a review]: the page and the database both say so
  const cases = [
    ["Carrie Coon was robbed", false, false], ["Keiko Coon", true, true], ["Kick-Ass and My Old Ass", false, false],
    ["kick my ass", true, false], ["A.C.A.B. - All Cops Are Bastards", false, false], ["all cops are bastards", true, false],
    ["W.S. Van Dyke", false, false], ["dyke", true, true], ["Zack and Miri Make a Porno", false, false], ["Porno", true, true],
  ];
  for (const [t, asName, inReview] of cases) {
    assert.deepEqual([await bad(db, t, true), hasBlockedWord(t, true)], [asName, asName], `${t} as a name`);
    assert.deepEqual([await bad(db, t, false), hasBlockedWord(t)], [inReview, inReview], `${t} in a review`);
  }
  assert.equal(wordProblem("this shit slaps"), "", "a review can swear");
  assert.equal(wordProblem("Shit movies", true), "MovieMarkey doesn't allow “shit”. Try saying it another way.");
  await as(db, TITUS, "insert into reviews (person_id, movie_id, text, at) values ($1, 'heat-1995', 'Carrie Coon was robbed', 1)", [TITUS]);
  await as(db, TITUS, "insert into lists (owner_id, name) values ($1, 'Kick-Ass and My Old Ass')", [TITUS]);
  await as(db, TITUS, "update profiles set display_name = 'Keiko Takeshita' where id = $1", [TITUS]);
  await refused(as(db, TITUS, "update profiles set display_name = 'Keiko Coon' where id = $1", [TITUS]));
  await assert.rejects(as(db, TITUS, "select * from private.allowed_phrases"));
});

test("a vulgar Google name doesn't stop sign-up: the name just starts empty", async () => {
  const db = await setup();
  const { rows } = await db.query("select display_name from profiles where id = $1", [ROTTEN]);
  assert.equal(rows[0].display_name, "");
});

test("notes, replies and movie night chat block slurs, not swearing", async () => {
  const db = await setup();
  await as(db, TITUS, "insert into recs (from_id, to_id, movie_id, note, at) values ($1, $2, 'heat-1995', 'this shit slaps', 1)", [TITUS, SAM]);
  await refused(as(db, TITUS, "insert into recs (from_id, to_id, movie_id, note, at) values ($1, $2, 'heat-1995', 'for you, whore', 1)", [TITUS, SAM]));
  const night = (await as(db, TITUS,
    "insert into movie_nights (id, host_id, movie_id, starts_at, note) values (gen_random_uuid(), $1, 'heat-1995', now() + interval '1 day', 'bring snacks') returning id", [TITUS])).rows[0].id;
  await refused(as(db, TITUS, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'dildo')", [night, TITUS]));
  await as(db, TITUS, "insert into movie_night_comments (night_id, person_id, text) values ($1, $2, 'hell yeah')", [night, TITUS]);
});

test("Taste tagline is strict, bio is like a review, and other saves aren't blocked by them", async () => {
  const db = await setup();
  await refused(as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { profile: { tagline: "shit taste", bio: "" } }]));
  await refused(as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { profile: { tagline: "", bio: "I love porn" } }]));
  await as(db, TITUS, "update people set doc = $2 where id = $1", [TITUS, { profile: { tagline: "Movie nerd", bio: "Damn good taste, no shit." } }]);
  // An old bio from before the list doesn't block saving marks: only changed words are checked.
  await db.exec("alter table people disable trigger words;");
  await db.query("update people set doc = $2 where id = $1", [SAM, { profile: { bio: "porn" } }]);
  await db.exec("alter table people enable trigger words;");
  await as(db, SAM, "update people set doc = $2 where id = $1", [SAM, { profile: { bio: "porn" }, entries: { "heat-1995": { s: "watched" } } }]);
});

test("movies people add are checked; the list itself can't be read through the web API", async () => {
  const db = await setup();
  // Since 0035 nobody signed in can add movies at all; the check still stands behind that.
  await assert.rejects(as(db, TITUS, "insert into movies (id, doc, added_by) values ('x-1', $2, $1)", [TITUS, { title: "Fine Movie" }]));
  await refused(db.query("insert into movies (id, doc, added_by) values ('x-1', $2, $1)", [TITUS, { title: "Retard Movie" }]));
  await assert.rejects(as(db, TITUS, "select * from private.blocked_words"));
});
