// Feedback (NOD-458): when the site asks (logic/feedback.js), the card (ui/feedback.js),
// the database rules (supabase/migrations/0016_feedback.sql, run in a real Postgres the
// way sql.test.js does), the adapter's part, and the privacy wording.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { JSDOM } from "jsdom";
import { usage, shouldAsk, afterAsk, countAsk, cleanAskState, validFeedback, MIN_MOVIES, MAX_ASKS, SNOOZE_DAYS } from "../src/logic/feedback.js";
import { feedbackView } from "../src/ui/feedback.js";
import { privacyView } from "../src/ui/privacy.js";
import { createSupabaseAdapter } from "../src/store/adapters/supabase.js";
import { pause } from "./wait.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 12, 15);
// n marked movies, spread over `days` different days.
const marks = (n, days = 1) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`m-${i}`, { s: i % 2 ? "want" : "watched", at: NOW - (i % days) * DAY }]));

test("it asks only after real use: 20 marks over 2+ days", () => {
  assert.deepEqual(usage(marks(5, 3)), { movies: 5, days: 3 });
  assert.equal(usage({ a: { s: "watched", at: NOW }, b: { r: 4 }, c: null }).movies, 1); // only Watched or Marked count
  assert.equal(shouldAsk(marks(MIN_MOVIES - 1, 3), {}, NOW), false); // not enough movies
  assert.equal(shouldAsk(marks(40, 1), {}, NOW), false);             // one evening only
  assert.equal(shouldAsk(marks(MIN_MOVIES, 2), {}, NOW), true);
  assert.equal(shouldAsk(marks(MIN_MOVIES, 2), null, NOW), true);
});

test("Not now waits, Don't ask again and sending stop it, and it asks at most twice", () => {
  const e = marks(30, 3);
  const snoozed = afterAsk(countAsk({}), "later", NOW);
  assert.equal(snoozed.asks, 1);
  assert.equal(shouldAsk(e, snoozed, NOW + DAY), false);
  assert.equal(shouldAsk(e, snoozed, NOW + SNOOZE_DAYS * DAY + 1), true);
  assert.equal(shouldAsk(e, afterAsk({}, "never", NOW), NOW + 999 * DAY), false);
  assert.equal(shouldAsk(e, afterAsk({}, "sent", NOW), NOW + 999 * DAY), false);
  assert.equal(shouldAsk(e, { asks: MAX_ASKS }, NOW), false);
  assert.deepEqual(cleanAskState({ asks: "lots", snoozeUntil: -1, never: "yes", extra: 1 }), { asks: 0, snoozeUntil: 0, never: false });
});

test("a feedback needs whole stars 1 to 5; text is trimmed and cut at 1,000 characters", () => {
  assert.equal(validFeedback({ stars: 0, text: "hi" }), null);
  assert.equal(validFeedback({ stars: 4.5 }), null);
  assert.equal(validFeedback({ stars: "5" }), null);
  assert.deepEqual(validFeedback({ stars: 5 }), { stars: 5, text: "" });
  assert.deepEqual(validFeedback({ stars: 3, text: "  more series\r\nplease  " }), { stars: 3, text: "more series\nplease" });
  assert.equal([...validFeedback({ stars: 1, text: "🍿".repeat(1200) }).text].length, 1000);
});

test("the card: stars, the box, says who reads it, and escapes what you typed", () => {
  const html = feedbackView({ open: true, auto: true, stars: 0, text: "</textarea><script>x</script>", step: "form", error: "" }, { movies: 24 });
  assert.ok(html.includes("How's MovieMarkey treating you?"));
  assert.ok(html.includes("What should we build or fix next?"));
  assert.ok(html.includes("You've marked 24 movies"));
  assert.ok(html.includes("goes to the MovieMarkey team"));
  assert.ok(html.includes("Don't ask again"));
  assert.ok(!html.includes("<script>x"));
  assert.match(html, /data-fb="send" disabled/); // no stars yet: nothing to send
  assert.equal((html.match(/role="radio"/g) || []).length, 5);
  const byHand = feedbackView({ open: true, auto: false, stars: 4, text: "", step: "form", error: "" });
  assert.ok(!byHand.includes("Don't ask again"));
  assert.ok(!/data-fb="send" disabled/.test(byHand));
  assert.match(byHand, /aria-checked="true"[^>]*aria-label="4 stars/);
  assert.ok(feedbackView({ step: "done" }).includes("Thank you!"));
});

test("What we store and the Privacy Policy both describe feedback", async () => {
  const panel = privacyView({}, true);
  assert.ok(panel.includes("Feedback you send the MovieMarkey team"));
  assert.ok(panel.includes("Don't ask again"));
  assert.ok(!privacyView({}, false).includes("Feedback you send")); // website only
  const policy = await readFile(new URL("../site/privacy.html", import.meta.url), "utf8");
  for (const words of ["Feedback and messages (only if you send them)", "read only by the MovieMarkey team", "feedback you sent us", "asked you for feedback"]) assert.ok(policy.includes(words), words);
});

// ---- the adapter ----
function fakeDb({ insertError = null, rows = [], noTable = false } = {}) {
  const calls = [];
  const from = (table) => {
    const q = { table, op: "select", filters: [] };
    const api = {
      select: () => api, eq: (k, v) => { q.filters.push([k, v]); return api; }, in: () => api, order: () => api, range: () => api,
      insert: (p) => { q.op = "insert"; q.payload = p; return api; },
      upsert: (p) => { q.op = "upsert"; q.payload = p; return api; },
      update: (p) => { q.op = "update"; q.payload = p; return api; },
      delete: () => { q.op = "delete"; return api; },
      maybeSingle: async () => ({ data: null, error: null }),
      then: (ok, bad) => {
        calls.push(q);
        const missing = noTable && table === "feedback" ? { code: "PGRST205", message: "no table" } : null;
        const error = missing || (q.op === "insert" ? insertError : null);
        return Promise.resolve({ data: table === "feedback" && q.op === "select" && !missing ? rows : [], error }).then(ok, bad);
      },
    };
    return api;
  };
  return { calls, from, auth: { getUser: async () => ({ data: { user: { id: "me", identities: [] } }, error: null }) }, functions: { invoke: async () => ({ data: { count: 0 }, error: null }) } };
}

test("adapter: sends as you, says when the daily limit is hit, and Copy / Delete my data include it", async () => {
  let db = fakeDb();
  await createSupabaseAdapter(db).sendFeedback("me", { stars: 5, text: "Love it" });
  assert.deepEqual(db.calls.find((c) => c.op === "insert").payload, { person_id: "me", stars: 5, text: "Love it", app_version: "web" });
  await assert.rejects(createSupabaseAdapter(fakeDb({ insertError: { code: "P0001", message: "feedback_limit" } })).sendFeedback("me", { stars: 1, text: "" }), (e) => e.code === "limit");
  await assert.rejects(createSupabaseAdapter(fakeDb({ insertError: { code: "42501", message: "denied" } })).sendFeedback("me", { stars: 1, text: "" }));

  const out = await createSupabaseAdapter(fakeDb({ rows: [{ id: 1, stars: 4, text: "More series", created_at: "2026-12-12T10:00:00Z" }] })).exportExtras("me");
  assert.deepEqual(out.feedbackSent, [{ kind: "feedback", stars: 4, text: "More series", at: "2026-12-12T10:00:00Z" }]);
  assert.deepEqual((await createSupabaseAdapter(fakeDb({ noTable: true })).exportExtras("me")).feedbackSent, []); // before 0016 is applied

  db = fakeDb();
  await createSupabaseAdapter(db).deleteAllMine("me");
  assert.ok(db.calls.some((c) => c.op === "delete" && c.table === "feedback" && c.filters[0][1] === "me"));
  await createSupabaseAdapter(fakeDb({ noTable: true })).deleteAllMine("me"); // no table yet: still fine
});

// ---- the database ----
const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const SUPABASE_STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}');
  create table auth.mfa_factors (user_id uuid, status text);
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
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
  for (const id of [A, B]) await db.query("insert into auth.users (id) values ($1)", [id]);
  return db;
}
async function as(db, userId, sql, params = [], role = "authenticated") {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${userId ?? ""}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec("reset role;"); }
}
const SEND = "insert into feedback (person_id, stars, text, app_version) values ($1, $2, $3, 'web')";

test("database: you send and read only your own; nobody else can read it", async () => {
  const db = await setup();
  await as(db, A, SEND, [A, 5, "More series please"]);
  await as(db, A, "insert into feedback (stars) values (3)"); // person_id fills itself in
  await assert.rejects(as(db, A, SEND, [B, 1, "pretending to be B"]));
  assert.equal((await as(db, A, "select * from feedback")).rows.length, 2);
  assert.equal((await as(db, B, "select * from feedback")).rows.length, 0);
  await assert.rejects(as(db, null, "select * from feedback", [], "anon"));
  await assert.rejects(as(db, null, "insert into feedback (person_id, stars) values ($1, 5)", [A], "anon"));
  await assert.rejects(as(db, A, "update feedback set stars = 1")); // nobody changes what was sent
  await assert.rejects(as(db, A, "insert into feedback (stars, created_at) values (4, '2000-01-01')")); // the clock is the database's
  await as(db, B, "delete from feedback"); // can't delete someone else's
  assert.equal(Number((await db.query("select count(*)::int n from feedback")).rows[0].n), 2);
  await as(db, A, "delete from feedback where person_id = $1", [A]);
  assert.equal(Number((await db.query("select count(*)::int n from feedback")).rows[0].n), 0);
});

test("database: stars 1 to 5, at most 1,000 characters, 5 a day", async () => {
  const db = await setup();
  await assert.rejects(as(db, A, SEND, [A, 0, ""]));
  await assert.rejects(as(db, A, SEND, [A, 6, ""]));
  await assert.rejects(as(db, A, SEND, [A, 3, "x".repeat(1001)]));
  await as(db, A, SEND, [A, 3, "🍿".repeat(1000)]);
  for (let i = 0; i < 4; i++) await as(db, A, SEND, [A, 4, `note ${i}`]);
  await assert.rejects(as(db, A, SEND, [A, 4, "sixth"]), /feedback_limit/);
  await as(db, B, SEND, [B, 2, "B still can"]); // the limit is per person
  await db.query("update feedback set created_at = now() - interval '25 hours' where person_id = $1", [A]);
  await as(db, A, SEND, [A, 5, "a day later"]);
  await db.query("delete from auth.users where id = $1", [A]); // deleting the account takes it too
  assert.equal(Number((await db.query("select count(*)::int n from feedback where person_id = $1", [A])).rows[0].n), 0);
});

// ---- the pop-up on a page ----
test("on the page: asks by itself once the page is still, not over a panel, and Settings' button opens it", async (t) => {
  const dom = new JSDOM(`<!doctype html><body><button class="gear">⚙</button><div id="view"></div></body>`, { url: "https://moviemarkey.com/", pretendToBeVisual: true });
  const keep = {};
  for (const k of ["window", "document", "localStorage", "CSS", "HTMLElement"]) { keep[k] = globalThis[k]; }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, CSS: dom.window.CSS || { escape: (s) => s }, HTMLElement: dom.window.HTMLElement });
  t.after(() => { for (const [k, v] of Object.entries(keep)) globalThis[k] = v; dom.window.close(); });
  t.mock.timers.enable({ apis: ["setTimeout"] });

  const { bindFeedback, ASK_KEY } = await import("../src/ui/feedback.js");
  const subs = [];
  const sent = [];
  const store = {
    state: { meId: A, mode: "live", me: { entries: marks(25, 3) } },
    canFeedback: () => true,
    subscribe: (f) => { subs.push(f); return () => {}; },
    sendFeedback: async (f) => { sent.push(f); return { ok: true }; },
  };
  const ui = { tab: "home", sheet: "heat-1995" }; // a movie is open
  const fb = bindFeedback({ store, ui, render: () => {} });

  subs.forEach((f) => f());
  t.mock.timers.tick(5000);
  assert.equal(fb.isOpen(), false, "never over an open movie");

  ui.sheet = null;
  t.mock.timers.tick(5000);
  assert.equal(fb.isOpen(), true, "asks once the movie is closed and the page is still");
  assert.equal(JSON.parse(localStorage.getItem(ASK_KEY)).asks, 1);

  document.querySelector("[data-fb='later']").click();
  assert.equal(fb.isOpen(), false);
  assert.ok(JSON.parse(localStorage.getItem(ASK_KEY)).snoozeUntil > Date.now());
  subs.forEach((f) => f());
  t.mock.timers.tick(10000);
  assert.equal(fb.isOpen(), false, "only once a visit, and Not now holds");

  // By hand from Settings: pick 4 stars, type, Send.
  const btn = document.createElement("div");
  btn.innerHTML = `<button id="fb-open" data-fb="open">Send feedback</button>`;
  document.body.append(btn);
  document.querySelector("#fb-open").click();
  assert.equal(fb.isOpen(), true);
  document.querySelector("[data-fb-star='4']").click();
  document.querySelector("#fb-text").value = "A movie quiz with friends";
  document.querySelector("[data-fb='send']").click();
  await pause(0); // the send's promise settles
  assert.deepEqual(sent, [{ stars: 4, text: "A movie quiz with friends" }]);
  assert.ok(document.querySelector("#fb").textContent.includes("Thank you!"));
  assert.equal(JSON.parse(localStorage.getItem(ASK_KEY)).never, true, "sent: it won't ask again");
  document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape" }));
  assert.equal(fb.isOpen(), false);
});
