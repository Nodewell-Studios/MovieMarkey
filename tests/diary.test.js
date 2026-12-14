// The diary (NOD-392): logic/diary.js, its check in logic/validate.js, the store's
// diaryEdit(), the page at #diary, and the privacy words that must match what's saved.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { watchesOf, diaryWatches, byMonth, diaryTotals, dayOf, dayToMs, ordinal, setWatchDay, addRewatch, setWatchStars, removeRewatch, rerate, forget, newRewatchId } from "../src/logic/diary.js";
import { validateDiary, validatePerson, isDay } from "../src/logic/validate.js";
import { createStore } from "../src/store/store.js";
import { privacyView } from "../src/ui/privacy.js";
import { pageTitle } from "../src/ui/chrome.js";
import { testPage } from "./built-page.js";

const at = (day) => dayToMs(day);
const movie = (id, title = id) => ({ id, title, year: 2000, genres: ["Drama"], director: "Someone" });
const byId = new Map(["heat-1995", "up-2009", "jaws-1975"].map((id) => [id, movie(id)]));
const TODAY = "2026-12-12";
const opts = { today: TODAY, newId: "abcd1234" };

test("days: your own time zone, real dates only, and the middle of the day", () => {
  assert.equal(dayOf(new Date(2026, 11, 11, 23, 30).getTime()), "2026-12-11"); // 11:30 PM stays that day
  assert.equal(dayOf(0), "");
  assert.equal(dayOf(at("2024-02-29")), "2024-02-29");
  assert.equal(new Date(at("2026-03-08")).getHours(), 12);
  for (const good of ["2026-12-11", "2024-02-29", "1888-01-01"]) assert.ok(isDay(good), good);
  for (const bad of ["2026-02-29", "2026-04-31", "2026-13-01", "1887-12-31", "12/11/2026", "2026-1-1", "", null, 20261211]) assert.ok(!isDay(bad), String(bad));
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
  assert.match(newRewatchId(), /^[a-z0-9]{8}$/);
});

test("validate: a diary with junk in it is cleaned, never trusted", () => {
  const d = validateDiary({
    "heat-1995": { r1: 4.5, again: [{ id: "abcd1234", d: "2026-12-01", r: 5 }, { id: "abcd1234", d: "2026-12-02" }, { id: "<b>", d: "2026-12-03" }, { id: "efgh5678", d: "yesterday" }, { id: "ijkl9012", d: "2026-12-04", r: 9 }] },
    "up-2009": { again: [] },               // nothing left: dropped
    "__proto__": { again: [{ id: "abcd", d: "2026-01-01" }] },
    "jaws-1975": "often",
  });
  assert.deepEqual(Object.keys(d), ["heat-1995"]);
  assert.deepEqual(d["heat-1995"], { r1: 4.5, again: [{ id: "abcd1234", d: "2026-12-01", r: 5 }, { id: "ijkl9012", d: "2026-12-04", r: null }] });
  assert.deepEqual(validateDiary([1, 2]), Object.create(null));
  assert.deepEqual(validatePerson({}).diary, Object.create(null));
  assert.equal(Object.keys(validatePerson({ diary: { "up-2009": { again: [{ id: "abcd", d: "2026-01-01" }] } } }).diary).length, 1);
});

test("watched once: one line, the day you marked it, your rating live", () => {
  const w = watchesOf("heat-1995", { s: "watched", r: 4, at: at("2026-03-05") }, undefined);
  assert.equal(w.length, 1);
  assert.deepEqual({ day: w[0].day, r: w[0].r, first: w[0].first, n: w[0].n, of: w[0].of }, { day: "2026-03-05", r: 4, first: true, n: 1, of: 1 });
  assert.deepEqual(watchesOf("heat-1995", { s: "want", r: null, at: 1 }, undefined), []);
});

test("every watched movie lands under the right month, newest first; no day goes to 'No day yet'", () => {
  const entries = {
    "heat-1995": { s: "watched", r: 4, at: at("2026-11-30") },
    "up-2009": { s: "watched", r: 5, at: at("2026-12-02") },
    "jaws-1975": { s: "watched", r: null, at: 0 },
    "gone-2000": { s: "watched", r: 3, at: at("2026-12-01") }, // not a movie we know: left out
    "want-2001": { s: "want", r: null, at: at("2026-12-01") },
  };
  const diary = { "heat-1995": { r1: 4, again: [{ id: "aaaa", d: "2026-12-09", r: 5 }] } };
  const list = diaryWatches(entries, diary, byId);
  const { months, undated } = byMonth(list);
  assert.deepEqual(months.map((m) => m.key), ["2026-12", "2026-11"]);
  assert.deepEqual(months[0].items.map((w) => `${w.movieId} ${w.day} #${w.n}`), ["heat-1995 2026-12-09 #2", "up-2009 2026-12-02 #1"]);
  assert.equal(months[0].rewatches, 1);
  assert.equal(months[0].month, "December");
  assert.deepEqual(months[1].items.map((w) => w.movieId), ["heat-1995"]);
  assert.deepEqual(undated.map((w) => w.movieId), ["jaws-1975"]);
  const totals = diaryTotals(list, at("2026-12-12"));
  assert.deepEqual({ watches: totals.watches, movies: totals.movies, rewatches: totals.rewatches, thisYear: totals.thisYear, years: totals.years }, { watches: 4, movies: 3, rewatches: 1, thisYear: 3, years: ["2026"] });
});

test("DONE: a rewatch shows as a second entry without losing the first rating", () => {
  const me = { entries: { "heat-1995": { s: "watched", r: 4.5, at: at("2025-06-01") } }, diary: {} };
  const next = addRewatch(me, { movieId: "heat-1995", day: "2026-12-11", r: 3 }, opts);
  assert.equal(next.error, undefined);
  const list = watchesOf("heat-1995", next.entries["heat-1995"], next.diary["heat-1995"]);
  assert.deepEqual(list.map((w) => [w.day, w.r, w.n]), [["2025-06-01", 4.5, 1], ["2026-12-11", 3, 2]]);
  assert.equal(next.entries["heat-1995"].r, 3, "your rating becomes the newest watch's stars");
  assert.equal(me.entries["heat-1995"].r, 4.5, "the old record is untouched");
  // A rewatch with no stars keeps your rating as it was.
  const plain = addRewatch(me, { movieId: "heat-1995", day: "2026-12-11" }, opts);
  assert.equal(plain.entries["heat-1995"].r, 4.5);
  assert.equal(plain.diary["heat-1995"].r1, 4.5);
});

test("DONE: a date can be edited (first watch moves the movie's own day; a rewatch its own)", () => {
  let me = { entries: { "heat-1995": { s: "watched", r: 4, at: at("2026-12-10"), l: true } }, diary: {} };
  me = setWatchDay(me, { movieId: "heat-1995", day: "2026-01-15" }, opts);
  assert.equal(dayOf(me.entries["heat-1995"].at), "2026-01-15");
  assert.equal(me.entries["heat-1995"].l, true, "everything else about the mark stays");
  me = addRewatch(me, { movieId: "heat-1995", day: "2026-06-01", r: 5 }, opts);
  me = setWatchDay(me, { movieId: "heat-1995", id: "abcd1234", day: "2026-07-04" }, opts);
  assert.equal(me.diary["heat-1995"].again[0].d, "2026-07-04");
  // Days that can't be right are refused in plain words.
  assert.match(setWatchDay(me, { movieId: "heat-1995", day: "2026-12-13" }, opts).error, /hasn't happened/);
  assert.match(setWatchDay(me, { movieId: "heat-1995", day: "nope" }, opts).error, /Pick a day/);
  assert.match(setWatchDay(me, { movieId: "heat-1995", day: "2026-08-01" }, opts).error, /first watch can't come after a rewatch \(Jul 4, 2026\)/);
  assert.match(setWatchDay(me, { movieId: "heat-1995", id: "abcd1234", day: "2025-12-31" }, opts).error, /can't come before your first watch \(Jan 15, 2026\)/);
  assert.match(addRewatch(me, { movieId: "heat-1995", day: "2025-01-01" }, opts).error, /before your first watch/);
  assert.match(setWatchDay(me, { movieId: "heat-1995", id: "zzzz", day: "2026-07-05" }, opts).error, /gone/);
  assert.match(addRewatch(me, { movieId: "up-2009", day: "2026-07-05" }, opts).error, /Mark it Watched first/);
});

test("stars per watch, rating from the newest one; removing the last rewatch gives the first its stars back", () => {
  let me = { entries: { "heat-1995": { s: "watched", r: 4, at: at("2025-01-01") } }, diary: {} };
  me = addRewatch(me, { movieId: "heat-1995", day: "2026-02-01", r: 2 }, { ...opts, newId: "aaaa1111" });
  me = addRewatch(me, { movieId: "heat-1995", day: "2026-01-01", r: 5 }, { ...opts, newId: "bbbb2222" }); // logged later, watched earlier
  const order = (m) => watchesOf("heat-1995", m.entries["heat-1995"], m.diary["heat-1995"]).map((w) => `${w.day}:${w.r}`);
  assert.deepEqual(order(me), ["2025-01-01:4", "2026-01-01:5", "2026-02-01:2"]);
  assert.equal(me.entries["heat-1995"].r, 2, "the newest watch (Feb) wins, not the newest logged");
  me = setWatchStars(me, { movieId: "heat-1995", id: "aaaa1111", r: null });
  assert.equal(me.entries["heat-1995"].r, 5, "newest watch with stars");
  me = setWatchStars(me, { movieId: "heat-1995", r: 3.5 }); // the first watch
  assert.equal(me.diary["heat-1995"].r1, 3.5);
  me = removeRewatch(me, { movieId: "heat-1995", id: "aaaa1111" });
  me = removeRewatch(me, { movieId: "heat-1995", id: "bbbb2222" });
  assert.equal(me.diary["heat-1995"], undefined);
  assert.equal(me.entries["heat-1995"].r, 3.5, "back to the first watch's stars");
  assert.match(removeRewatch(me, { movieId: "heat-1995", id: "bbbb2222" }).error, /already gone/);
  // Watched once, the diary's stars are your rating.
  assert.equal(setWatchStars(me, { movieId: "heat-1995", r: 1 }).entries["heat-1995"].r, 1);
});

test("rating elsewhere goes to the newest watch; un-watching drops the rewatches", () => {
  const entry = { s: "watched", r: 4, at: at("2025-01-01") };
  const diary = { "heat-1995": { r1: 4, again: [{ id: "aaaa", d: "2026-01-01", r: 2 }] } };
  assert.deepEqual(rerate(diary, entry, "heat-1995", 4.5)["heat-1995"].again[0].r, 4.5);
  assert.equal(rerate(diary, entry, "up-2009", 3), diary, "a movie watched once: nothing to change");
  assert.deepEqual(Object.keys(forget(diary, "heat-1995")), []);
  assert.equal(forget(diary, "up-2009"), diary);
});

test("limits: 100 rewatches of one movie", () => {
  const again = Array.from({ length: 100 }, (_, i) => ({ id: `id${i}xx`, d: "2026-01-01", r: null }));
  const me = { entries: { "heat-1995": { s: "watched", r: 4, at: at("2025-01-01") } }, diary: { "heat-1995": { r1: 4, again } } };
  assert.match(addRewatch(me, { movieId: "heat-1995", day: "2026-02-01" }, opts).error, /100 rewatches/);
});

// ---- the store ------------------------------------------------------------------------------
function fakeAdapter(kind = "shared") {
  const saved = [];
  let cb = null;
  return {
    saved, kind,
    push(rows) { cb(rows, { confirmed: true }); },
    async connect() { return { meId: "u_me", canWrite: true }; },
    watchPeople(f) { cb = f; }, watchReviews() {}, watchSentTo() {}, watchMovies() {},
    async saveMe(id, doc) { saved.push(doc); },
    async names() { return {}; },
  };
}

test("store: diaryEdit saves with the rest of your record, rating and un-watching stay in step", async () => {
  const a = fakeAdapter();
  const store = createStore(async () => a);
  await store.start();
  assert.match(store.diaryEdit("again", { movieId: "heat-1995", day: "2026-01-01" }), /Still loading/);
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: { "heat-1995": { s: "watched", r: 4, at: at("2025-01-01") } } } }]);
  assert.equal(store.diaryEdit("again", { movieId: "heat-1995", day: "2026-01-01", r: 5 }), "");
  assert.equal(store.state.me.entries["heat-1995"].r, 5);
  assert.match(store.diaryEdit("again", { movieId: "heat-1995", day: "2099-01-01" }), /hasn't happened/);
  assert.match(store.diaryEdit("explode", {}), /didn't work/);
  store.setRating("heat-1995", 2.5); // from the movie page: the newest watch gets it
  assert.equal(store.state.me.diary["heat-1995"].again[0].r, 2.5);
  assert.equal(store.state.me.diary["heat-1995"].r1, 4, "the first watch keeps its stars");
  await new Promise((r) => setTimeout(r, 650));
  const last = a.saved.at(-1);
  assert.equal(last.diary["heat-1995"].again.length, 1, "the diary is saved in your record");
  assert.equal(validateDiary(JSON.parse(JSON.stringify(last.diary)))["heat-1995"].again[0].r, 2.5);
  // Copy my data includes it.
  assert.ok((await store.exportMine()).me.diary["heat-1995"]);
  store.setStatus("heat-1995", "want");
  assert.equal(store.state.me.diary["heat-1995"], undefined);
});

test("store: no diary changes in offline mode (the offline copy only keeps marks)", async () => {
  const a = fakeAdapter("offline");
  const store = createStore(async () => a);
  await store.start();
  a.push([{ id: "u_me", data: { joinedAt: 1, entries: { "heat-1995": { s: "watched", r: 4, at: at("2025-01-01") } } } }]);
  assert.match(store.diaryEdit("again", { movieId: "heat-1995", day: "2026-01-01" }), /offline/);
});

// ---- privacy: what's saved is what the panel and the policy say ----------------------------
test("privacy: What we store and the Privacy Policy list the diary, and who sees it", async () => {
  for (const web of [true, false]) {
    const html = privacyView({}, web);
    assert.match(html, /Your diary: the day you watched each movie[^<]*rewatches/);
    assert.match(html, /what you've watched and your diary/);
  }
  const policy = await readFile(new URL("../site/privacy.html", import.meta.url), "utf8");
  assert.match(policy, /<td>Your diary<\/td>/);
  assert.match(policy, /what you've watched and marked, your diary/);
  assert.match(policy, /Your movies, diary, reviews/);
  const sql = await readFile(new URL("../supabase/migrations/0010_diary.sql", import.meta.url), "utf8");
  assert.match(sql, /<= 1000/);
  assert.match(sql, /between 1 and 100/);
});

test("the browser tab is named Diary, and Library stays lit", () => {
  assert.equal(pageTitle({ tab: "diary" }), "Diary · MovieMarkey");
});

// ---- the real page (the website build) ----------------------------------------------------------------
const ATTACK = '"><img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what) {
  for (let i = 0; i < 150; i += 1) {
    const v = check();
    if (v) return v;
    await wait(30);
  }
  throw new Error(`timed out waiting for ${what}`);
}

function fakeDb(entries, diary) {
  const rows = {
    people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, entries, diary } }],
    movies: [{ id: "evil-1", data: { title: ATTACK, year: 2020, genres: ["Horror"], director: ATTACK, runtime: 90 } }],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const collection = (path) => ({
    where() { return this; },
    onSnapshot(next) { setTimeout(() => next(snap(rows[path] || [])), 0); return () => {}; },
    add: async () => ({}),
    doc: (id) => doc(`${path}/${id}`),
  });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function openPage(hash, entries, diary) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.join(" ")));
  const dom = new JSDOM(html, {
    url: `https://moviemarkey.test/#${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { window.fakeDb = fakeDb(entries, diary); if (!window.CSS) window.CSS = {}; window.CSS.escape ||= (s) => String(s).replace(/["\\]/g, "\\$&"); },
  });
  return { window: dom.window, doc: dom.window.document, errors };
}

test("the page: months, a rewatch logged and a day changed from the keyboard's buttons, attack text stays text", async () => {
  const now = new Date();
  const thisMonth = dayOf(new Date(now.getFullYear(), now.getMonth(), 1, 12).getTime());
  const entries = {
    "heat-1995": { s: "watched", r: 4.5, at: at("2024-06-01") },
    "up-2009": { s: "watched", r: 5, at: dayToMs(thisMonth) },
    "evil-1": { s: "watched", r: 3, at: at("2024-06-03") },
    "jaws-1975": { s: "want", r: null, at: 1 },
  };
  const diary = { "up-2009": { r1: 4, again: [{ id: "aaaa1111", d: thisMonth, r: 5 }] } };
  const { window, doc, errors } = await openPage("diary", entries, diary);
  try {
    await until(() => doc.querySelector(".dy-month"), "the diary");
    assert.equal(window.__pwned, undefined);
    assert.equal(doc.querySelectorAll("img[onerror]").length, 0);
    assert.ok(doc.body.textContent.includes("<img src=x"), "the attack title shows as words");
    assert.equal(doc.title, "Diary · MovieMarkey");
    assert.equal(doc.querySelector('nav [data-tab="library"]').getAttribute("aria-current"), "page");
    assert.deepEqual([...doc.querySelectorAll(".dy-tile b")].map((b) => b.textContent), ["4", "1", "2"]);
    assert.equal(doc.querySelectorAll(".dy-month").length, 2);
    assert.equal(doc.querySelectorAll(".dy-row").length, 4);
    assert.match(doc.querySelector(".dy-month .dy-row.re").textContent, /2nd watch/);

    // Log a rewatch of Heat: stars, then Log rewatch.
    const againBtn = () => doc.querySelector('[data-dy="again"][data-dy-key="heat-1995:1"]');
    againBtn().click();
    await until(() => doc.getElementById("dy-day"), "the rewatch form");
    assert.equal(againBtn().getAttribute("aria-expanded"), "true");
    assert.equal(doc.getElementById("dy-day").value, dayOf(Date.now()));
    doc.querySelector('[data-dy-r="3"]').click();
    await until(() => doc.querySelector('[data-dy-r="3"][aria-pressed="true"]'), "3 stars picked");
    doc.querySelector("[data-dy-form] [type=submit]").click();
    await until(() => !doc.getElementById("dy-day") && doc.querySelectorAll(".dy-row").length === 5, "the new line");
    assert.equal(doc.querySelector('[data-dy-key="heat-1995:1"]').closest(".dy-row").querySelector(".dy-r .sr").textContent, "4.5 stars", "the first watch kept its stars");

    // A day in the future is refused, in words, and the form stays open.
    doc.querySelector('[data-dy="day"][data-dy-key="evil-1:1"]').click();
    await until(() => doc.getElementById("dy-day"), "the day form");
    doc.getElementById("dy-day").value = "2099-01-01";
    doc.querySelector("[data-dy-form] [type=submit]").click();
    await until(() => /hasn't happened/.test(doc.getElementById("dy-err")?.textContent || ""), "the error");
    // Esc closes it.
    doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await until(() => !doc.getElementById("dy-day"), "the form to close");

    // Find narrows it down; Clear brings everything back.
    const q = doc.getElementById("dy-q");
    q.value = "zzz-nothing";
    q.dispatchEvent(new window.Event("input", { bubbles: true }));
    await until(() => doc.querySelector(".dy-empty"), "the empty find");
    doc.querySelector('[data-dy="clear"]').click();
    await until(() => doc.querySelectorAll(".dy-row").length === 5, "everything again");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("the page: Library has the way in, and an empty diary gets Markey, not a blank page", async () => {
  const lib = await openPage("library", { "heat-1995": { s: "watched", r: 4, at: at("2024-06-01") } }, {});
  try {
    await until(() => lib.doc.querySelector(".dy-link"), "the Diary button");
    assert.equal(lib.doc.querySelector(".dy-link").getAttribute("href"), "#diary");
  } finally { lib.window.close(); }
  const empty = await openPage("diary", { "jaws-1975": { s: "want", r: null, at: 1 } }, {});
  try {
    await until(() => empty.doc.querySelector(".dy-empty"), "the empty diary");
    assert.match(empty.doc.querySelector(".dy-empty").textContent, /fills itself/);
    assert.deepEqual(empty.errors, []);
  } finally { empty.window.close(); }
});
