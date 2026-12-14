// Contact us + FAQ (NOD-468): the rules (logic/feedback.js), the form (ui/contact.js), the
// database (supabase/migrations/0021_contact.sql, in a real Postgres), and the FAQ page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { JSDOM } from "jsdom";
import { validContact, CONTACT_KINDS, MAX_TEXT } from "../src/logic/feedback.js";
import { contactView } from "../src/ui/contact.js";
import { createSupabaseAdapter } from "../src/store/adapters/supabase.js";

test("a message needs a known type and some words; it's trimmed and cut at 1,000 characters", () => {
  assert.deepEqual(Object.keys(CONTACT_KINDS), ["bug", "suggestion", "question", "other"]);
  assert.deepEqual(validContact({ kind: "bug", text: "  The star button froze  " }), { kind: "bug", text: "The star button froze" });
  assert.equal(validContact({ kind: "hack", text: "hello there" }), null);
  assert.equal(validContact({ kind: "bug", text: "hi" }), null);
  assert.equal(validContact({ kind: "bug", text: "     " }), null);
  assert.equal(validContact({ text: "no type here" }), null);
  assert.equal([...validContact({ kind: "other", text: "x".repeat(2000) }).text].length, MAX_TEXT);
});

test("the form shows four types, keeps Send off until ready, and escapes what you typed", () => {
  const empty = contactView({ kind: "", text: "", step: "form", error: "" });
  for (const name of ["Bug", "Suggestion", "Question", "Other"]) assert.ok(empty.includes(`>${name}</button>`), name);
  assert.match(empty, /data-contact="send" disabled/);
  const ready = contactView({ kind: "bug", text: "</textarea><script>x</script> broke", step: "form", error: "" });
  assert.ok(!ready.includes("<script>"));
  assert.match(ready, /aria-checked="true"/);
  assert.ok(!/data-contact="send" disabled/.test(ready));
  assert.match(contactView({ kind: "bug", text: "ok ok ok", step: "form", error: "Couldn't send it." }), /role="alert"/);
  assert.ok(contactView({ step: "done" }).includes("Got it, thank you!"));
});

function fakeDb(insertError = null) {
  const calls = [];
  return { calls, from: (table) => {
    const q = { table, op: "select" };
    const api = { insert: (row) => { q.op = "insert"; q.row = row; return api; }, then: (ok, bad) => { calls.push(q); return Promise.resolve({ data: [], error: q.op === "insert" ? insertError : null }).then(ok, bad); } };
    return api;
  } };
}
test("the adapter sends the kind with no stars, and 5-a-day comes back as limit", async () => {
  const db = fakeDb();
  await createSupabaseAdapter(db).sendContact("me", { kind: "bug", text: "It froze" });
  assert.deepEqual(db.calls[0].row, { person_id: "me", kind: "bug", text: "It froze", app_version: "web" });
  await assert.rejects(createSupabaseAdapter(fakeDb({ code: "P0001", message: "feedback_limit" })).sendContact("me", { kind: "bug", text: "again" }), (e) => e.code === "limit");
});

const A = "00000000-0000-0000-0000-00000000000a";
test("database: contact messages need a real kind, star ratings still need stars, 5 a day covers both", async () => {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}');
    create table auth.mfa_factors (user_id uuid, status text);
    create role authenticated nologin; create role anon nologin;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create publication supabase_realtime;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on all functions in schema auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on functions to anon, authenticated;`);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const f of (await readdir(dir)).filter((n) => n.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(f, dir), "utf8"));
  await db.query("insert into auth.users (id) values ($1)", [A]);
  const as = async (sql, params = []) => {
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${A}', false);`);
    try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
  };
  await as("insert into feedback (kind, text) values ('bug', 'It froze')");
  await assert.rejects(as("insert into feedback (kind, text) values ('spam', 'x')"));
  await assert.rejects(as("insert into feedback (text) values ('a rating with no stars')")); // kind defaults to feedback
  await as("insert into feedback (stars, text) values (5, 'old card still works')");
  assert.equal((await as("select * from feedback")).rows.length, 2);
  for (const k of ["question", "other", "suggestion"]) await as("insert into feedback (kind, text) values ($1, 'more')", [k]);
  await assert.rejects(as("insert into feedback (kind, text) values ('bug', 'sixth')"), /feedback_limit/);
});

test("the FAQ page exists, answers the real questions, and links to Contact us", async () => {
  const html = await readFile(new URL("../site/faq.html", import.meta.url), "utf8");
  const doc = new JSDOM(html).window.document;
  assert.ok(doc.querySelectorAll("details").length >= 9);
  for (const words of ["Is it free", "Let people find me by name", "No AI", "Add to Home Screen", "Install app", "Roku", "Delete my account", "Contact us"]) assert.ok(html.includes(words), words);
  assert.ok(doc.querySelector('a[href="./#contact"]'));
  assert.match(await readFile(new URL("../site/sitemap.xml", import.meta.url), "utf8"), /faq\.html/);
});
