// Two-step sign-in in the database (supabase/migrations/0015_two_step.sql), run in a real
// Postgres (PGlite): with 2FA on, a password-only sign-in (aal1) gets nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const TITUS = "00000000-0000-0000-0000-00000000000a"; // 2FA on
const SAM = "00000000-0000-0000-0000-00000000000b";   // 2FA off

const STUB = `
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

let db;
test.before(async () => {
  db = new PGlite();
  await db.exec(STUB);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  }
  for (const id of [TITUS, SAM]) await db.query("insert into auth.users (id, raw_user_meta_data) values ($1, $2)", [id, { name: "x" }]);
  await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified'), ($2, 'unverified')", [TITUS, SAM]);
});

// Run SQL as a signed-in person at a sign-in level ("aal1" = password only, "aal2" = code typed).
async function as(userId, aal, sql) {
  const claims = JSON.stringify({ sub: userId, aal });
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false), set_config('request.jwt.claims', '${claims}', false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role;"); }
}

test("2FA on: a password-only sign-in sees nothing and can't write", async () => {
  assert.equal((await as(TITUS, "aal1", "select id from people")).rows.length, 0);
  assert.equal((await as(TITUS, "aal1", "select id from profiles")).rows.length, 0);
  assert.equal((await as(TITUS, "aal1", `select id from profile_cards(array['${TITUS}']::uuid[])`)).rows.length, 0);
  // The last two lookups wait for the code too (0024, NOD-470).
  assert.equal((await as(TITUS, "aal1", "select public.my_original_number() as n")).rows[0].n, null);
  assert.equal((await as(TITUS, "aal2", "select public.my_original_number() as n")).rows[0].n, 1);
  assert.equal((await as(TITUS, "aal1", "select id from find_people('sam')")).rows.length, 0);
  await assert.rejects(as(TITUS, "aal1", `insert into reviews (person_id, movie_id, text, at) values ('${TITUS}', 'heat-1995', 'hi', 1)`));
});

test("2FA on: after the code (aal2) everything works as before", async () => {
  assert.deepEqual((await as(TITUS, "aal2", "select id from people where id = auth.uid()")).rows, [{ id: TITUS }]);
  await as(TITUS, "aal2", `insert into reviews (person_id, movie_id, text, at) values ('${TITUS}', 'heat-1995', 'hi', 1)`);
});

test("2FA off (a half-finished setup doesn't count): nothing changes", async () => {
  assert.deepEqual((await as(SAM, "aal1", "select id from people where id = auth.uid()")).rows, [{ id: SAM }]);
});

test("every table with rules has the two_step rule, including ones added later", async () => {
  const { rows } = await db.query(`
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and not exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'two_step' and not p.polpermissive)`);
  assert.deepEqual(rows.map((r) => r.relname), [], "add a two_step policy to these tables (see 0015_two_step.sql)");
});

test("strangers can't call the check to learn who has 2FA", async () => {
  await db.exec("set role anon;");
  try { await assert.rejects(db.query("select private.two_step_ok()")); } finally { await db.exec("reset role;"); }
});
