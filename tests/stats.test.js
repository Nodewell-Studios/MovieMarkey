// The Stats page: the math (src/logic/stats.js) first, then the real page (#stats) with
// added movies whose title and director are attack text.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { computeStats, statsHighlights, statsYears, STATS_MIN, GENRE_SERIES } from "../src/logic/stats.js";
import { pageTitle } from "../src/ui/chrome.js";

const on = (y, month, day = 15, hour = 12) => new Date(y, month - 1, day, hour).getTime();
const w = (r, at) => ({ s: "watched", r, at });
const movie = (id, genres, runtime, extra = {}) => ({ id, title: id, year: 2000, genres, runtime, director: "Unknown", cast: [], rating: "R", ...extra });
const MOVIES = new Map([
  movie("heat", ["Crime", "Thriller"], 170, { year: 1995, director: "Michael Mann", cast: ["Al Pacino", "Robert De Niro"] }),
  movie("collateral", ["Crime", "Thriller"], 120, { year: 2004, director: "Michael Mann", cast: ["Tom Cruise"], rating: "R" }),
  movie("alien", ["Horror", "Sci-Fi"], 117, { year: 1979, director: "Ridley Scott" }),
  movie("up", ["Animation"], 96, { year: 2009, rating: "PG", director: "Pete Docter" }),
  movie("godfather", ["Crime", "Drama"], 175, { year: 1972, director: "Francis Ford Coppola", cast: ["Al Pacino"] }),
  movie("short", ["Comedy"], 80, { year: 2020, rating: "PG-13" }),
  movie("notime", ["Drama"], 0, { year: 2021, rating: "NR" }),
].map((m) => [m.id, m]));
const NOW = on(2026, 12, 11);
const stats = (entries, opts = {}) => computeStats(entries, MOVIES, { now: NOW, ...opts });

test("totals: only Watched movies we know count, and a year only counts that year", () => {
  const entries = {
    heat: w(5, on(2026, 2)), alien: w(4, on(2026, 3)), up: w(null, on(2025, 6)),
    short: { s: "want", r: null, at: on(2026, 5) }, // Marked, not watched
    ghost: w(5, on(2026, 5)),                       // a movie that no longer exists
  };
  const all = stats(entries);
  assert.equal(all.count, 3);
  assert.equal(all.ratedCount, 2);
  assert.equal(all.avg, 4.5);
  assert.equal(all.minutes, 170 + 117 + 96);
  assert.equal(all.hours, Math.round((170 + 117 + 96) / 60));
  const y = stats(entries, { year: 2026 });
  assert.equal(y.count, 2);
  assert.equal(y.minutes, 170 + 117);
  assert.deepEqual(statsYears(entries), [2026, 2025]);
  assert.deepEqual(all.years.map((r) => [r.year, r.count]), [[2025, 1], [2026, 2]]);
});

test("nothing watched: every list is empty and nothing throws", () => {
  const s = stats({});
  assert.equal(s.count, 0);
  assert.equal(s.avg, null);
  assert.equal(s.pace, null);
  assert.deepEqual(s.genres, []);
  assert.equal(s.runtimes.longest, null);
  assert.equal(s.months.length, 12);
  assert.deepEqual(statsHighlights(s), []);
  assert.deepEqual(statsYears(undefined), []);
});

test("months: a year shows its 12 months; all time shows the last 12, ending this month", () => {
  const entries = { heat: w(5, on(2026, 2, 3)), alien: w(3, on(2026, 2, 20)), up: w(4, on(2026, 11)), godfather: w(5, on(2025, 12, 31, 23)) };
  const y = stats(entries, { year: 2026 });
  assert.deepEqual(y.months.map((m) => m.label), ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]);
  assert.deepEqual(y.months.map((m) => m.count), [0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
  assert.equal(y.months[1].minutes, 170 + 117);
  assert.equal(y.months[1].avg, 4);
  assert.equal(y.months[0].avg, null);
  assert.ok(y.months.every((m) => !m.future));
  const all = stats(entries);
  assert.equal(all.months[11].key, "2026-12");
  assert.equal(all.months[0].key, "2026-01");
  assert.equal(all.months.reduce((n, m) => n + m.count, 0), 3); // December 2025 is 13 months back
  // A year that isn't over: the months still to come are marked, so the page draws them faint.
  const early = computeStats(entries, MOVIES, { now: on(2026, 3, 1), year: 2026 });
  assert.equal(early.months[2].future, false);
  assert.equal(early.months[3].future, true);
  assert.deepEqual(all.busiestMonth, { name: "February 2026", count: 2 });
});

test("a movie with no real date counts in the totals but stays out of the time charts", () => {
  const s = stats({ heat: w(5, 2), alien: w(4, on(2026, 3)) });
  assert.equal(s.count, 2);
  assert.equal(s.datedCount, 1);
  assert.equal(s.calendar.activeDays, 1);
  assert.equal(s.weekdays.reduce((n, d) => n + d.count, 0), 1);
});

test("the calendar: a year runs January 1 to December 31, one square per day, Monday on top", () => {
  const s = stats({ heat: w(5, on(2026, 1, 1, 0)), alien: w(4, on(2026, 1, 1, 23)), up: w(4, on(2026, 12, 31, 23)) }, { year: 2026 });
  const days = s.calendar.weeks.flat().filter(Boolean);
  assert.equal(days.length, 365);
  assert.equal(s.calendar.weeks.every((col) => col.length === 7), true);
  // January 1, 2026 was a Thursday: the fourth square of the first column.
  assert.equal(s.calendar.weeks[0][3].count, 2);
  assert.equal(s.calendar.weeks[0][2], null);
  assert.equal(s.calendar.max, 2);
  assert.equal(s.calendar.activeDays, 2);
  assert.equal(s.calendar.monthMarks.length, 12);
  assert.equal(days.at(-1).count, 1);
  assert.equal(days.filter((d) => d.future).length, 20); // December 12 to 31 hadn't happened on the 11th
  assert.deepEqual({ ...s.busiestDay, date: s.busiestDay.date.getDate() }, { date: 1, count: 2 });
  // All time: 53 whole weeks ending with this one.
  const all = stats({ heat: w(5, NOW) });
  assert.equal(all.calendar.weeks.length, 53);
  assert.equal(all.calendar.weeks.flat().filter(Boolean).length, 53 * 7);
  assert.equal(all.calendar.activeDays, 1);
});

test("streaks: weeks in a row with a movie, and whether the run is still going", () => {
  // Mondays: Nov 16, 23, 30 and Dec 7, 2026. NOW is Friday Dec 11.
  const run = { heat: w(5, on(2026, 11, 17)), alien: w(4, on(2026, 11, 29)), up: w(4, on(2026, 12, 1)), short: w(3, on(2026, 12, 9)), godfather: w(5, on(2026, 6, 3)) };
  assert.deepEqual(stats(run).streak, { best: 4, current: 4 });
  // Nothing this week yet, but last week counts as still going.
  delete run.short;
  assert.deepEqual(stats(run).streak, { best: 3, current: 3 });
  // A gap of a whole week ends it.
  delete run.up;
  assert.deepEqual(stats(run).streak, { best: 2, current: 0 });
  assert.deepEqual(stats({}).streak, { best: 0, current: 0 });
});

test("weekdays are counted Monday first, in your own time zone", () => {
  // Dec 11, 2026 is a Friday; Dec 13 a Sunday.
  const s = stats({ heat: w(5, on(2026, 12, 11)), alien: w(4, on(2026, 12, 11, 23)), up: w(4, on(2026, 12, 13, 0)) });
  assert.deepEqual(s.weekdays.map((d) => d.count), [0, 0, 0, 0, 2, 0, 1]);
  assert.equal(s.weekdays[4].name, "Friday");
});

test("genres: counted per movie, and shares split a two-genre movie in half", () => {
  const s = stats({ heat: w(5, on(2026, 2)), collateral: w(4, on(2026, 2)), up: w(3, on(2026, 3)), alien: w(null, on(2026, 4)) });
  assert.deepEqual(s.genres.slice(0, 2).map((g) => [g.name, g.count]), [["Crime", 2], ["Thriller", 2]]);
  const share = Object.fromEntries(s.genres.map((g) => [g.name, g.share]));
  assert.equal(share.Crime, 0.25);
  assert.equal(share.Animation, 0.25);
  assert.equal(share.Horror, 0.125);
  assert.ok(Math.abs(s.genres.reduce((n, g) => n + g.share, 0) - 1) < 1e-9, "the shares add up to 100%");
  assert.equal(s.genres.find((g) => g.name === "Crime").avg, 4.5);
  assert.equal(s.genres.find((g) => g.name === "Horror").avg, null);
});

test("genres over time: each month's parts add up to that month's movies", () => {
  const s = stats({ heat: w(5, on(2026, 2, 2)), up: w(3, on(2026, 2, 9)), alien: w(4, on(2026, 4)) }, { year: 2026 });
  const feb = s.genreTime.periods[1];
  assert.equal(feb.total, 2);
  assert.equal(feb.parts.Crime, 0.5);
  assert.equal(feb.parts.Animation, 1);
  const added = (p) => Object.values(p.parts).reduce((n, v) => n + v, 0) + p.other;
  for (const p of s.genreTime.periods) assert.ok(Math.abs(added(p) - p.total) < 1e-9, `${p.name} adds up`);
  assert.ok(s.genreTime.keys.length <= GENRE_SERIES);
  assert.equal(s.genreTime.hasOther, false);
});

test("directors and actors: most watched first, 'Unknown' never counts as a director", () => {
  const s = stats({ heat: w(5, on(2026, 2)), collateral: w(4, on(2026, 3)), godfather: w(5, on(2026, 4)), short: w(2, on(2026, 5)), notime: w(2, on(2026, 5)) });
  assert.deepEqual({ name: s.directors[0].name, count: s.directors[0].count, avg: s.directors[0].avg }, { name: "Michael Mann", count: 2, avg: 4.5 });
  assert.ok(!s.directors.some((d) => d.name === "Unknown"));
  assert.equal(s.directorCount, 2);
  assert.deepEqual([s.actors[0].name, s.actors[0].count, s.actors[0].avg], ["Al Pacino", 2, 5]);
});

test("lengths: buckets, longest and shortest; a movie with no length saved is left out", () => {
  const s = stats({ heat: w(5, on(2026, 2)), short: w(3, on(2026, 3)), up: w(3, on(2026, 3)), collateral: w(3, on(2026, 3)), notime: w(3, on(2026, 4)) });
  assert.deepEqual(s.runtimes.buckets.map((b) => b.count), [1, 1, 0, 1, 0, 1]);
  assert.equal(s.runtimes.longest.id, "heat");
  assert.equal(s.runtimes.shortest.id, "short");
  assert.equal(s.runtimes.avg, Math.round((170 + 80 + 96 + 120) / 4));
  assert.equal(s.runtimes.median, 108);
  assert.equal(stats({ heat: w(5, 1) }).runtimes.shortest, null); // one movie: it's the longest, not also the shortest
});

test("ratings: the histogram, and kindest/toughest need 3 ratings in a genre", () => {
  const s = stats({ heat: w(5, on(2026, 2)), collateral: w(4.5, on(2026, 2)), godfather: w(0.5, on(2026, 2)), up: w(3, on(2026, 3)) });
  assert.deepEqual(s.ratings.histogram, [1, 0, 0, 0, 0, 1, 0, 0, 1, 1]);
  // Only Crime has 3 ratings, and one genre can't be both kindest and toughest.
  assert.equal(s.ratings.kindest, null);
  assert.equal(s.ratings.toughest, null);
});

test("decades oldest first, age ratings in order, and how old movies are when logged", () => {
  const s = stats({ heat: w(5, on(2026, 2)), up: w(3, on(2026, 3)), godfather: w(5, on(2026, 4)), notime: w(2, on(2026, 5)), short: w(2, on(2026, 5)) });
  assert.deepEqual(s.decades.map((d) => d.name), ["1970s", "1990s", "2000s", "2020s"]);
  assert.deepEqual(s.ages, [{ name: "PG", count: 1 }, { name: "PG-13", count: 1 }, { name: "R", count: 2 }, { name: "NR", count: 1 }]);
  assert.equal(s.movieAge, 17); // ages 54, 31, 17, 6, 5: the middle one
});

test("headlines: plain words built from the numbers, only when there's enough to say", () => {
  const entries = { heat: w(5, on(2026, 11, 17)), collateral: w(4, on(2026, 11, 24)), godfather: w(5, on(2026, 11, 24)), up: w(3, on(2026, 12, 1)), alien: w(4, on(2026, 12, 9)) };
  const heads = Object.fromEntries(statsHighlights(stats(entries)).map((h) => [h.key, h]));
  assert.equal(heads.genre.value, "Crime");
  assert.equal(heads.month.value, "November 2026");
  assert.equal(heads.director.value, "Michael Mann");
  assert.equal(heads.actor.value, "Al Pacino");
  assert.equal(heads.weekday.value, "Tuesdays");
  assert.equal(heads.streak.value, "4 weeks");
  assert.match(heads.day.note, /2 movies logged in one day/);
  for (const h of Object.values(heads)) assert.ok(h.label && h.value && typeof h.note === "string");
  // One movie: a genre, and nothing that would be a boast about a single movie.
  assert.deepEqual(statsHighlights(stats({ up: w(3, on(2026, 3)) })).map((h) => h.key), ["genre"]);
});

test("the browser tab is named Stats", () => {
  assert.equal(pageTitle({ tab: "stats" }), "Stats · MovieMarkey");
});

// ---- the real page ---------------------------------------------------------
const ATTACK = '"><img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits until something is true (instead of a fixed pause, which is what makes page tests flaky).
async function until(check, what) {
  for (let i = 0; i < 100; i += 1) {
    const v = check();
    if (v) return v;
    await wait(30);
  }
  throw new Error(`timed out waiting for ${what}`);
}
const IDS = ["heat-1995", "up-2009", "alien-1979", "the-dark-knight-2008", "inception-2010", "interstellar-2014", "se7en-1995", "fight-club-1999", "jaws-1975", "pulp-fiction-1994"];

function fakeClaude(myIds, { evil = true } = {}) {
  const year = new Date().getFullYear();
  const mine = Object.fromEntries(myIds.map((id, i) => [id, { s: "watched", r: 3 + (i % 5) / 2, at: new Date(i % 2 ? year : year - 1, 0, 5 + i, 12).getTime() }]));
  if (evil) {
    mine["evil-1"] = { s: "watched", r: 5, at: new Date(year, 0, 20, 12).getTime() };
    mine["evil-2"] = { s: "watched", r: 5, at: new Date(year, 0, 21, 12).getTime() };
  }
  const rows = {
    people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, entries: mine } }],
    movies: [
      { id: "evil-1", data: { title: ATTACK, year: 2020, genres: ["Horror"], director: ATTACK, runtime: 290, cast: [ATTACK] } },
      { id: "evil-2", data: { title: `${ATTACK} 2`, year: 2021, genres: ["Horror"], director: ATTACK, runtime: 61, cast: [ATTACK] } },
    ],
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

async function openPage(hash, myIds, opts) {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.join(" ")));
  const dom = new JSDOM(html, {
    url: `https://moviemarkey.test/#${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { window.claude = fakeClaude(myIds, opts); },
  });
  return { window: dom.window, doc: dom.window.document, errors };
}

test("the page: every chart draws, the year and Movies/Hours buttons work, attack text stays text", async () => {
  const { window, doc, errors } = await openPage("stats", IDS);
  try {
    await until(() => doc.querySelector(".stats-page .st-tiles"), "the stats page");
    const clean = (where) => {
      assert.equal(window.__pwned, undefined, `attack code ran (${where})`);
      assert.equal(doc.querySelectorAll("img[onerror], [onload], [onmouseover]").length, 0, `attack became an element (${where})`);
      assert.equal(doc.querySelectorAll("body script").length, 1, `an extra <script> was injected (${where})`);
    };
    clean("first draw");
    assert.equal(doc.querySelector(".st-tile b").textContent, "12");
    for (const id of ["st-cal", "st-months", "st-genretime", "st-genres", "st-ratings", "st-directors", "st-actors", "st-runtimes", "st-decades", "st-weekdays", "st-ages", "st-years"]) {
      assert.ok(doc.getElementById(id), `missing #${id}`);
    }
    // Taste stays lit in the tab bar, and the browser tab is named.
    assert.equal(doc.querySelector('nav [data-tab="taste"]').getAttribute("aria-current"), "page");
    assert.equal(doc.title, "Stats · MovieMarkey");
    // The attack director (2 movies) is listed as plain words, and so is the longest movie.
    assert.ok(doc.querySelector("#st-directors").textContent.includes("<img src=x"), "the director's name shows as text");
    assert.ok(doc.querySelector("#st-runtimes").textContent.includes("<script>"), "the longest movie's title shows as text");
    assert.equal(doc.querySelectorAll("#st-months .st-col").length, 12);
    assert.ok(doc.querySelectorAll("#st-cal .st-day[data-tip]").length > 300);
    assert.ok(doc.querySelector("#st-months table"), "the month chart has a table of its numbers");

    // One year only.
    const year = new Date().getFullYear();
    assert.equal(doc.querySelectorAll(".st-range .chip").length, 3);
    doc.querySelector(`[data-st-year="${year - 1}"]`).click();
    await until(() => doc.querySelector(`[data-st-year="${year - 1}"]`).classList.contains("on"), "last year to be picked");
    assert.equal(doc.querySelector(".st-tile b").textContent, "5");
    assert.equal(doc.getElementById("st-years"), null, "Year by year only shows on All time");
    assert.match(doc.querySelector("#st-cal").closest(".panel").querySelector("h3").textContent, new RegExp(`${year - 1}, day by day`));
    clean("one year");

    // Movies / Hours.
    assert.equal(doc.querySelector("#st-months h3").textContent, "Movies per month");
    doc.querySelector('[data-st-unit="hours"]').click();
    await until(() => doc.querySelector("#st-months h3").textContent === "Hours per month", "the hours chart");
    assert.equal(doc.querySelector('[data-st-unit="hours"]').getAttribute("aria-pressed"), "true");

    // Pointing at a bar shows its label, as text.
    const bar = doc.querySelector("#st-months .st-col[data-tip]");
    bar.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
    const tipBox = doc.getElementById("st-tip");
    assert.equal(tipBox.hidden, false);
    assert.equal(tipBox.textContent, bar.dataset.tip);
    assert.equal(tipBox.children.length, 0);

    // A director's name is a shortcut into the Library.
    doc.querySelector('[data-st-year="all"]').click();
    await until(() => doc.getElementById("st-years"), "all time again");
    doc.querySelector("#st-directors [data-libgo]").click();
    await until(() => window.location.hash === "#library" && doc.querySelector("#lib-q"), "the Library");
    clean("library");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("the page: Taste links to Stats, and too few movies gets Markey instead of empty charts", async () => {
  const few = await openPage("stats", IDS.slice(0, STATS_MIN - 1), { evil: false });
  try {
    await until(() => few.doc.querySelector(".stats-page"), "the stats page");
    assert.equal(few.doc.querySelector(".st-grid"), null);
    assert.match(few.doc.querySelector(".stats-page").textContent, /1 more movie/);
    few.window.location.hash = "#taste";
    await until(() => few.doc.querySelector(".taste-page"), "the Taste tab");
    assert.ok(few.doc.querySelector('.taste-page a.ft[href="#stats"]'), "the Stats tile is always on Taste");
    assert.equal(few.doc.querySelector(".st-promo"), null, "the big Stats card waits until there's something to chart");
    assert.deepEqual(few.errors, []);
  } finally { few.window.close(); }

  const many = await openPage("taste", IDS, { evil: false });
  try {
    await until(() => many.doc.querySelector(".taste-page .st-promo"), "the Stats card on Taste");
    many.doc.querySelector(".st-promo").click();
    many.window.location.hash = "#stats"; // jsdom doesn't follow links on click
    await until(() => many.doc.querySelector(".stats-page .st-grid"), "the stats page");
    assert.deepEqual(many.errors, []);
  } finally { many.window.close(); }
});
