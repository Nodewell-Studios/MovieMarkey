// Live updates leaking deletions (NOD-486, migration 0028). Supabase sends a deleted row's
// key to every listener without checking the database rules, so tables whose key says
// who did what (who unfriended whom, whose review went) are out of live updates. The page
// re-reads them when the tab comes back into view and every 60 seconds instead.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createSupabaseAdapter } from "../../src/store/adapters/supabase.js";
import { QUIET_TABLES, QUIET_EVERY_MS, QUIET_GAP_MS } from "../../src/store/adapters/quiet-reads.js";
import { fakeClock } from "../wait.js";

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

async function published() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, dir), "utf8"));
  }
  const { rows } = await db.query("select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1");
  return { db, tables: rows.map((r) => r.tablename) };
}

const STILL_LIVE = ["lists", "movie_night_comments", "movie_nights", "movies", "people", "rec_replies", "recs"];

test("tables whose key says who did what are not in live updates", async () => {
  const { db, tables } = await published();
  await db.close();
  for (const t of QUIET_TABLES) assert.ok(!tables.includes(t), `${t} must not be in supabase_realtime`);
  // Every table still live has a random id or public key, so a deletion gives nothing away.
  assert.deepEqual(tables, STILL_LIVE);
});

test("the migration is safe to run twice", async () => {
  const { db } = await published();
  await db.exec(await readFile(new URL("../../supabase/migrations/0028_quiet_deletes.sql", import.meta.url), "utf8"));
  const { rows } = await db.query("select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1");
  await db.close();
  assert.deepEqual(rows.map((r) => r.tablename), STILL_LIVE, "a second run changes nothing");
});

test("the page re-reads quiet tables on focus and every 60 s, with no live listener", async (t) => {
  const clock = fakeClock(t);
  assert.equal(QUIET_EVERY_MS, 60_000);
  const handlers = {};
  globalThis.document = { visibilityState: "visible", addEventListener: (e, f) => { handlers[e] = f; } };
  globalThis.addEventListener = (e, f) => { handlers[e] = f; };
  try {
    const channels = [];
    let reads = 0;
    const api = { select: () => api, eq: () => api, in: () => api, order: () => api, range: () => api, then: (ok) => { reads++; return Promise.resolve({ data: [], error: null }).then(ok); } };
    const sb = {
      from: () => api,
      channel: (name) => { channels.push(name); return { on() { return this; }, subscribe() { return this; } }; },
    };
    createSupabaseAdapter(sb).watchReviews("00000000-0000-0000-0000-00000000000b", () => {});
    await clock.advance(200); // reviews are gathered for 150 ms (batch-reads.js)
    assert.equal(reads, 1, "read once now");
    assert.deepEqual(channels, [], "no live listener on reviews");

    handlers.focus();
    await clock.advance(200);
    assert.equal(reads, 2, "read again when the tab gets focus");

    // NOD-501 (cold review M4): flicking back and forth within 15 s doesn't read again.
    assert.equal(QUIET_GAP_MS, 15_000);
    handlers.visibilitychange();
    handlers.focus();
    await clock.advance(200);
    assert.equal(reads, 2, "no second read within 15 s");

    globalThis.document.visibilityState = "hidden";
    handlers.visibilitychange();
    await clock.advance(200);
    assert.equal(reads, 2, "a hidden tab doesn't read");
  } finally {
    delete globalThis.document;
    delete globalThis.addEventListener;
  }
});
