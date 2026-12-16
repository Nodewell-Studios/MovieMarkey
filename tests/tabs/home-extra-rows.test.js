// Home, round 2 (NOD-424): the seven new rows (logic/for-you/home-extra.js), and the new buttons
// tested in the real built page (dist/site/index.html): Shuffle, row notes, See all on a genre
// row, the billboard's pause button, "Next:" and number keys, Home/End along a row, the
// Seen it button on posters, and Home's last section.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { actorRow, pickRows, watchedRows, lockedRows, shuffledPicks, freshGenre, BIG_ONES, EPIC_FROM } from "../../src/logic/for-you/home-extra.js";
import { testPage } from "../built-page.js";
import { until, pause } from "../wait.js";

const NOW = Date.UTC(2026, 11, 11);
const DAY = 86400000;

// 60 made-up movies, best guess first. Every 3rd is a Western, every 4th is long, the
// first 12 are from this year, and "Star A" is in every 5th.
const movie = (i) => ({
  id: `m${i}`, title: `Movie ${i}`, year: i < 12 ? 2026 : 1990, runtime: i % 4 === 0 ? 170 : 110,
  genres: i % 3 === 0 ? ["Western"] : ["Drama"], director: `Director ${i}`, cast: i % 5 === 0 ? ["Star A", "Extra"] : [`Actor ${i}`],
});
const ranked = Array.from({ length: 60 }, (_, i) => ({ movie: movie(i), score: 4.5 - i * 0.02, reasons: [] }));
const fame = new Map(ranked.map((r, i) => [r.movie.id, i < 30 ? i * 10 : 5000 + i]));
const taste = { actors: [{ name: "Star A", avg: 4.5, count: 2 }], genres: [{ name: "Drama", count: 9 }, { name: "Western", count: 1 }] };

test("actor row: only actors you rate 4+, at most 4 movies each, skips used movies", () => {
  assert.equal(actorRow({ actors: [{ name: "Star A", avg: 3.5 }], ranked }), null, "3.5 stars isn't love");
  assert.equal(actorRow({ actors: taste.actors, ranked }), null, "one actor gives 4 movies: too few for a row");
  const used = new Set(["m0"]);
  const row = actorRow({ actors: taste.actors, ranked, used, min: 3 });
  assert.equal(row.items.length, 4);
  assert.ok(row.items.every((r) => r.actor === "Star A" && r.movie.cast.includes("Star A")));
  assert.ok(!row.items.some((r) => r.movie.id === "m0"), "a movie already on the page is skipped");
  assert.ok(used.has(row.items[0].movie.id), "its movies are marked as shown");
});

test("actor row: cartoon voices don't count", () => {
  const toons = ranked.map((r) => ({ ...r, movie: { ...r.movie, genres: ["Animation"] } }));
  assert.equal(actorRow({ actors: taste.actors, ranked: toons, min: 1 }), null);
});

test("pick rows: recent, big ones, epics and something different, with no movie twice", () => {
  const rows = pickRows({ ranked, taste, fame, now: NOW });
  const keys = rows.map((r) => r.key);
  assert.deepEqual(keys, ["recent", "big", "epic", "fresh"]);
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.ok(by.recent.items.every((r) => r.movie.year >= 2024));
  assert.ok(by.big.items.every((r) => fame.get(r.movie.id) < BIG_ONES));
  assert.ok(by.epic.items.every((r) => r.movie.runtime >= EPIC_FROM));
  assert.equal(by.fresh.title, "Something different: Western");
  assert.ok(by.fresh.items.every((r) => r.movie.genres.includes("Western")));
  const ids = rows.flatMap((r) => r.items.map((x) => x.movie.id));
  assert.equal(new Set(ids).size, ids.length, "no movie is in two rows");
  assert.ok(rows.every((r) => r.items.length >= 6 && r.items.length <= 14));
});

test("something different: never a genre you know well or said you skip", () => {
  const counts = new Map([["Drama", 9], ["Western", 1]]);
  assert.equal(freshGenre({ ranked, counts }).genre, "Western");
  assert.equal(freshGenre({ ranked, counts, skip: ["Western"] }), null);
  assert.equal(freshGenre({ ranked, counts: new Map([["Drama", 9], ["Western", 2]]) }), null);
});

test("watched rows: rate these (3+) and worth a rewatch (4+, over a year old)", () => {
  const byId = new Map(ranked.map((r) => [r.movie.id, r.movie]));
  const entries = {
    m1: { s: "watched", at: NOW - 5 * DAY }, m2: { s: "watched", at: NOW - 2 * DAY }, m3: { s: "watched", at: NOW - 9 * DAY },
    m4: { s: "watched", r: 5, at: NOW - 400 * DAY }, m5: { s: "watched", r: 4.5, at: NOW - 500 * DAY },
    m6: { s: "watched", r: 5, at: NOW - 800 * DAY }, m7: { s: "watched", r: 5, at: NOW - 366 * DAY },
    m8: { s: "watched", r: 5, at: NOW - 30 * DAY }, m9: { s: "watched", r: 4, at: NOW - 900 * DAY }, m10: { s: "want", at: NOW },
  };
  const rows = watchedRows({ entries, byId, now: NOW });
  assert.deepEqual(rows.map((r) => r.key), ["unrated", "rewatch"]);
  assert.deepEqual(rows[0].items.map((x) => x.movie.id), ["m2", "m1", "m3"], "newest first");
  assert.deepEqual(rows[1].items.map((x) => x.movie.id).sort(), ["m4", "m5", "m6", "m7"], "not last month's, not 4 stars");
  delete entries.m3;
  delete entries.m7;
  assert.deepEqual(watchedRows({ entries, byId, now: NOW }), [], "too few for either row");
});

test("locked rows: at most two tips, only for rows you don't have", () => {
  const all = lockedRows({ has: new Set(), friendCount: 0, shared: true });
  assert.equal(all.length, 2);
  assert.equal(all[0].row, "From directors you love");
  const some = lockedRows({ has: new Set(["directors", "actors", "decade"]), friendCount: 2, shared: true });
  assert.deepEqual(some.map((t) => t.row), ["Worth a rewatch"]);
  assert.deepEqual(lockedRows({ has: new Set(["directors", "actors", "decade", "rewatch"]), friendCount: 1, shared: true }), []);
  assert.ok(!lockedRows({ has: new Set(["directors", "actors"]), shared: false }).some((t) => /friend/i.test(t.row)), "no friends tip when saving on this device only");
});

test("shuffle: each batch is the next 14 picks, minus movies shown in other rows", () => {
  const pickAll = (n) => ranked.slice(0, n);
  const one = shuffledPicks({ pickAll, page: 1 });
  assert.deepEqual(one.map((r) => r.movie.id), ranked.slice(19, 33).map((r) => r.movie.id));
  const two = shuffledPicks({ pickAll, page: 1, taken: new Set(["m19", "m20"]) });
  assert.equal(two.length, 14);
  assert.equal(two[0].movie.id, "m21");
  // When the rows below have taken nearly everything close by, it looks further down the list.
  const most = new Set(ranked.slice(19, 50).map((r) => r.movie.id));
  assert.deepEqual(shuffledPicks({ pickAll, page: 1, per: 3, taken: most }).map((r) => r.movie.id), ["m8", "m9", "m10"]);
  assert.deepEqual(shuffledPicks({ pickAll, page: 2, per: 3, taken: most }).map((r) => r.movie.id), ["m11", "m12", "m13"]);
});

// ---- the real page ------------------------------------------------------------------------
const RATED = { "inception-2010": 5, "the-dark-knight-2008": 5, "the-prestige-2006": 4.5, "heat-1995": 4.5, "alien-1979": 5, "the-matrix-1999": 5 };
async function page() {
  const html = await testPage();
  const errors = [];
  const clocks = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const old = Date.now() - 500 * DAY;
      const entries = Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: old + i }]));
      for (const id of ["jaws-1975", "goodfellas-1990", "fargo-1996"]) entries[id] = { s: "watched", at: Date.now() - DAY };
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, entries } }));
      window.setInterval = (fn, ms) => { clocks.push({ fn, ms }); return 0; };
      window.scrollTo = () => {};
    },
  });
  const doc = dom.window.document;
  // The movies come in their own file, read a stretch at a time (data/movies-file.js), so wait
  // for Home itself instead of a fixed time: a busy GitHub runner can take a few seconds.
  await until(() => doc.querySelector("#view .bb-slide .hero-t, #view [data-home=genre]"), { timeout: 15000, what: "Home's billboard" });
  await pause(100);
  const key = (el, k) => el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  return {
    window: dom.window, doc, errors, key,
    showing: () => [...doc.querySelectorAll(".bb-slide")].findIndex((s) => s.classList.contains("on")),
    pass: (seconds) => { for (const c of clocks) for (let t = 0; t < seconds * 1000; t += c.ms) c.fn(); },
    ids: (row) => [...doc.querySelectorAll(`#${row} .poster`)].map((p) => p.dataset.open),
  };
}

test("Home: new rows show, each with a note, and no movie is on the page twice", async () => {
  const { doc, errors, window } = await page();
  for (const id of ["row-recent", "row-big", "row-epic", "row-fresh", "row-unrated", "row-rewatch"]) assert.ok(doc.getElementById(id), `${id} is on Home`);
  assert.match(doc.querySelector("#row-rewatch-h").parentElement.nextElementSibling.textContent, /over a year ago/);
  assert.match(doc.querySelector("#row-recs-h").parentElement.nextElementSibling.textContent, /your 6 ratings/);
  assert.match(doc.querySelector("#row-because-0-h").parentElement.nextElementSibling.textContent, /You gave it ★/);
  assert.equal(doc.querySelectorAll("#row-unrated .poster").length, 3);
  assert.equal(doc.querySelector("#row-unrated .qa"), null, "no Mark it / Not interested on movies you've watched");
  const picks = [...doc.querySelectorAll(".shelf:not(#x) .row")].filter((r) => !["row-unrated", "row-rewatch"].includes(r.id))
    .flatMap((r) => [...r.querySelectorAll(".poster")].map((p) => p.dataset.open));
  assert.equal(new Set(picks).size, picks.length, "no pick repeats down the page");
  assert.match(doc.querySelector(".home-end").textContent, /I went through [\d,]+ movies/);
  assert.ok(doc.querySelector("#row-recs .qa [data-open]"), "posters have a Seen it button");
  assert.deepEqual(errors, []);
  window.close();
});

test("Home: Shuffle shows different picks and comes back round to the best", async () => {
  const { doc, ids, errors, window } = await page();
  const first = ids("row-recs");
  const lower = new Set([...doc.querySelectorAll(".shelf .row:not(#row-recs) .poster")].map((p) => p.dataset.open));
  doc.querySelector('[data-home="shuffle"]').click();
  await pause(60); // the page redraws on the next frame
  const second = ids("row-recs");
  assert.equal(second.length, 14);
  assert.ok(!second.some((id) => first.includes(id)), "a whole new batch");
  assert.ok(!second.some((id) => lower.has(id)), "none that are already in a row below");
  assert.match(doc.querySelector("#row-recs-h").textContent, /More picks for you/);
  for (let i = 0; i < 3; i++) { doc.querySelector('[data-home="shuffle"]').click(); await pause(60); }
  assert.deepEqual(ids("row-recs"), first, "after the last batch, the best picks again");
  assert.deepEqual(errors, []);
  window.close();
});

test("Home: See all on a genre row opens Search with that genre picked", async () => {
  const { doc, errors, window } = await page();
  const link = doc.querySelector('[data-home="genre"]');
  assert.ok(link, "genre rows have a See all link");
  const genre = link.dataset.genre;
  link.click();
  await pause(60);
  assert.equal(window.location.hash, "#search");
  assert.ok(doc.querySelector(`[data-fremove], [data-fgenre="${genre}"].on, .chip.on`), "the genre filter is on");
  assert.ok(doc.body.textContent.includes(genre));
  assert.deepEqual(errors, []);
  window.close();
});

test("billboard: pause stops it, Next names the coming pick, number keys jump", async () => {
  const { doc, key, showing, pass, errors, window } = await page();
  const title = (i) => doc.querySelectorAll(".bb-slide .hero-t")[i].textContent;
  assert.equal(doc.querySelector(".bb-next b").textContent, title(1));
  const pauseButton = doc.querySelector("[data-bbpause]");
  pauseButton.click();
  assert.equal(pauseButton.getAttribute("aria-pressed"), "true");
  pass(30);
  assert.equal(showing(), 0, "paused: half a minute later it's still on the first pick");
  doc.querySelector('[data-bbstep="1"]').click();
  assert.equal(showing(), 1, "the arrows still work while paused");
  assert.equal(doc.querySelector(".bb-next b").textContent, title(2));
  pauseButton.click();
  pass(9);
  assert.equal(showing(), 2, "playing again: it moves on");
  const info = doc.querySelector(".bb-slide.on .hero-t-go");
  info.focus();
  key(info, "4");
  assert.equal(showing(), 3);
  assert.ok(doc.activeElement.closest(".bb-slide.on"), "the keyboard followed");
  key(doc.activeElement, "9");
  assert.equal(showing(), 3, "there is no 9th pick");
  assert.deepEqual(errors, []);
  window.close();
});

test("rows: Home and End jump to the first and last poster", async () => {
  const { doc, key, window } = await page();
  const posters = [...doc.querySelectorAll("#row-recs .poster")];
  posters[3].focus();
  key(posters[3], "End");
  assert.equal(doc.activeElement, posters.at(-1));
  key(posters.at(-1), "Home");
  assert.equal(doc.activeElement, posters[0]);
  window.close();
});
