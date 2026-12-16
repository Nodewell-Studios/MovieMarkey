// Import from Letterboxd: reading the file, matching titles, planning the changes
// (src/logic/letterboxd.js, src/logic/letterboxd-match.js, src/logic/unzip.js), saving (store), then the real page.
import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../../src/data/movies.js";
import { parseCsv, readExport, fileKind, skipByName, cleanReview, dayToTime, planImport, missingText, MAX_ENTRIES } from "../../src/logic/letterboxd.js";
import { matchFilm, matchFilms, buildIndex } from "../../src/logic/letterboxd-match.js";
import { readZip, looksLikeZip } from "../../src/logic/unzip.js";
import { validateEntries } from "../../src/logic/validate.js";
import { createStore } from "../../src/store/store.js";
import { privacyView } from "../../src/ui/settings/privacy.js";
import { testPage } from "../built-page.js";
import { pause, until, timeoutForFakes } from "../wait.js";

const ATTACK = `<img src=x onerror="window.__pwned=1">`;

// A small Letterboxd export, written the way Letterboxd writes it.
const FILES = {
  "watched.csv": `Date,Name,Year,Letterboxd URI
2023-01-05,Heat,1995,https://boxd.it/2bg8
2023-01-06,"Monsters, Inc.",2001,https://boxd.it/2a1m
2023-01-07,Alien,1979,https://boxd.it/2awY
2023-01-08,Up,2009,https://boxd.it/1Zdo
2023-01-09,Some Tiny Short Nobody Has,2019,https://boxd.it/zzzz
2023-01-10,The Godfather,1972,https://boxd.it/2aQc
`,
  "ratings.csv": `Date,Name,Year,Letterboxd URI,Rating
2023-01-05,Heat,1995,https://boxd.it/2bg8,4.5
2023-01-06,"Monsters, Inc.",2001,https://boxd.it/2a1m,4
2023-01-07,Alien,1979,https://boxd.it/2awY,5
`,
  "diary.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date
2024-06-02,Heat,1995,https://boxd.it/d1,4,,,2024-06-01
2025-02-11,Heat,1995,https://boxd.it/d2,5,Yes,"cinema, 35mm",2025-02-10
`,
  "reviews.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
2024-06-02,Heat,1995,https://boxd.it/r1,4,,"The diner scene. <i>Wow</i>.
Second line, with a ""quote"" and a comma.",,2024-06-01
2023-01-07,Alien,1979,https://boxd.it/r2,5,,${ATTACK} scary,,2023-01-07
`,
  "watchlist.csv": `Date,Name,Year,Letterboxd URI
2025-03-01,Inception,2010,https://boxd.it/1skk
2025-03-02,Heat,1995,https://boxd.it/2bg8
2025-03-03,Not A Real Film At All,2031,https://boxd.it/yyyy
`,
  "profile.csv": `Date Joined,Username,Given Name,Family Name,Email Address,Location,Website,Bio,Pronoun,Favorite Films
2020-01-01,secretuser,Sam,Private,sam@private.example,Nowhere,,my bio,,
`,
  "comments.csv": `Date,Content,Comment\n2024-01-01,x,private comment\n`,
  "likes/films.csv": `Date,Name,Year,Letterboxd URI\n2024-01-01,Jaws,1975,https://boxd.it/x\n`,
  "deleted/diary.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-01-01,Jaws,1975,https://boxd.it/x,1,,,2024-01-01\n`,
  "lists/best-ever.csv": `Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-01,Best,,https://boxd.it/l,\n\nPosition,Name,Year,URL,Description\n1,Jaws,1975,https://boxd.it/x,\n`,
};
const asFiles = (names = Object.keys(FILES)) => names.map((name) => ({ name, text: FILES[name] }));

// ---- the spreadsheet reader ----
test("csv: commas, quotes and line breaks inside quotes stay in their cell", () => {
  const rows = parseCsv(`\uFEFFa,b,c\r\n1,"two, with comma","say ""hi""\nnext line"\r\n,,\n4,5,6`);
  assert.deepEqual(rows, [["a", "b", "c"], ["1", "two, with comma", 'say "hi"\nnext line'], ["", "", ""], ["4", "5", "6"]]);
  assert.deepEqual(parseCsv(""), []);
  assert.deepEqual(parseCsv(null), []);
});

test("which file is which: by name, then by columns; personal files are never read", () => {
  assert.equal(fileKind("watched.csv"), "watched");
  assert.equal(fileKind("letterboxd-sam-2026/ratings.csv"), "ratings");
  assert.equal(fileKind("watchlist (1).csv"), "watchlist");
  assert.equal(fileKind("my-export.csv", ["Date", "Name", "Year", "Letterboxd URI", "Rating"]), "ratings");
  assert.equal(fileKind("x.csv", ["Date", "Name", "Year", "Letterboxd URI", "Rating", "Rewatch", "Tags", "Watched Date"]), "diary");
  assert.equal(fileKind("x.csv", ["Date", "Name", "Year", "Letterboxd URI"]), "", "can't tell watched from watchlist: left alone");
  for (const no of ["profile.csv", "comments.csv", "likes/films.csv", "deleted/diary.csv", "orphaned/watched.csv", "lists/watched.csv", "__MACOSX/watched.csv", "notes.txt", ".watched.csv"]) {
    assert.equal(fileKind(no), "", no);
    assert.equal(skipByName(no), true, no);
  }
});

test("dates and review text are cleaned", () => {
  assert.equal(new Date(dayToTime("2024-03-15")).toISOString(), "2024-03-15T12:00:00.000Z");
  assert.equal(dayToTime("soon"), 0);
  assert.equal(dayToTime("0001-01-01"), 0);
  assert.equal(cleanReview("Loved it.<br>So <b>good</b> &amp; I &lt;3 it <3"), "Loved it.\nSo good & I <3 it <3");
  assert.equal(cleanReview(`<script>alert(1)</script>hi`), "alert(1)hi");
  assert.equal(cleanReview("x".repeat(9000)).length, 4000);
});

test("reading an export: one record per film, joined across the files", () => {
  const out = readExport(asFiles());
  const film = (name) => out.films.find((f) => f.name === name);
  assert.deepEqual(out.used.map((u) => u.kind).sort(), ["diary", "ratings", "reviews", "watched", "watchlist"]);
  assert.deepEqual(out.skipped.sort(), ["comments.csv", "deleted/diary.csv", "likes/films.csv", "lists/best-ever.csv", "profile.csv"]);
  assert.equal(JSON.stringify(out).includes("sam@private.example"), false, "nothing from profile.csv gets in");
  assert.equal(JSON.stringify(out).includes("Jaws"), false, "likes, lists and deleted entries are left out");

  const heat = film("Heat");
  assert.equal(heat.watched, true);
  assert.equal(heat.rating, 4.5, "ratings.csv is today's rating; older diary ratings don't replace it");
  assert.equal(new Date(heat.at).toISOString().slice(0, 10), "2025-02-10", "the latest day it was watched");
  assert.equal(heat.rewatches, 1);
  assert.equal(heat.watchlist, true);
  assert.equal(heat.review.text, 'The diner scene. Wow.\nSecond line, with a "quote" and a comma.');
  assert.equal(film("Monsters, Inc.").year, 2001, "a comma in the title doesn't shift the columns");
  assert.equal(film("Up").rating, null);
  assert.equal(film("Inception").watched, false);
  assert.deepEqual(out.counts, { films: 8, watched: 6, rated: 3, reviews: 2, watchlist: 2 });
});

test("reading an export: no ratings.csv? The newest diary rating is used", () => {
  const out = readExport(asFiles(["diary.csv"]));
  assert.equal(out.films[0].rating, 5);
  assert.equal(out.films[0].watched, true);
});

test("reading an export: junk in, nothing out, no crash", () => {
  for (const junk of [null, [], [{ name: "watched.csv", text: "" }], [{ name: "watched.csv", text: "not,a,letterboxd\n1,2,3" }], [{ name: "ratings.csv",
    text: "Date,Name,Year,Letterboxd URI,Rating\n,,,," }], [{}]]) {
    assert.equal(readExport(junk).counts.films, 0);
  }
  const odd = readExport([{ name: "ratings.csv", text: `Date,Name,Year,Letterboxd URI,Rating\n2024-01-01,Heat,1995,x,11\n2024-01-01,Up,abcd,x,0.25\n` }]);
  assert.deepEqual(odd.films.map((f) => [f.rating, f.year]), [[null, 1995], [null, null]], "ratings off the 0.5 to 5 scale are dropped");
});

// ---- matching ----
test("matching: title and year, however the title is spelled", () => {
  const index = buildIndex(CATALOG);
  const id = (name, year) => matchFilm({ name, year }, index)?.movie.id;
  const how = (name, year) => matchFilm({ name, year }, index)?.how;
  assert.equal(id("Heat", 1995), "heat-1995");
  assert.equal(id("heat", 1995), "heat-1995");
  assert.equal(id("Monsters, Inc.", 2001), "monsters-inc-2001");
  assert.equal(id("Godfather", 1972), "the-godfather-1972", "a missing The");
  assert.equal(id("The Godfather: Part II", 1974), "the-godfather-part-ii-1974", "punctuation doesn't matter");
  assert.equal(id("The Godfather Part 2", 1974), "the-godfather-part-ii-1974", "2 and II are the same");
  assert.equal(how("Heat", 1995), "exact");
  assert.equal(id("Heat", 1996), "heat-1995", "a year off still finds it...");
  assert.equal(how("Heat", 1996), "close", "...but as a close match to double-check");
  assert.equal(id("Heat", 1986), undefined, "a different decade is a different film");
  assert.equal(id("Definitely Not In The Catalog", 2001), undefined);
  assert.equal(id("", 1995), undefined);
});

test("matching: same title, different years never cross over", () => {
  const dunes = CATALOG.filter((m) => m.title === "Dune");
  if (dunes.length < 2) return; // the catalog has only one Dune: nothing to mix up
  const index = buildIndex(CATALOG);
  for (const d of dunes) assert.equal(matchFilm({ name: "Dune", year: d.year }, index).movie.id, d.id);
});

test("matching: a subtitle only one side has is a close match, and only when it's the one candidate", () => {
  const movies = [
    { id: "borat-2006", title: "Borat: Cultural Learnings of America", year: 2006, genres: ["Comedy"] },
    { id: "mad-max-2-1981", title: "Mad Max 2", year: 1981, genres: ["Action"] },
    { id: "twin-a-2000", title: "Twins: Part A", year: 2000, genres: ["Drama"] },
    { id: "twin-b-2000", title: "Twins: Part B", year: 2000, genres: ["Drama"] },
    { id: "only-one", title: "Only One", year: null, genres: ["Drama"] },
  ];
  const index = buildIndex(movies);
  assert.deepEqual(matchFilm({ name: "Borat", year: 2006 }, index), { movie: movies[0], how: "close" });
  assert.equal(matchFilm({ name: "Mad Max 2: The Road Warrior", year: 1981 }, index).movie.id, "mad-max-2-1981");
  assert.equal(matchFilm({ name: "Twins", year: 2000 }, index), null, "two candidates: don't guess");
  assert.equal(matchFilm({ name: "Mad", year: 1981 }, index), null, "a word that starts the title isn't a subtitle");
  assert.equal(matchFilm({ name: "Only One", year: null }, index).how, "close", "no year, one movie with that title");
});

test("matching a whole export: found, close and missing", () => {
  const out = readExport(asFiles());
  const m = matchFilms(out.films, CATALOG);
  assert.equal(m.matched.length, 6);
  assert.deepEqual(m.missing.map((f) => f.name), ["Some Tiny Short Nobody Has", "Not A Real Film At All"], "watched misses first");
  assert.equal(missingText(m.missing), "Some Tiny Short Nobody Has (2019)\nNot A Real Film At All (2031)");
  // Two rows that land on the same movie become one.
  const twice = matchFilms([{ key: "a", name: "Heat", year: 1996 }, { key: "b", name: "Heat", year: 1995 }], CATALOG);
  assert.equal(twice.matched.length, 1);
  assert.equal(twice.matched[0].how, "exact");
});

// ---- the plan ----
const plan = (entries = {}, reviews = {}, extra = {}) => {
  const out = readExport(asFiles());
  return planImport({ matched: matchFilms(out.films, CATALOG).matched, entries, reviews, now: 999, ...extra });
};

test("plan: an empty Library gets everything, with ratings, dates and reviews", () => {
  const p = plan();
  assert.deepEqual(p.entries["heat-1995"], { s: "watched", r: 4.5, at: dayToTime("2025-02-10") });
  assert.deepEqual(p.entries["up-2009"], { s: "watched", r: null, at: dayToTime("2023-01-08") });
  assert.deepEqual(p.entries["inception-2010"], { s: "want", r: null, at: dayToTime("2025-03-01") });
  assert.deepEqual(p.counts, { watched: 5, ratings: 3, marked: 1, moved: 0, filled: 0, kept: 0, reviews: 2, cut: 0 });
  assert.equal(p.total, 6);
  assert.deepEqual(p.addReviews.map((r) => r.movieId).sort(), ["alien-1979", "heat-1995"]);
  assert.equal(p.changed[0], "alien-1979", "best rated first");
  // Everything it makes passes the same checkpoint friends' data goes through.
  assert.deepEqual({ ...validateEntries(p.entries) }, p.entries);
});

test("plan: what you've done here always wins; the import only fills gaps", () => {
  const mine = {
    "heat-1995": { s: "watched", r: 2, at: 5 },           // rated here: kept, even though Letterboxd says 4.5
    "alien-1979": { s: "watched", r: null, at: 6 },       // watched here, no stars: gets the 5
    "monsters-inc-2001": { s: "want", r: null, at: 7 },   // Marked here, watched there: becomes Watched
    "inception-2010": { s: "watched", r: 3, at: 8 },      // watched here, on the watchlist there: kept
    "jaws-1975": { s: "watched", r: 4, at: 9 },           // not in the file at all: untouched
  };
  const p = plan(mine, { "heat-1995": { text: "my own words", at: 1 } });
  assert.deepEqual(p.entries["heat-1995"], mine["heat-1995"]);
  assert.deepEqual(p.entries["alien-1979"], { s: "watched", r: 5, at: 6 }, "the rating is filled in, the date stays");
  assert.deepEqual(p.entries["monsters-inc-2001"], { s: "watched", r: 4, at: dayToTime("2023-01-06"), l: true });
  assert.deepEqual(p.entries["inception-2010"], mine["inception-2010"]);
  assert.deepEqual(p.entries["jaws-1975"], mine["jaws-1975"]);
  assert.deepEqual(p.counts, { watched: 2, ratings: 2, marked: 0, moved: 1, filled: 1, kept: 2, reviews: 1, cut: 0 });
  assert.deepEqual(p.addReviews.map((r) => r.movieId), ["alien-1979"], "the review you wrote here isn't replaced");
  assert.equal(mine["alien-1979"].r, null, "the plan changes nothing by itself");
  // Run it again on its own result: nothing left to do.
  const again = planImport({ matched: matchFilms(readExport(asFiles()).films, CATALOG).matched, entries: p.entries, reviews: { "heat-1995": {}, "alien-1979": {} } });
  assert.equal(again.nothing, true);
  assert.equal(again.total, 0);
});

test("plan: the switches, and unticking one film", () => {
  assert.deepEqual(Object.keys(plan({}, {}, { options: { watched: false } }).entries), ["inception-2010"]);
  assert.equal(plan({}, {}, { options: { watched: false } }).addReviews.length, 0, "no reviews without the movies they're for");
  assert.equal(plan({}, {}, { options: { watchlist: false } }).entries["inception-2010"], undefined);
  assert.equal(plan({}, {}, { options: { reviews: false } }).addReviews.length, 0);
  const p = plan({}, {}, { skip: new Set(["heat|1995"]) });
  assert.equal(p.entries["heat-1995"], undefined);
  assert.equal(p.total, 5);
});

test("plan: a Library holds 5,000 movies, and the import stops there", () => {
  const full = Object.fromEntries(Array.from({ length: MAX_ENTRIES - 2 }, (_, i) => [`filler-${i}`, { s: "watched", r: null, at: 1 }]));
  const p = plan(full);
  assert.equal(Object.keys(p.entries).length, MAX_ENTRIES);
  assert.equal(p.counts.cut, 4);
});

// ---- the zip ----
// Builds a zip the usual way (deflate), like the one Letterboxd sends.
function makeZip(files, { store = false } = {}) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameB = Buffer.from(name);
    const raw = Buffer.from(text);
    const data = store ? raw : deflateRawSync(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(store ? 0 : 8, 8);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(nameB.length, 26);
    local.push(head, nameB, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(store ? 0 : 8, 10);
    dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(nameB.length, 28); dir.writeUInt32LE(offset, 42);
    central.push(dir, nameB);
    offset += 30 + nameB.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, ...central, end]));
}

test("zip: opens only the files asked for, squeezed or not", async () => {
  for (const store of [false, true]) {
    const zip = makeZip(FILES, { store });
    assert.equal(looksLikeZip(zip), true);
    const opened = [];
    const files = await readZip(zip, (name) => { opened.push(name); return Boolean(fileKind(name)); });
    assert.equal(opened.length, Object.keys(FILES).length, "every name is asked about");
    assert.deepEqual(files.map((f) => f.name).sort(), ["diary.csv", "ratings.csv", "reviews.csv", "watched.csv", "watchlist.csv"]);
    assert.equal(files.find((f) => f.name === "reviews.csv").text, FILES["reviews.csv"]);
    assert.equal(files.some((f) => f.text.includes("sam@private.example")), false, "profile.csv is never opened");
    assert.deepEqual(readExport(files).counts, readExport(asFiles()).counts);
  }
});

test("zip: a file that isn't a zip, or a broken one, is refused without a crash", async () => {
  assert.equal(looksLikeZip(new Uint8Array([1, 2, 3, 4])), false);
  await assert.rejects(readZip(new Uint8Array(100)), /not a zip/);
  const zip = makeZip({ "watched.csv": FILES["watched.csv"] });
  const cut = zip.slice(0, zip.length - 30);
  await assert.rejects(readZip(cut), /not a zip/);
  // A table of contents that points past the end of the file: skipped, not read.
  const bad = makeZip({ "watched.csv": FILES["watched.csv"] });
  new DataView(bad.buffer).setUint32(bad.length - 22 - 46 - "watched.csv".length + 42, 0xfffffff0, true);
  assert.deepEqual(await readZip(bad), []);
});

// ---- saving ----
function fakeAdapter({ failAfter = Infinity } = {}) {
  const saved = { me: null, reviews: {} };
  let n = 0;
  return {
    saved,
    kind: "shared",
    connect: async () => ({ meId: "u_me", canWrite: true }),
    watchPeople: (fn) => timeoutForFakes(() => fn([{ id: "u_me", data: { joinedAt: 1, entries: { "up-2009": { s: "watched", r: 3, at: 2 } } } }], { confirmed: true }), 0),
    watchReviews: (id, fn) => timeoutForFakes(() => fn([]), 0),
    watchSentTo: () => {},
    watchMovies: () => {},
    names: async () => ({}),
    saveMe: async (id, me) => { saved.me = me; },
    saveReview: async (id, movieId, review) => {
      n += 1;
      if (n > failAfter) throw { code: "unavailable" };
      if (review) saved.reviews[movieId] = review; else delete saved.reviews[movieId];
    },
  };
}

test("store: reviews are saved one by one with progress, never over one you wrote, never for an unwatched movie", async () => {
  const adapter = fakeAdapter();
  const store = createStore(async () => adapter);
  await store.start();
  await pause(20);
  const p = plan(store.state.me.entries);
  assert.equal(store.patchMe({ entries: p.entries }), true);
  await store.setReview("alien-1979", "mine, written here");
  const steps = [];
  const out = await store.importReviews([...p.addReviews, { movieId: "inception-2010", review: { text: "not watched", at: 1 } }, { movieId: "__proto__", review: { text: "x", at: 1 } },
    { movieId: "up-2009", review: { text: "   ", at: 1 } }], (d, t) => steps.push(`${d}/${t}`));
  assert.deepEqual(out, { ok: true, saved: ["heat-1995"] });
  assert.equal(adapter.saved.reviews["alien-1979"].text, "mine, written here");
  assert.equal(adapter.saved.reviews["heat-1995"].at, dayToTime("2024-06-01"), "the review keeps the day it was written for");
  assert.equal(store.state.myReviews["heat-1995"].text.startsWith("The diner scene."), true);
  assert.equal(steps.at(-1), "1/5");
  // The movies are saved in one go, half a second after.
  await until(() => adapter.saved.me?.entries["heat-1995"], { what: "the movies to be saved" });
  assert.equal(adapter.saved.me.entries["heat-1995"].r, 4.5);
  assert.deepEqual(adapter.saved.me.entries["up-2009"], { s: "watched", r: 3, at: 2 }, "what was already there is untouched");
});

test("store: a dropped connection stops the reviews and says how many made it", async () => {
  const adapter = fakeAdapter({ failAfter: 1 });
  const store = createStore(async () => adapter);
  await store.start();
  await pause(20);
  const p = plan(store.state.me.entries);
  store.patchMe({ entries: p.entries });
  const out = await store.importReviews(p.addReviews);
  assert.equal(out.ok, false);
  assert.equal(out.saved.length, 1);
  assert.equal(Object.keys(store.state.myReviews).length, 1, "the screen doesn't show a review that wasn't saved");
});

// ---- privacy ----
test("privacy: the import saves nothing that What we store doesn't already list", () => {
  const p = plan();
  for (const e of Object.values(p.entries)) assert.deepEqual(Object.keys(e).filter((k) => !["s", "r", "at", "l"].includes(k)), []);
  for (const r of p.addReviews) assert.deepEqual(Object.keys(r.review).sort(), ["at", "text"]);
  const html = privacyView({});
  assert.ok(html.includes("Movies you mark Watched or Marked, and when"));
  assert.ok(html.includes("Your ratings and reviews"));
});

// ---- the real page ----
function fakeDb(entries, writes) {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, badgesSince: 1, friends: [], entries } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = (path) => ({ set: async (data) => { writes.push({ path, data }); }, delete: async () => { writes.push({ path, gone: true }); }, get: async () => ({ exists: false,
    data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(fn) { timeoutForFakes(() => fn(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}),
    doc: (id) => doc(`${path}/${id}`) });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page(entries, hash = "#home") {
  const html = await testPage();
  const errors = [];
  const writes = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: `https://moviemarkey.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(entries, writes); } });
  dom.window.addEventListener("error", (e) => errors.push(String(e.message)));
  const doc = dom.window.document;
  await until(() => doc.querySelector("#view section"), { what: "the page to draw" });
  const tap = async (sel) => { const el = doc.querySelector(sel); assert.ok(el, `missing ${sel}`); el.click(); await pause(60); };
  const choose = async (files) => {
    const input = doc.querySelector("#lb-file");
    assert.ok(input, "the file chooser is there");
    Object.defineProperty(input, "files", { configurable: true, value: files.map(([name, text]) => new dom.window.File([text], name, { type: "text/csv" })) });
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  };
  return { window: dom.window, doc, errors, writes, tap, choose };
}
const csvFiles = (names) => names.map((nm) => [nm, FILES[nm]]);

test("page: Settings opens the import, a file shows a preview, Import saves it, Undo takes it back", async () => {
  const mine = { "up-2009": { s: "watched", r: 3, at: 2 } };
  const { window, doc, errors, writes, tap, choose } = await page(mine);
  await tap('[data-action="settings-open"]');
  await tap('.side [data-lb="open"]');
  await until(() => doc.querySelector("#lb .lb-drop"), { what: "the import screen" });
  assert.equal(doc.querySelector("#sheet").children.length, 0, "Settings closed underneath");
  assert.match(doc.querySelector("#lb").textContent, /never uploaded/);
  assert.ok(doc.querySelector('#lb a[href="https://letterboxd.com/settings/data/"]'));

  // profile.csv is handed over too (someone picked every file): it must not be read or shown.
  await choose(csvFiles(["watched.csv", "ratings.csv", "diary.csv", "reviews.csv", "watchlist.csv", "profile.csv"]));
  await until(() => doc.querySelector('#lb [data-lb="go"]'), { what: "the preview" });
  const text = () => doc.querySelector("#lb").textContent.replace(/\s+/g, " ");
  assert.match(text(), /Found 6 of your 8 movies/);
  assert.match(text(), /2 not in MovieMarkey yet/);
  assert.equal(text().includes("sam@private.example"), false);
  assert.equal(doc.querySelector('#lb [data-lb="go"]').textContent, "Import 5 movies", "Up is already here, so 5 are new");
  assert.match(text(), /1\s*already in your Library, left exactly as it is/);
  assert.equal(writes.some((w) => w.data?.entries?.["heat-1995"] || w.path.includes("/reviews/")), false, "a preview saves nothing from the file");
  // The attack text in a review is in the file, but the preview never draws reviews as HTML.
  assert.equal(window.__pwned, undefined);
  assert.equal(doc.querySelectorAll("#lb img[onerror]").length, 0);

  // Switch the watchlist off: one fewer.
  doc.querySelector("#lb-opt-watchlist").click();
  await pause(60);
  assert.equal(doc.querySelector('#lb [data-lb="go"]').textContent, "Import 4 movies");
  doc.querySelector("#lb-opt-watchlist").click();
  await pause(60);

  await tap('#lb [data-lb="fold-missing"]');
  assert.match(text(), /Some Tiny Short Nobody Has/);

  await tap('#lb [data-lb="go"]');
  await until(() => doc.querySelector('#lb [data-lb="undo"]'), { what: "the done screen" });
  assert.match(text(), /5 movies brought over/);
  assert.match(text(), /2 reviews/);
  await until(() => writes.some((w) => w.path === "people/u_me" && w.data?.entries?.["heat-1995"]), { what: "the movies to be saved" });
  const savedMe = writes.filter((w) => w.path === "people/u_me").at(-1).data;
  const plain = (x) => JSON.parse(JSON.stringify(x)); // the page's objects come from its own window
  assert.deepEqual(plain(savedMe.entries["heat-1995"]), { s: "watched", r: 4.5, at: dayToTime("2025-02-10") });
  assert.deepEqual(plain(savedMe.entries["up-2009"]), mine["up-2009"]);
  assert.equal(savedMe.entries["inception-2010"].s, "want");
  const reviews = writes.filter((w) => w.path.startsWith("people/u_me/reviews/") && w.data);
  assert.deepEqual(reviews.map((w) => w.path.split("/").pop()).sort(), ["alien-1979", "heat-1995"]);
  assert.equal(reviews.find((w) => w.path.endsWith("alien-1979")).data.text, `${ATTACK} scary`.replace(/<[^>]+>/, "").trim(), "tags are stripped from a review");
  for (const w of writes) assert.equal(JSON.stringify(w).includes("sam@private.example"), false, "nothing personal is ever saved");

  // Undo: the Library goes back to just Up, and the two reviews are removed.
  await tap('#lb [data-lb="undo"]');
  await until(() => doc.querySelector('#lb [data-lb="go"]'), { what: "the preview again after Undo" });
  await until(() => { const w = writes.filter((x) => x.path === "people/u_me").at(-1); return w && Object.keys(w.data.entries).length === 1; }, { what: "the undo to be saved" });
  assert.equal(writes.filter((w) => w.gone && w.path.startsWith("people/u_me/reviews/")).length, 2);

  // Import again, then go to the Library from the done screen.
  await tap('#lb [data-lb="go"]');
  await until(() => doc.querySelector('#lb [data-lb="to"]'), { what: "done again" });
  await tap('#lb [data-lb="to"][data-to="library"]');
  await until(() => !doc.querySelector("#lb") && window.location.hash === "#library", { what: "the Library to open" });
  await until(() => doc.querySelector('#view [data-open="heat-1995"]'), { what: "Heat in the Library" });
  assert.equal(doc.body.classList.contains("lb-on"), false);
  assert.equal(window.__pwned, undefined);
  assert.deepEqual(errors, []);
  window.close();
});

test("page: a file that isn't a Letterboxd export says so, and Esc closes the screen", async () => {
  const { window, doc, errors, writes, tap, choose } = await page({}, "#library");
  await tap('#view [data-lb="open"]'); // the empty Library offers the import too
  await until(() => doc.querySelector("#lb .lb-drop"), { what: "the import screen" });
  await choose([["holiday.csv", "Place,Cost\nRome,100\n"]]);
  await until(() => doc.querySelector("#lb .lb-err"), { what: "the error" });
  assert.match(doc.querySelector("#lb .lb-err").textContent, /No movies in that file|isn't a Letterboxd export/);
  await choose([["profile.csv", FILES["profile.csv"]]]);
  await until(() => /isn't a Letterboxd export/.test(doc.querySelector("#lb .lb-err")?.textContent || ""), { what: "the not-an-export error" });
  // A film whose name is attack text shows as plain text.
  await choose([["watched.csv", `Date,Name,Year,Letterboxd URI\n2024-01-01,"${ATTACK.replace(/"/g, '""')}",2020,x\n2024-01-02,Heat,1995,x\n`]]);
  await until(() => doc.querySelector('#lb [data-lb="fold-missing"]'), { what: "the preview" });
  await tap('#lb [data-lb="fold-missing"]');
  assert.match(doc.querySelector("#lb .lb-miss").textContent, /onerror/);
  assert.equal(doc.querySelectorAll("#lb img[onerror]").length, 0);
  assert.equal(window.__pwned, undefined);

  // "/" would normally jump to Search: not while this is open.
  doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "/", bubbles: true }));
  await pause(60);
  assert.equal(window.location.hash, "#library");
  doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !doc.querySelector("#lb"), { what: "the screen to close" });
  assert.equal(writes.filter((w) => w.data?.entries?.["heat-1995"]).length, 0, "closing without Import saves nothing");
  assert.deepEqual(errors, []);
  window.close();
});
