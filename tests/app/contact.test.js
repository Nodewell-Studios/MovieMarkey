// Contact us + FAQ (NOD-468): the rules (logic/feedback.js), the form (ui/contact.js), the
// database (supabase/migrations/0021_contact.sql, in a real Postgres), and the FAQ page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { JSDOM } from "jsdom";
import { validContact, CONTACT_KINDS, MAX_TEXT } from "../../src/logic/feedback.js";
import { contactView } from "../../src/ui/contact.js";
import { createSupabaseAdapter } from "../../src/store/adapters/supabase.js";
import { useBrowser, press, tap, type } from "../helpers/browser.js";
import { pause } from "../wait.js";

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
    const api = { insert: (row) => { q.op = "insert"; q.row = row; return api; }, then: (ok, bad) => { calls.push(q); return Promise.resolve({ data: [],
      error: q.op === "insert" ? insertError : null }).then(ok, bad); } };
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
  const dir = new URL("../../supabase/migrations/", import.meta.url);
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
  const html = await readFile(new URL("../../site/faq.html", import.meta.url), "utf8");
  const doc = new JSDOM(html).window.document;
  assert.ok(doc.querySelectorAll("details").length >= 9);
  for (const words of ["Is it free", "Let people find me by name", "No AI", "Add to Home Screen", "Install app", "Roku", "Delete my account", "Contact us"]) assert.ok(html.includes(words), words);
  assert.ok(doc.querySelector('a[href="./#contact"]'));
  assert.match(await readFile(new URL("../../site/sitemap.xml", import.meta.url), "utf8"), /faq\.html/);
});

// The form on the page (bindContact): opening, typing, sending, closing, keys.
async function contactPage(t, { url = "https://moviemarkey.com/#home", signedIn = true, can = true, answer = { ok: true } } = {}) {
  const { window, document } = useBrowser(t, { url, html: '<button class="gear">Settings</button><button id="ct-open" data-contact="open">Contact us</button>' });
  const { bindContact } = await import("../../src/ui/contact.js");
  const sent = [];
  let listener = null, finish = null;
  const store = {
    state: { meId: signedIn ? "me" : null },
    canContact: () => can,
    sendContact: (msg) => { sent.push(msg); return answer === "wait" ? new Promise((r) => { finish = r; }) : Promise.resolve(answer); },
    subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
  };
  const ui = { settings: true, sheet: "heat-1995" };
  let draws = 0;
  const form = bindContact({ store, ui, render: () => draws++ });
  const q = (sel) => document.querySelector(sel);
  return { window, document, store, ui, form, sent, q, draws: () => draws, listener: () => listener, finish: (r) => finish(r) };
}

test("Contact us opens the form over Settings with focus on the first type, and Escape closes it back to the button", async (t) => {
  const { document, ui, q, form, draws, window } = await contactPage(t);
  tap(document, "#ct-open");
  assert.ok(q("#ct .fb-card"), "the form is on the page");
  assert.equal(ui.settings, false, "Settings underneath closes");
  assert.equal(ui.sheet, null);
  assert.equal(draws(), 1);
  assert.ok(document.body.classList.contains("fb-on"));
  assert.equal(document.activeElement, q('[data-ct-kind="bug"]'));
  assert.equal(form.isOpen(), true);
  assert.equal(form.open(), false, "already open");
  press(document.activeElement, "Escape");
  assert.equal(q("#ct"), null);
  assert.ok(!document.body.classList.contains("fb-on"));
  assert.equal(document.activeElement, q("#ct-open"), "back where you were");
  form.open();
  tap(document, '#ct [aria-label="Close"]');
  assert.equal(document.activeElement, q(".gear"), "opened from nowhere in particular: back to Settings' gear");
  press(window.document.body, "Escape"); // closed: nothing happens
});

test("signed-out visitors can't open it: nothing guards the database but sign-in", async (t) => {
  const { document, q, form } = await contactPage(t, { can: false });
  tap(document, "#ct-open");
  assert.equal(q("#ct"), null);
  assert.equal(form.open(), false);
});

test("pick a type, write at least 5 characters, and Send wakes up; the count shows near the limit", async (t) => {
  const { document, q } = await contactPage(t);
  tap(document, "#ct-open");
  const send = () => q('[data-contact="send"]');
  assert.equal(send().disabled, true);
  tap(document, '[data-ct-kind="bug"]');
  assert.equal(q('[data-ct-kind="bug"]').getAttribute("aria-checked"), "true");
  assert.match(q("#ct-text").placeholder, /What happened, and what did you expect/, "a bug asks for the steps");
  type(q("#ct-text"), "hey");
  assert.equal(send().disabled, true, "too short");
  type(q("#ct-text"), "The poster row froze");
  assert.equal(send().disabled, false);
  assert.equal(q(".fb-count").textContent, "");
  type(q("#ct-text"), "x".repeat(900));
  assert.equal(q(".fb-count").textContent, "100 characters left");
  tap(document, '[data-ct-kind="question"]');
  assert.equal(q("#ct-text").value, "x".repeat(900), "changing the type keeps what you wrote");
});

test("arrow keys move between the types, wrapping round, like radio buttons", async (t) => {
  const { document, q } = await contactPage(t);
  tap(document, "#ct-open");
  press(q('[data-ct-kind="bug"]'), "ArrowRight");
  assert.equal(document.activeElement, q('[data-ct-kind="suggestion"]'));
  assert.equal(q('[data-ct-kind="suggestion"]').classList.contains("on"), true);
  press(document.activeElement, "ArrowUp");
  assert.equal(document.activeElement, q('[data-ct-kind="bug"]'), "Up goes back one");
  press(document.activeElement, "ArrowLeft");
  assert.equal(document.activeElement, q('[data-ct-kind="other"]'), "from the first, back round to the last");
  press(document.activeElement, "ArrowDown");
  assert.equal(document.activeElement, q('[data-ct-kind="bug"]'));
});

test("Ctrl+Enter sends; while sending nothing can be changed or closed; then a thank-you", async (t) => {
  const { document, q, sent, finish } = await contactPage(t, { answer: "wait" });
  tap(document, "#ct-open");
  tap(document, '[data-ct-kind="suggestion"]');
  const box = q("#ct-text");
  box.focus();
  type(box, "Add a dark red theme please");
  press(box, "Enter", { ctrlKey: true });
  assert.deepEqual(sent, [{ kind: "suggestion", text: "Add a dark red theme please" }]);
  assert.equal(q('[data-contact="send"]').textContent, "Sending...");
  assert.equal(q("#ct-text").disabled, true);
  press(q("#ct-text"), "Escape");
  assert.ok(q("#ct"), "can't close mid-send");
  tap(document, '[data-contact="send"]');
  assert.equal(sent.length, 1, "no second send");
  finish({ ok: true });
  await pause(0);
  assert.equal(q("#ct-title").textContent, "Got it, thank you!");
  assert.equal(document.activeElement, q("#ct-title"));
  tap(document, ".fb-done .btn.pri");
  assert.equal(q("#ct"), null);
});

test("a refused message says why in plain words, and keeps what you wrote", async (t) => {
  const limit = await contactPage(t, { answer: { ok: false, code: "limit" } });
  tap(limit.document, "#ct-open");
  tap(limit.document, '[data-ct-kind="other"]');
  type(limit.q("#ct-text"), "One more thing");
  tap(limit.document, '[data-contact="send"]');
  await pause(0);
  assert.match(limit.q('[role="alert"]').textContent, /That's 5 sent today \(notes and messages together\)/);
  assert.equal(limit.q("#ct-text").value, "One more thing");

  const down = await contactPage(t, { answer: { ok: false } });
  tap(down.document, "#ct-open");
  tap(down.document, '[data-ct-kind="other"]');
  type(down.q("#ct-text"), "One more thing");
  press(down.q("#ct-text"), "Enter"); // plain Enter is a new line, not Send
  assert.equal(down.sent.length, 0);
  tap(down.document, '[data-contact="send"]');
  await pause(0);
  assert.match(down.q('[role="alert"]').textContent, /Couldn't send it\. Check your connection/);
});

test("Tab stays inside the form, and keys typed there never reach the page's shortcuts", async (t) => {
  const { document, q, window } = await contactPage(t);
  let shortcuts = 0;
  window.addEventListener("keydown", () => shortcuts++);
  tap(document, "#ct-open");
  const stops = [...q(".fb-card").querySelectorAll("button:not([disabled]), textarea")];
  stops.at(-1).focus();
  press(stops.at(-1), "Tab");
  assert.equal(document.activeElement, stops[0], "from the last back to the first");
  press(stops[0], "Tab", { shiftKey: true });
  assert.equal(document.activeElement, stops.at(-1));
  press(q("#ct-text"), "/");
  assert.equal(shortcuts, 0);
  tap(document, ".gear"); // a tap outside the form, under the dark background: ignored
  assert.ok(q("#ct"));
});

test("the #contact address opens the form once you're signed in, then becomes #home", async (t) => {
  const { q, store, listener, window } = await contactPage(t, { url: "https://moviemarkey.com/#contact", signedIn: false });
  assert.equal(q("#ct"), null, "not yet: nobody signed in");
  store.state.meId = "me";
  listener()();
  assert.ok(q("#ct"));
  assert.equal(window.location.hash, "#home", "Back and Refresh don't open it again");
  assert.equal(listener(), null, "stops listening once done");
});

test("elsewhere it stops waiting for sign-in, and an FAQ link followed later still opens it", async (t) => {
  const { q, window, listener } = await contactPage(t);
  listener()(); // signed in on #home: nothing to open, so it stops listening
  assert.equal(listener(), null);
  assert.equal(q("#ct"), null);
  window.location.hash = "#contact";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  assert.ok(q("#ct"));
  const { contactButton } = await import("../../src/ui/contact.js");
  const b = new JSDOM(contactButton("Write <to> us")).window.document.querySelector("button");
  assert.equal(b.id, "ct-open");
  assert.equal(b.dataset.contact, "open");
  assert.equal(b.textContent, "Write <to> us", "the label is text, never page code");
});
