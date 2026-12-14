// Recent searches: your last 5 under the Search box, kept in the browser only.
// The list logic is tested on its own, then the real built page (dist/v2/index.html) is
// used the way a person would: type, come back, tap one, clear them.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { addRecent, cleanRecent, MAX_RECENT } from "../src/logic/recent.js";
import { privacyView } from "../src/ui/privacy.js";
import { testPage, homeReady, redrawn } from "./built-page.js";
import { until, gone, timeoutForFakes } from "./wait.js";

const KEY = "moviemarkey:recent-searches";

// ---- the list ---------------------------------------------------------------------------
test("recent searches: newest first, and only the last 5 are kept", () => {
  let list = [];
  for (const q of ["one", "two", "three", "four", "five", "six"]) list = addRecent(list, q);
  assert.equal(MAX_RECENT, 5);
  assert.deepEqual(list, ["six", "five", "four", "three", "two"]);
});

test("recent searches: the same search again moves to the front instead of repeating", () => {
  const list = addRecent(["heat", "alien", "up 2009"], "ALIEN");
  assert.deepEqual(list, ["ALIEN", "heat", "up 2009"]);
});

test("recent searches: a half-typed search is replaced by the finished one", () => {
  const list = addRecent(["incep", "heat"], "inception", "incep");
  assert.deepEqual(list, ["inception", "heat"]);
});

test("recent searches: under 2 letters isn't saved, and spaces and length are tidied", () => {
  const before = ["heat"];
  assert.equal(addRecent(before, " a "), before, "one letter changes nothing");
  assert.equal(addRecent(before, "   "), before, "blank changes nothing");
  assert.deepEqual(addRecent([], "  the   dark  knight "), ["the dark knight"]);
  assert.equal(addRecent([], "x".repeat(500))[0].length, 60);
});

test("recent searches: junk found in the browser's storage is dropped", () => {
  assert.deepEqual(cleanRecent(null), []);
  assert.deepEqual(cleanRecent({ not: "a list" }), []);
  assert.deepEqual(cleanRecent("heat"), []);
  assert.deepEqual(cleanRecent(["heat", 7, null, { q: "x" }, "Heat", "", "alien"]), ["heat", "alien"]);
  assert.equal(cleanRecent(Array.from({ length: 50 }, (_, i) => `movie ${i}`)).length, 5);
});

// ---- the real page ----------------------------------------------------------------------
// A pretend Claude database that writes down everything the page tries to save.
function fakeDb(writes) {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries: {} } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({
    set: async (...a) => { writes.push(JSON.stringify(a)); },
    delete: async () => { writes.push("delete"); },
    get: async () => ({ exists: false, data: () => undefined }),
  });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; },
    add: async (...a) => { writes.push(JSON.stringify(a)); return {}; }, doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: "Titus" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page({ saved } = {}) {
  const html = await testPage();
  const errors = [];
  const writes = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#search", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(writes); if (saved !== undefined) w.localStorage.setItem(KEY, saved); } });
  const { window } = dom;
  const doc = window.document;
  await homeReady(doc, "#q");
  const type = (text) => redrawn(doc, () => {
    const el = doc.querySelector("#q");
    el.focus(); el.value = text; el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const enter = () => doc.querySelector("#q").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  const chips = () => [...doc.querySelectorAll("#view .recent [data-recent]")].map((b) => b.textContent);
  const stored = () => window.localStorage.getItem(KEY);
  return { window, doc, errors, writes, type, enter, chips, stored };
}

test("Search: a search you ran shows under the empty box, and tapping it runs it again", async () => {
  const p = await page();
  assert.equal(p.doc.querySelector("#view .recent"), null, "nothing to show before the first search");

  await p.type("Alien");
  p.enter();
  assert.equal(p.doc.querySelector("#view .recent"), null, "hidden while there's text in the box");
  await p.type("");
  assert.deepEqual(p.chips(), ["Alien"]);
  assert.deepEqual(JSON.parse(p.stored()), ["Alien"], "kept in this browser's storage");

  await p.type("Heat");
  p.enter();
  await p.type("");
  assert.deepEqual(p.chips(), ["Heat", "Alien"], "newest first");

  p.doc.querySelector('#view [data-recent="Alien"]').click();
  await until(() => /alien/i.test(p.doc.querySelector("#view .hero.compact .hero-t")?.textContent || ""), { what: "Alien's results" });
  assert.equal(p.doc.querySelector("#q").value, "Alien", "the box is filled in");
  assert.match(p.doc.querySelector("#view .hero.compact .hero-t").textContent, /alien/i, "and its results show");
  await p.type("");
  assert.deepEqual(p.chips(), ["Alien", "Heat"], "the one you tapped moves to the front");

  assert.deepEqual(p.writes.filter((w) => /alien|heat/i.test(w)), [], "nothing about a search is sent to the database");
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search: resting on what you typed counts as a search, and one run of typing is one entry", async () => {
  const p = await page();
  await p.type("zz");                 // typed and wiped straight away: not a search
  await p.type("");
  const kept = () => JSON.parse(p.stored() || "[]");
  await p.type("incep");              // paused mid-word (1.5 s, ui/recent-searches.js)...
  await until(() => kept()[0] === "incep", { what: "the pause to count as a search" });
  await p.type("inception");          // ...then finished it
  await until(() => kept()[0] === "inception", { what: "the finished word to replace it" });
  await p.type("");
  assert.deepEqual(p.chips(), ["inception"], "no half-typed leftovers, and nothing for the quick wipe");
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search: opening a movie from your results saves the search", async () => {
  const p = await page();
  await p.type("Alien");
  p.doc.querySelector("#view .hero.compact [data-open], #view .grid.cards [data-open]").click();
  await until(() => p.stored(), { what: "the search to be kept" });
  assert.deepEqual(JSON.parse(p.stored()), ["Alien"]);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search: Clear forgets every recent search, here and in the browser's storage", async () => {
  const p = await page({ saved: JSON.stringify(["heat", "alien", "up 2009"]) });
  assert.deepEqual(p.chips(), ["heat", "alien", "up 2009"], "searches from last time are back after a reload");
  p.doc.querySelector("#view [data-recent-clear]").click();
  await gone(p.doc, "#view .recent");
  assert.equal(p.doc.querySelector("#view .recent"), null);
  assert.equal(p.stored(), null);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search: recent searches are shown as plain text, even if storage was tampered with", async () => {
  const attack = `<img src=x onerror="window.__hacked=1">`;
  const p = await page({ saved: JSON.stringify([attack, "heat"]) });
  assert.deepEqual(p.chips(), [attack, "heat"]);
  assert.equal(p.doc.querySelector("#view .recent img"), null, "no tag was created from the saved text");
  assert.equal(p.window.__hacked, undefined);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

test("Search: broken storage doesn't break the page", async () => {
  const p = await page({ saved: "{not json" });
  assert.ok(p.doc.querySelector("#q"), "Search still draws");
  assert.equal(p.doc.querySelector("#view .recent"), null);
  assert.deepEqual(p.errors, []);
  p.window.close();
});

// ---- the privacy pages say so -------------------------------------------------------------
test("what we store and the Privacy Policy both say recent searches stay on your device", async () => {
  for (const web of [true, false]) {
    const html = privacyView({}, web);
    const device = html.slice(html.indexOf("On this device only"), html.indexOf("Never saved"));
    assert.match(device, /last 5 searches/, `"On this device only" lists them (${web ? "website" : "artifact"})`);
  }
  const policy = await readFile(new URL("../site/privacy.html", import.meta.url), "utf8");
  const section = policy.slice(policy.indexOf("Cookies and storage on your device"), policy.indexOf("Your data, your control"));
  assert.match(section, /last 5 searches/);
  assert.match(section, /never sent to us/);
});
