// "Your year at the movies" (src/logic/recap.js and the card on the Taste tab).
// The math first, then the real page with a friend whose name is attack text.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { yearRecap, recapYear, recapSeason, RECAP_MIN } from "../../src/logic/recap.js";
import { testPage, homeReady } from "../built-page.js";
import { pause, until, timeoutForFakes } from "../wait.js";

const on = (y, month, day = 15) => new Date(y, month - 1, day).getTime();
const w = (r, at) => ({ s: "watched", r, at });
const movie = (id, genres, runtime = 120) => ({ id, title: id, year: 2000, genres, runtime });
const MOVIES = new Map([
  movie("heat", ["Crime", "Thriller"], 170), movie("alien", ["Horror", "Sci-Fi"], 117), movie("up", ["Animation", "Family"], 96),
  movie("zodiac", ["Crime", "Thriller"], 157), movie("jaws", ["Thriller"], 124), movie("dune", ["Sci-Fi"], 155),
  movie("drive", ["Crime", "Drama"], 100), movie("nope", ["Horror", "Sci-Fi"], 130), movie("old", ["Drama"], 90),
].map((m) => [m.id, m]));

test("which year: this one, except January still shows the year that just ended", () => {
  assert.equal(recapYear(on(2026, 12, 10)), 2026);
  assert.equal(recapYear(on(2026, 3, 1)), 2026);
  assert.equal(recapYear(on(2027, 1, 20)), 2026);
  assert.equal(recapYear(on(2027, 2, 1)), 2027);
  assert.equal(recapSeason(on(2026, 12, 1)), true);
  assert.equal(recapSeason(on(2027, 1, 31)), true);
  assert.equal(recapSeason(on(2026, 7, 4)), false);
});

test("only this year's Watched movies count: not last year's, not Marked, not unknown movies", () => {
  const entries = {
    heat: w(5, on(2026, 2)), alien: w(4, on(2026, 12, 31)), up: w(null, on(2026, 1, 1)),
    old: w(5, on(2025, 12, 31)),            // last year
    jaws: w(4, on(2027, 1, 1)),             // next year
    dune: { s: "want", r: null, at: on(2026, 5) }, // Marked, not watched
    ghost: w(5, on(2026, 5)),               // a movie that no longer exists
  };
  const r = yearRecap({ entries, moviesById: MOVIES, year: 2026 });
  assert.equal(r.count, 3);
  assert.equal(r.ratedCount, 2);
  assert.equal(r.avg, 4.5);
  assert.equal(r.hours, Math.round((170 + 117 + 96) / 60));
  assert.equal(r.ready, false);
  assert.equal(r.needed, RECAP_MIN - 3);
});

test("top genre: most watched wins; a tie goes to the one you rated higher", () => {
  const entries = { heat: w(3, on(2026, 2)), zodiac: w(3, on(2026, 3)), jaws: w(2, on(2026, 4)), alien: w(5, on(2026, 5)), nope: w(5, on(2026, 6)), dune: w(5, on(2026, 7)) };
  // Thriller 3, Sci-Fi 3, Crime 2, Horror 2. Sci-Fi is rated higher.
  assert.deepEqual(yearRecap({ entries, moviesById: MOVIES, year: 2026 }).topGenre, { name: "Sci-Fi", count: 3 });
  delete entries.dune;
  assert.deepEqual(yearRecap({ entries, moviesById: MOVIES, year: 2026 }).topGenre, { name: "Thriller", count: 3 });
  assert.equal(yearRecap({ entries: {}, moviesById: MOVIES, year: 2026 }).topGenre, null);
});

test("highest rated: the top rating; a tie goes to the most recent, and counts the others", () => {
  const entries = { heat: w(5, on(2026, 2)), alien: w(5, on(2026, 9)), up: w(4.5, on(2026, 11)), jaws: w(null, on(2026, 12)) };
  assert.deepEqual(yearRecap({ entries, moviesById: MOVIES, year: 2026 }).highest, { id: "alien", rating: 5, tied: 2 });
  assert.equal(yearRecap({ entries: { jaws: w(null, on(2026, 12)) }, moviesById: MOVIES, year: 2026 }).highest, null);
});

test("biggest disagreement: the widest gap with any friend, on a movie YOU watched and rated", () => {
  const entries = { heat: w(5, on(2026, 2)), alien: w(4, on(2026, 3)), up: w(null, on(2026, 4)), dune: { s: "want", r: null, at: on(2026, 5) }, old: w(5, on(2025, 6)) };
  const friends = [
    { id: "sam", entries: { heat: w(3.5, 1), alien: w(4, 1), up: w(0.5, 1), dune: w(0.5, 1), nope: w(0.5, 1), old: w(0.5, 1) } },
    { id: "ava", entries: { heat: w(1, 1), alien: { s: "want", r: null, at: 1 } } },
  ];
  const r = yearRecap({ entries, moviesById: MOVIES, friends, year: 2026 });
  // Ava's 1 star on Heat (4 apart) beats Sam's 3½ (1½ apart). Never: up (I didn't rate it),
  // dune (only Marked), nope (I haven't seen it), old (last year).
  assert.deepEqual(r.disagreement, { id: "heat", friendId: "ava", mine: 5, theirs: 1, gap: 4 });
  assert.equal(r.compared, 3); // sam: heat + alien, ava: heat
});

test("no disagreement when friends are within half a star, or there's nothing to compare", () => {
  const entries = { heat: w(5, on(2026, 2)), alien: w(4, on(2026, 3)) };
  const close = yearRecap({ entries, moviesById: MOVIES, friends: [{ id: "sam", entries: { heat: w(4.5, 1), alien: w(4, 1) } }], year: 2026 });
  assert.equal(close.disagreement, null);
  assert.equal(close.compared, 2);
  const alone = yearRecap({ entries, moviesById: MOVIES, friends: [], year: 2026 });
  assert.equal(alone.disagreement, null);
  assert.equal(alone.compared, 0);
  const strangers = yearRecap({ entries, moviesById: MOVIES, friends: [{ id: "sam", entries: { nope: w(1, 1) } }], year: 2026 });
  assert.equal(strangers.compared, 0);
});

test("ready at 10 movies", () => {
  const ids = [...MOVIES.keys()];
  const entries = Object.fromEntries(ids.map((id, i) => [id, w(3, on(2026, 1 + i))]));
  assert.equal(yearRecap({ entries, moviesById: MOVIES, year: 2026 }).ready, false); // 9 movies
  const more = new Map([...MOVIES, ["ten", movie("ten", ["Drama"])]]);
  const r = yearRecap({ entries: { ...entries, ten: w(3, on(2026, 12)) }, moviesById: more, year: 2026 });
  assert.equal(r.ready, true);
  assert.equal(r.needed, 0);
});

// ---- the real page ---------------------------------------------------------
const ATTACK = '"><img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';
const YEAR_IDS = ["heat-1995", "up-2009", "alien-1979", "the-dark-knight-2008", "parasite-2019", "se7en-1995", "zodiac-2007", "jaws-1975", "dune-2021", "drive-2011", "whiplash-2014"];

// A pretend Claude database: me, and one friend whose name is attack text.
function fakeDb(myIds) {
  const at = new Date(recapYear(), 0, 15).getTime(); // inside the recap's year, whenever the test runs
  const mine = Object.fromEntries(myIds.map((id, i) => [id, { s: "watched", r: id === "heat-1995" ? 5 : 3.5, at: at + i }]));
  const rows = {
    people: [
      { id: "u_me", data: { joinedAt: 1, welcomed: true, friends: ["u_pal"], entries: mine } },
      { id: "u_pal", data: { joinedAt: 1, friends: ["u_me"], entries: {
        "heat-1995": { s: "watched", r: 1, at: 3 },
        "nope-2022": { s: "watched", r: 0.5, at: 3 }, // I haven't watched this one
      } } },
    ],
    "people/u_pal/reviews": [{ id: "nope-2022", data: { text: "SPOILER: the ending is ...", at: 5 } }],
  };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const collection = (path) => ({
    where() { return this; },
    onSnapshot(next) { timeoutForFakes(() => next(snap(rows[path] || [])), 0); return () => {}; },
    add: async () => ({}),
    doc: (id) => doc(`${path}/${id}`),
  });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const user = { id: async () => "u_me", can: async () => true, profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: ATTACK, avatarUrl: "" }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

// The recap is the Stats page's top card (NOD-476), so the page opens at #stats.
async function openTaste(myIds) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.on("error", (...a) => errors.push(a.join(" ")));
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#stats", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { window.fakeDb = fakeDb(myIds); },
  });
  await homeReady(dom.window.document, "#view section");
  return { window: dom.window, doc: dom.window.document, errors };
}

test("the page: 10+ movies shows every card with real numbers, and a friend's name stays plain text", async () => {
  const { window, doc, errors } = await openTaste(YEAR_IDS);
  // Friends' names load a moment after the page: wait for them instead of guessing a time
  // (a slow test machine can take longer than the 400ms openTaste waits).
  await until(() => doc.querySelector("#recap .recap-vs")?.textContent.includes("__pwned"), { what: "the friends' names" });
  const card = doc.querySelector("#recap");
  assert.ok(card, "the recap card should be on the Stats page");
  assert.equal(card.querySelectorAll(".recap-card").length, 4);
  assert.equal(card.querySelector(".recap-big").textContent, String(YEAR_IDS.length));
  assert.match(card.querySelector(".recap-t").textContent, new RegExp(`Your ${recapYear()} at the movies`));
  assert.ok(card.querySelector(".recap-genre .recap-word").textContent.length > 0);
  assert.ok(card.querySelector('.recap-best [data-open="heat-1995"]'), "highest rated is the 5-star movie");
  // The disagreement: Heat, me 5 stars, the friend 1 star.
  const vs = card.querySelector(".recap-vs");
  assert.ok(vs.querySelector('[data-open="heat-1995"]'));
  assert.match(vs.textContent, /★★★★★/);
  assert.match(vs.textContent, /4 stars apart/);
  // The friend's name is attack text: it shows as text and never becomes an element.
  assert.ok(vs.textContent.includes("window.__pwned"));
  assert.equal(window.__pwned, undefined);
  assert.equal(doc.querySelectorAll("img[onerror]").length, 0);
  assert.equal(doc.querySelectorAll("body script").length, 1);
  // The friends rule: nothing about the movie only the friend watched, and no review text.
  assert.ok(!card.innerHTML.includes("nope-2022"));
  assert.ok(!card.textContent.includes("SPOILER"));

  // A friend's page never shows your recap.
  window.location.hash = "#friends";
  await pause(80);
  doc.querySelector('[data-friend="u_pal"]').click();
  await pause(80);
  assert.ok(doc.querySelector(".fhead"), "the friend's page opened");
  assert.equal(doc.querySelector(".recap"), null);
  assert.deepEqual(errors, []);
  window.close();
});

test("the page: fewer than 10 movies gets Markey's 'a few more' instead of the cards", async () => {
  const { window, doc, errors } = await openTaste(YEAR_IDS.slice(0, 7));
  const card = doc.querySelector("#recap");
  assert.ok(card.classList.contains("recap-wait"));
  assert.equal(card.querySelectorAll(".recap-card").length, 0);
  assert.match(card.textContent, /You've watched 7 movies this year\. 3 more and your recap lights up\./);
  assert.ok(card.querySelector(".markey"));
  assert.deepEqual(errors, []);
  window.close();
});
