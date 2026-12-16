// "Pick for tonight": the math (logic/for-you/tonight.js), then the button in the real built page.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../../src/data/movies.js";
import { pickTonight, fitsTime, TIMES, POOL } from "../../src/logic/for-you/tonight.js";
import { testPage, homeReady } from "../built-page.js";
import { pause, timeoutForFakes } from "../wait.js";

const mv = (id, runtime) => ({ id, title: id, runtime, genres: ["Drama"] });
const ranked = (...movies) => movies.map((movie, i) => ({ movie, score: 5 - i * 0.1 }));

test("tonight: a movie only fits a time when its length is known and short enough", () => {
  assert.equal(fitsTime(mv("a", 90), "short"), true);
  assert.equal(fitsTime(mv("a", 91), "short"), false);
  assert.equal(fitsTime(mv("a", 135), "two"), true);
  assert.equal(fitsTime(mv("a", 136), "two"), false);
  assert.equal(fitsTime(mv("a", 240), "any"), true);
  assert.equal(fitsTime(mv("a", undefined), "short"), false, "no length saved: can't promise it's short");
  assert.equal(fitsTime(mv("a", undefined), "any"), true);
});

test("tonight: picks the best Marked movie that fits, and Not this one gives the next best", () => {
  const marked = ranked(mv("long", 180), mv("ok1", 100), mv("short", 80), mv("ok2", 130));
  const first = pickTonight({ marked, time: "two" });
  assert.equal(first.movie.id, "ok1");
  assert.equal(first.from, "marked");
  assert.equal(first.total, 3);
  assert.equal(pickTonight({ marked, time: "two", skip: 1 }).movie.id, "short");
  assert.equal(pickTonight({ marked, time: "two", skip: 2 }).movie.id, "ok2");
  assert.equal(pickTonight({ marked, time: "two", skip: 3 }).movie.id, "ok1", "after the last it starts again");
  assert.equal(pickTonight({ marked, time: "short" }).movie.id, "short");
  assert.equal(pickTonight({ marked, time: "any" }).movie.id, "long");
});

test("tonight: never a movie you've watched or hidden, whatever the lists say", () => {
  const marked = ranked(mv("seen", 80), mv("hid", 80), mv("good", 80));
  const picks = ranked(mv("seen2", 80), mv("good2", 80));
  const entries = { seen: { s: "watched" }, seen2: { s: "watched" } };
  const hidden = { hid: 1 };
  for (const time of Object.keys(TIMES)) for (let skip = 0; skip < 6; skip++) {
    assert.equal(pickTonight({ marked, picks, time, skip, entries, hidden }).movie.id, "good");
    assert.equal(pickTonight({ marked: [], picks, time, skip, entries, hidden }).movie.id, "good2");
  }
});

test("tonight: an empty Marked list, or one with nothing that fits, falls back to your top picks", () => {
  const picks = ranked(mv("p-long", 170), mv("p-short", 85));
  const empty = pickTonight({ marked: [], picks, time: "any" });
  assert.equal(empty.movie.id, "p-long");
  assert.equal(empty.from, "picks");
  const none = pickTonight({ marked: ranked(mv("epic", 200)), picks, time: "short" });
  assert.equal(none.movie.id, "p-short");
  assert.equal(none.from, "picks");
  assert.equal(pickTonight({ marked: [], picks: ranked(mv("epic", 200)), time: "short" }), null, "nothing fits anywhere");
  const many = ranked(...Array.from({ length: 50 }, (_, i) => mv(`m${i}`, 100)));
  assert.equal(pickTonight({ marked: [], picks: many }).total, POOL, "only the top picks, not the whole catalog");
});

// ---- the real page ----
const WATCHED = CATALOG.slice(0, 30);
const MARKED = CATALOG.slice(30, 90);

function fakeDb(entries) {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page(entries) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#library", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(entries); } });
  await homeReady(dom.window.document, "#view .lbar, #view .lib-empty");
  return { window: dom.window, doc: dom.window.document, errors };
}
const tap = async (doc, sel) => { doc.querySelector(sel).click(); await pause(80); };
const byId = new Map(CATALOG.map((m) => [m.id, m]));
const shown = (doc) => doc.querySelector(".tn-pick")?.dataset.tonight;

test("Library: Pick for tonight opens, fits the time you choose, and Not this one moves on", async () => {
  const entries = {};
  WATCHED.forEach((m, i) => { entries[m.id] = { s: "watched", r: [4, 5, 3, 2.5][i % 4], at: 1000 + i }; });
  MARKED.forEach((m, i) => { entries[m.id] = { s: "want", at: 5000 + i }; });
  const { window, doc, errors } = await page(entries);
  assert.equal(doc.querySelector(".tn"), null, "closed until you tap the button");
  await tap(doc, '[data-action="tonight"]');
  const first = shown(doc);
  assert.equal(entries[first]?.s, "want", "the pick comes from the Marked list");

  await tap(doc, '[data-time="short"]');
  const seen = new Set();
  for (let i = 0; i < 5; i++) {
    const id = shown(doc);
    assert.equal(entries[id]?.s, "want");
    assert.ok(byId.get(id).runtime <= 90, `${id} fits under 1½ hours`);
    assert.ok(!seen.has(id), "Not this one never repeats until the list runs out");
    seen.add(id);
    if (!doc.querySelector('[data-action="tonight-next"]')) break;
    await tap(doc, '[data-action="tonight-next"]');
  }
  assert.ok(seen.size > 1, "there was more than one short movie to try");

  await tap(doc, '[data-action="tonight-close"]');
  assert.equal(doc.querySelector(".tn"), null);
  assert.deepEqual(errors, []);
  window.close();
});

test("Library: with nothing Marked, Pick for tonight uses your top picks and says so", async () => {
  const entries = {};
  WATCHED.forEach((m, i) => { entries[m.id] = { s: "watched", r: [4, 5, 3, 2.5][i % 4], at: 1000 + i }; });
  const { window, doc, errors } = await page(entries);
  await tap(doc, '[data-action="tonight"]');
  const id = shown(doc);
  assert.ok(id && !entries[id], "a movie you haven't watched");
  assert.match(doc.querySelector(".tn").textContent, /Marked list is empty/);
  assert.deepEqual(errors, []);
  window.close();
});
