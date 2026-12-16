// The franchise tracker (NOD-432):
//   the data file    every series in src/data/franchises.js is checked against the catalog
//   the math         logic/franchises.js: progress, up next, the Home row, story order
//   the real page    dist/site/index.html: the Series page, one series, Mark the rest, the
//                    "Finish the series" row on Home, the strip on a movie's page
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../../src/data/movies.js";
import { FRANCHISES } from "../../src/data/franchises.js";
import { franchiseOf, franchiseById, orderOf, hasStoryOrder, seriesProgress, allSeries, seriesTotals, finishRow,
  seriesOfMovie, findSeries, friendProgress, lengthOf } from "../../src/logic/franchises.js";
import { seriesFromHash } from "../../src/ui/series/series-events.js";
import { testPage, homeReady, tabReady, sheetClosed } from "../built-page.js";
import { pause, until, timeoutForFakes } from "../wait.js";

const byId = new Map(CATALOG.map((m) => [m.id, m]));
const watched = (ids, r = 4, at = 1000) => Object.fromEntries(ids.map((id, i) => [id, { s: "watched", r, at: at + i }]));

// ---- the data file -----------------------------------------------------------------

test("data: every series has a link-safe id, a name and at least 2 movies", () => {
  const ids = new Set();
  for (const f of FRANCHISES) {
    assert.match(f.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${f.id}: ids are lowercase words joined by dashes`);
    assert.ok(!ids.has(f.id), `${f.id} is listed twice`);
    ids.add(f.id);
    assert.ok(typeof f.name === "string" && f.name.trim().length > 1, `${f.id} needs a name`);
    assert.ok(Array.isArray(f.movies) && f.movies.length >= 2, `${f.id} needs 2 or more movies`);
  }
  assert.ok(FRANCHISES.length >= 250, "the hand-checked list is all there");
});

test("data: every movie id is a real catalog movie", () => {
  const missing = FRANCHISES.flatMap((f) => f.movies.filter((id) => !byId.has(id)).map((id) => `${f.id}: ${id}`));
  assert.deepEqual(missing, [], "these ids aren't in the catalog (typo, or the movie isn't added yet)");
});

test("data: a movie is in one series only, and never twice in the same one", () => {
  const seen = new Map();
  const twice = [];
  for (const f of FRANCHISES) {
    for (const id of f.movies) {
      if (seen.has(id)) twice.push(`${id}: ${seen.get(id)} and ${f.id}`);
      seen.set(id, f.id);
    }
  }
  assert.deepEqual(twice, []);
});

test("data: movies are in release order (years never go backwards)", () => {
  const wrong = [];
  for (const f of FRANCHISES) {
    f.movies.forEach((id, i) => {
      const prev = byId.get(f.movies[i - 1]);
      const m = byId.get(id);
      if (prev && m && m.year < prev.year) wrong.push(`${f.id}: ${id} is listed after ${prev.id}`);
    });
  }
  assert.deepEqual(wrong, []);
});

test("data: a story order is the same movies reordered, and really is different", () => {
  for (const f of FRANCHISES.filter((x) => x.story)) {
    assert.deepEqual([...f.story].sort(), [...f.movies].sort(), `${f.id}: story order must hold exactly the same movies`);
    assert.notDeepEqual(f.story, f.movies, `${f.id}: a story order that matches release order should be left out`);
  }
  assert.ok(FRANCHISES.filter((x) => x.story).length >= 20);
});

// ---- the math ------------------------------------------------------------------------

const MATRIX = franchiseById("the-matrix");
const STAR_WARS = franchiseById("star-wars");

test("lookups: a movie knows its series; unknown ids give null", () => {
  assert.equal(franchiseOf("the-matrix-reloaded-2003").id, "the-matrix");
  assert.equal(franchiseOf("spider-man-homecoming-2017").id, "marvel-cinematic-universe", "the MCU Spider-Man movies are in the MCU");
  assert.equal(franchiseOf("inception-2010"), null);
  assert.equal(franchiseById("nope"), null);
});

test("progress: counts what you've watched and picks the next one", () => {
  const entries = { ...watched(MATRIX.movies.slice(0, 2), 4), [MATRIX.movies[1]]: { s: "watched", r: 2, at: 5000 }, [MATRIX.movies[3]]: { s: "want", at: 1 } };
  const p = seriesProgress(MATRIX, { entries, byId });
  assert.equal(p.total, 4);
  assert.equal(p.seen, 2);
  assert.equal(p.left, 2);
  assert.equal(p.pct, 50);
  assert.equal(p.started, true);
  assert.equal(p.done, false);
  assert.equal(p.next.movie.id, MATRIX.movies[2], "the first one you haven't watched");
  assert.equal(p.items[3].status, "want");
  assert.equal(p.avg, 3);
  assert.equal(p.best.movie.id, MATRIX.movies[0]);
  assert.equal(p.worst.movie.id, MATRIX.movies[1]);
  assert.equal(p.lastAt, 5000);
  assert.equal(p.minutesLeft, byId.get(MATRIX.movies[2]).runtime + byId.get(MATRIX.movies[3]).runtime);
  assert.deepEqual([p.from, p.to], [1999, 2021]);
});

test("progress: nothing watched, everything watched, and watched with no stars", () => {
  const none = seriesProgress(MATRIX, { entries: {}, byId });
  assert.equal(none.started, false);
  assert.equal(none.next.movie.id, MATRIX.movies[0]);
  assert.equal(none.avg, null);
  const all = seriesProgress(MATRIX, { entries: watched(MATRIX.movies, null), byId });
  assert.equal(all.done, true);
  assert.equal(all.pct, 100);
  assert.equal(all.next, null);
  assert.equal(all.avg, null, "no stars given means no average, not zero");
  assert.equal(all.minutesLeft, 0);
});

test("progress: a movie your Settings exclude is never offered as up next", () => {
  const p = seriesProgress(MATRIX, { entries: watched([MATRIX.movies[0]]), byId, skip: (m) => m.id === MATRIX.movies[1] });
  assert.equal(p.next.movie.id, MATRIX.movies[2]);
  assert.equal(p.total, 4, "it still counts as part of the series");
});

test("story order: the same movies, prequels first, and up next follows the order shown", () => {
  assert.ok(hasStoryOrder(STAR_WARS));
  assert.equal(hasStoryOrder(MATRIX), false);
  assert.deepEqual(orderOf(MATRIX, "story"), MATRIX.movies, "no story order: release order is used");
  assert.equal(orderOf(STAR_WARS, "release")[0], "star-wars-1977");
  const p = seriesProgress(STAR_WARS, { entries: watched(["star-wars-1977"]), byId, order: "story" });
  assert.equal(p.order, "story");
  assert.match(p.items[0].movie.title, /Phantom Menace/);
  assert.equal(p.items[0].part, 4, "it remembers it was released 4th");
  assert.equal(p.next.movie.id, p.items[0].movie.id);
  assert.equal(seriesProgress(MATRIX, { entries: {}, byId, order: "story" }).order, "release");
});

test("all series: sorted into going, done and fresh", () => {
  const bttf = franchiseById("back-to-the-future");
  const entries = { ...watched(MATRIX.movies, 5, 9000), ...watched([STAR_WARS.movies[0]], 4, 500), ...watched([bttf.movies[0]], 4, 7000) };
  const fame = new Map(CATALOG.map((m, i) => [m.id, i]));
  const data = allSeries({ entries, byId, fame });
  assert.deepEqual(data.done.map((p) => p.id), ["the-matrix"]);
  assert.deepEqual(data.going.map((p) => p.id), ["back-to-the-future", "star-wars"], "the one you watched from last comes first");
  assert.equal(data.fresh.length, FRANCHISES.length - 3);
  assert.equal(data.fresh[0].id, "the-godfather", "unstarted series are listed best-known first");
  const t = seriesTotals(data);
  assert.deepEqual([t.series, t.going, t.done, t.seen], [FRANCHISES.length, 2, 1, 6]);
  assert.equal(t.movies, FRANCHISES.reduce((s, f) => s + f.movies.length, 0));
});

test("Finish the series row: closest to done first, hidden movies stay off, one series isn't a row", () => {
  const bttf = franchiseById("back-to-the-future");
  const entries = { ...watched(bttf.movies.slice(0, 2), 4, 100), ...watched(STAR_WARS.movies.slice(0, 3), 4, 9000), ...watched(MATRIX.movies.slice(0, 1), 4, 50) };
  const { going } = allSeries({ entries, byId });
  const row = finishRow({ going });
  assert.deepEqual(row.map((x) => x.series.id), ["back-to-the-future", "the-matrix", "star-wars"]);
  assert.equal(row[0].movie.id, bttf.movies[2]);
  assert.deepEqual([row[0].seen, row[0].total, row[0].left], [2, 3, 1]);
  const hidden = { [bttf.movies[2]]: 1 };
  assert.deepEqual(finishRow({ going, hidden }).map((x) => x.series.id), ["the-matrix", "star-wars"]);
  assert.deepEqual(finishRow({ going: going.slice(0, 1) }), [], "one poster alone isn't a row");
  assert.deepEqual(finishRow({ going: [] }), []);
});

test("a movie's series strip: its part, and the movies before and after", () => {
  const at = seriesOfMovie(MATRIX.movies[1], { entries: watched([MATRIX.movies[0]]), byId });
  assert.equal(at.part, 2);
  assert.equal(at.prev.movie.id, MATRIX.movies[0]);
  assert.equal(at.prev.status, "watched");
  assert.equal(at.next.movie.id, MATRIX.movies[2]);
  assert.equal(seriesOfMovie(MATRIX.movies[0], { byId }).prev, null);
  assert.equal(seriesOfMovie(MATRIX.movies[3], { byId }).next, null);
  assert.equal(seriesOfMovie("inception-2010", { byId }), null);
});

test("find: by series name or by a movie inside it", () => {
  const { all } = allSeries({ byId });
  assert.deepEqual(findSeries(all, "azkaban").map((p) => p.id), ["wizarding-world"]);
  assert.ok(findSeries(all, "  JOHN wick ").some((p) => p.id === "john-wick"));
  assert.equal(findSeries(all, "").length, all.length);
  assert.deepEqual(findSeries(all, "zzzz not a movie"), []);
});

test("friends, lengths and the address", () => {
  const p = seriesProgress(MATRIX, { byId });
  assert.equal(friendProgress(p, { [MATRIX.movies[0]]: { s: "watched" }, [MATRIX.movies[1]]: { s: "want" } }), 1);
  assert.equal(lengthOf(0), "");
  assert.equal(lengthOf(45), "45m");
  assert.equal(lengthOf(185), "3h 5m");
  assert.equal(lengthOf(1180), "20 hours");
  assert.equal(seriesFromHash("#series/the-matrix"), "the-matrix");
  assert.equal(seriesFromHash("#series"), null);
  assert.equal(seriesFromHash("#library/the-matrix"), null);
});

// ---- the real page ---------------------------------------------------------------------

function fakeDb(entries, saved) {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async (d) => { saved.push(d); }, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page(entries, hash) {
  const html = await testPage();
  const errors = [];
  const saved = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: `https://moviemarkey.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(entries, saved); } });
  const doc = dom.window.document;
  // Wait until the page has drawn something of ours (a busy machine can take a while).
  await homeReady(doc, ".sr-head, .sr-hero, .shelf, .lbar");
  return { window: dom.window, doc, errors, saved };
}
// Goes to a tab and waits for it to be drawn (a series page is on the Series tab).
const go = async (window, hash) => { window.location.hash = hash; await tabReady(window.document, hash.slice(1).split("/")[0]); };

// Three Matrix movies, two Back to the Futures, every Kill Bill, and a few others so Home has picks.
const BTTF = franchiseById("back-to-the-future");
const KILL_BILL = franchiseById("kill-bill");
const SOME = {
  ...watched(MATRIX.movies.slice(0, 3), 4, 9000),
  ...watched(BTTF.movies.slice(0, 2), 5, 5000),
  ...watched(KILL_BILL.movies, 4.5, 3000),
  ...watched(["inception-2010", "parasite-2019", "pulp-fiction-1994"], 4, 100),
};

test("page: the Series list shows Keep going, Finished and the rest, and the find box narrows it", async () => {
  const { window, doc, errors } = await page(SOME, "#series");
  try {
    assert.equal(doc.querySelector("#view").dataset.tab, "series");
    assert.equal(window.document.title, "Series · MovieMarkey");
    assert.equal(doc.querySelector('nav [data-tab="library"]').getAttribute("aria-current"), "page", "Series lives under Library");
    const names = (sel) => [...doc.querySelectorAll(`${sel} .sr-name`)].map((n) => n.textContent);
    assert.deepEqual(names("[aria-labelledby=sr-going-h]"), ["The Matrix", "Back to the Future"]);
    assert.deepEqual(names("[aria-labelledby=sr-done-h]"), ["Kill Bill"]);
    assert.equal(names("[aria-labelledby=sr-fresh-h]").length, 24, "unstarted series come 24 at a time");
    const matrix = doc.querySelector("#sr-the-matrix");
    assert.equal(matrix.getAttribute("href"), "#series/the-matrix");
    assert.match(matrix.textContent, /3 of 4 watched/);
    assert.match(matrix.textContent, /Next: The Matrix Resurrections/);
    assert.equal(matrix.querySelector(".sr-bar i").style.width, "75%");

    doc.querySelector("#sr-more").click();
    assert.ok(await until(() => names("[aria-labelledby=sr-fresh-h]").length === 48));

    doc.querySelector("#sr-f-done").click();
    assert.ok(await until(() => doc.querySelectorAll(".sr-tile").length === 1), "Finished shows only finished series");
    doc.querySelector("#sr-f-all").click();
    await pause(80);

    const q = doc.querySelector("#sr-q");
    q.focus();
    q.value = "azkaban";
    q.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.ok(await until(() => doc.querySelectorAll(".sr-tile").length === 1));
    assert.equal(doc.querySelector(".sr-name").textContent, "Wizarding World");
    assert.equal(doc.activeElement.id, "sr-q", "the find box keeps the cursor while the list redraws");
    const q2 = doc.querySelector("#sr-q");
    q2.value = "zzzz";
    q2.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.ok(await until(() => doc.querySelector(".sr-none")), "no match says so");
    doc.querySelector('[data-series="clear"]').click();
    assert.ok(await until(() => doc.querySelectorAll(".sr-tile").length > 20));
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: one series shows every movie in order, up next, and Mark the rest saves once", async () => {
  const { window, doc, errors, saved } = await page(SOME, "#series/the-matrix");
  try {
    assert.equal(doc.querySelector("#sr-h").textContent, "The Matrix");
    assert.match(doc.querySelector(".sr-prog-h").textContent, /3 of 4 watched/);
    const rows = [...doc.querySelectorAll(".sr-row")];
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.map((r) => r.classList.contains("seen")), [true, true, true, false]);
    assert.ok(rows[3].classList.contains("next"));
    assert.match(rows[3].textContent, /Up next/);
    assert.equal(doc.querySelector("#sr-order-story"), null, "no story order for The Matrix, so no switch");
    assert.equal(doc.querySelector(".sr-hero .btn.pri").dataset.open, MATRIX.movies[3]);

    const before = saved.length;
    doc.querySelector("#sr-mark-rest").click();
    assert.ok(await until(() => doc.querySelector(".sr-row.next .sr-did.marked")), "the last movie now says Marked");
    await until(() => saved.length > before, { what: "the save (half a second after the last tap)" });
    assert.equal(saved.length - before, 1, "one save for the whole series");
    assert.equal(saved.at(-1).entries[MATRIX.movies[3]].s, "want");
    assert.equal(saved.at(-1).entries[MATRIX.movies[0]].s, "watched", "watched movies are left alone");
    assert.equal(doc.querySelector("#sr-mark-rest"), null, "nothing left to Mark");

    // Watched on the last row finishes the series.
    doc.querySelector('.sr-row.next [data-status="watched"]').click();
    assert.ok(await until(() => doc.querySelector(".sr-hero.done")), "the header turns to Series complete");
    assert.match(doc.querySelector(".sr-prog-h").textContent, /Series complete/);
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: Mark series watched asks first, throws the WATCHED SERIES party, gold-stars it, and Undo puts it all back", async () => {
  const SHREK = franchiseById("shrek");
  const start = { ...SOME, [SHREK.movies[0]]: { s: "watched", r: 5, at: 50 }, [SHREK.movies[1]]: { s: "want", r: null, at: 60 } };
  const { window, doc, errors, saved } = await page(start, "#series/shrek");
  try {
    doc.querySelector("#sr-watch-all").click();
    assert.ok(await until(() => doc.querySelector("#sr-ask")), "it asks first");
    assert.match(doc.querySelector("#sr-ask").textContent, new RegExp(`the ${SHREK.movies.length - 1} you haven't seen`));
    doc.querySelector("#sr-ask-no").click();
    assert.ok(await until(() => !doc.querySelector("#sr-ask")), "Cancel closes the question");
    assert.equal(doc.querySelector(".sr-hero.done"), null, "and marks nothing");

    doc.querySelector("#sr-watch-all").click();
    assert.ok(await until(() => doc.querySelector("#sr-ask-yes")));
    doc.querySelector("#sr-ask-yes").click();
    assert.ok(await until(() => doc.querySelector(".sp-card")), "the WATCHED SERIES party pops up");
    assert.match(doc.querySelector(".sp-card").textContent, /Watched series/i);
    assert.match(doc.querySelector(".sp-card").textContent, /Reviewer of Ogre Layers/);
    assert.ok(doc.querySelector(".sr-hero.done .sr-gold"), "the series gets its gold star");
    assert.ok(await until(() => /Reviewer of Ogre Layers/.test(doc.querySelector("#sr-badge")?.textContent)), "the badge shows on the series");
    await until(() => "series-shrek" in (saved.at(-1)?.badges || {}), { what: "the save with the badge in it" });
    const after = saved.at(-1);
    assert.equal(after.entries[SHREK.movies[0]].r, 5, "already-watched movies keep their stars");
    assert.equal(after.entries[SHREK.movies[1]].l, true, "a Marked movie counts as watched from your list");
    assert.ok(SHREK.movies.every((id) => after.entries[id].s === "watched"));
    assert.ok("series-shrek" in after.badges, "the badge is saved");

    // Equip it straight from the party.
    doc.querySelector("#sp-equip").click();
    assert.ok(await until(() => !doc.querySelector(".sp")), "the party closes");
    assert.ok(await until(() => doc.querySelector('#sr-badge [aria-pressed="true"]')), "and the badge is equipped");

    doc.querySelector("#sr-undo").click();
    assert.ok(await until(() => !doc.querySelector(".sr-hero.done")), "Undo un-finishes the series");
    await until(() => saved.at(-1)?.entries[SHREK.movies[1]]?.s === "want", { what: "the save after Undo" });
    const back = saved.at(-1);
    assert.equal(back.entries[SHREK.movies[1]].s, "want", "the Marked one is Marked again");
    assert.equal(back.entries[SHREK.movies[2]], undefined, "the rest are off your lists again");
    assert.ok(!("series-shrek" in back.badges), "no free badge from Mark then Undo");
    assert.ok(!(back.profile?.showcase || []).includes("series-shrek"), "and it's taken off");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: story order reorders the list, and an unknown series says so", async () => {
  const { window, doc, errors } = await page(SOME, "#series/star-wars");
  try {
    const first = () => doc.querySelector(".sr-row .sr-title").textContent;
    assert.match(first(), /Star Wars$/);
    doc.querySelector("#sr-order-story").click();
    assert.ok(await until(() => /Phantom Menace/.test(first())), "story order starts with Episode I");
    assert.equal(doc.querySelector("#sr-order-story").getAttribute("aria-pressed"), "true");
    assert.match(doc.querySelector(".sr-row .meta").textContent, /released 4th/);
    assert.equal(doc.querySelectorAll(".sr-row").length, STAR_WARS.movies.length);

    await go(window, "#series/not-a-real-series");
    assert.ok(await until(() => /don't know that series/.test(doc.querySelector("#view").textContent)));
    await go(window, "#series");
    assert.ok(await until(() => doc.querySelector(".sr-head")), "back to the list");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: Library's Series button follows Watched | Marked and opens the matching series", async () => {
  const JW = franchiseById("john-wick");
  const entries = { ...SOME, [JW.movies[0]]: { s: "want", at: 50 }, [MATRIX.movies[3]]: { s: "want", at: 60 } };
  const { window, doc, errors } = await page(entries, "#library");
  try {
    assert.ok(await until(() => doc.querySelector("#sr-open")));
    let b = doc.querySelector("#sr-open");
    assert.ok(b.classList.contains("sr-on-watched") && !b.classList.contains("sr-slide"), "starts under Watched, no slide on arrival");
    assert.equal(b.dataset.v, "watched");
    assert.equal(b.querySelector("b").textContent, "3", "Matrix and Back to the Future going, Kill Bill done");

    doc.querySelector("#lib-tab-want").click();
    assert.ok(await until(() => doc.querySelector("#sr-open.sr-on-marked")));
    b = doc.querySelector("#sr-open");
    assert.ok(b.classList.contains("sr-slide"), "switching tabs slides it across");
    assert.equal(b.dataset.v, "marked");
    assert.equal(b.querySelector("b").textContent, "2", "John Wick and The Matrix have a Marked movie");

    b.click();
    assert.ok(await until(() => doc.querySelector(".sr-head")));
    assert.equal(doc.querySelector("#sr-f-marked").getAttribute("aria-pressed"), "true");
    const shown = [...doc.querySelectorAll(".sr-tile .sr-name")].map((n) => n.textContent).sort();
    assert.deepEqual(shown, ["John Wick", "The Matrix"]);

    doc.querySelector("#sr-f-watched").click();
    assert.ok(await until(() => doc.querySelectorAll(".sr-tile").length === 3), "Watched shows started and finished series");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: Home has the Finish the series row, with no poster twice, and Library has the way in", async () => {
  // Six series on the go. The billboard may take one or two of their next movies (it shows
  // your five best picks), and those are left out of the row so nothing shows twice.
  const started = ["the-matrix", "back-to-the-future", "toy-story", "john-wick", "the-godfather", "jurassic-park"].map(franchiseById);
  const entries = watched(["inception-2010", "parasite-2019", "pulp-fiction-1994"], 4, 100);
  started.forEach((f, i) => Object.assign(entries, watched(f.movies.slice(0, 2), 4, 20000 + i * 10)));
  const next = new Map(started.map((f) => [f.movies[2], f]));
  const { window, doc, errors } = await page(entries, "#home");
  try {
    assert.ok(await until(() => doc.querySelector("#row-series")), "the row is on Home");
    const cards = [...doc.querySelectorAll("#row-series .card")];
    assert.ok(cards.length >= 2 && cards.length <= started.length);
    for (const c of cards) {
      const f = next.get(c.querySelector(".poster").dataset.open);
      assert.ok(f, "each poster is the next movie of a series you've started");
      assert.ok(c.querySelector(".cap").textContent.includes(`${f.name} · 2 of ${f.movies.length}`));
      assert.equal(c.querySelector(".sr-cap").getAttribute("href"), `#series/${f.id}`);
      assert.equal(c.querySelector(".sr-bar i").style.width, `${Math.round((2 / f.movies.length) * 100)}%`);
    }
    assert.equal(doc.querySelector("#row-series").closest(".shelf").querySelector("a.more").getAttribute("href"), "#series");
    const all = [...doc.querySelectorAll("#view .poster[data-open]")].map((p) => p.dataset.open);
    assert.equal(new Set(all).size, all.length, "no movie is on Home twice");

    await go(window, "#library");
    assert.ok(await until(() => doc.querySelector("#sr-open")));
    assert.equal(doc.querySelector("#sr-open").getAttribute("href"), "#series");
    assert.equal(doc.querySelector("#sr-open b").textContent, String(started.length), "how many series are on the go");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: a movie in a series shows its strip; other movies don't", async () => {
  const { window, doc, errors } = await page(SOME, "#series/the-matrix");
  try {
    doc.querySelector(`#sr-row-${MATRIX.movies[1]} .sr-title`).click();
    assert.ok(await until(() => doc.querySelector("#series-strip")));
    const strip = doc.querySelector("#series-strip");
    assert.match(strip.querySelector("h3").textContent, /Part 2 of 4 in The Matrix/);
    assert.match(strip.textContent, /3 of 4 watched/);
    const steps = [...strip.querySelectorAll("button.sr-step")];
    assert.deepEqual(steps.map((s) => s.dataset.open), [MATRIX.movies[0], MATRIX.movies[2]]);
    steps[1].click();
    assert.ok(await until(() => /Part 3 of 4/.test(doc.querySelector("#series-strip h3")?.textContent || "")), "After it opens the next movie");

    await go(window, "#home");
    doc.querySelector('#sheet [data-action="close"]')?.click();
    await sheetClosed(doc);
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: the first movie in a series gets the big series card, not an empty \"Before it\"", async () => {
  const { window, doc, errors } = await page(SOME, "#series/the-matrix");
  try {
    doc.querySelector(`#sr-row-${MATRIX.movies[0]} .sr-title`).click();
    assert.ok(await until(() => doc.querySelector("#series-strip")));
    const strip = doc.querySelector("#series-strip");
    assert.ok(strip.querySelector("a.sr-all"), "the series card takes the empty spot");
    assert.doesNotMatch(strip.textContent, /Before it|This is the first one/);
    assert.match(strip.querySelector(".sr-steps").firstElementChild.className, /sr-all/, "it sits on the left, where Before it would be");
    assert.equal(strip.querySelectorAll(".sr-steps > *").length, 2, "two equal cards");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});
