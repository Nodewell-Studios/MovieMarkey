// The marathon planner (NOD-431):
//   the math       logic/marathon.js: which movies, the schedule, breaks, skips, the texts
//   the address    ui/marathon-events.js: #marathon/series/the-matrix
//   the real page  dist/v2/index.html: the schedule, skipping, breaks, the start box, a director
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../src/data/movies.js";
import { franchiseById } from "../src/logic/franchises.js";
import { directorsOf, directorList, marathonMovies, planMarathon, clockText, defaultStart, planText, nightNote, GUESS_RUNTIME } from "../src/logic/marathon.js";
import { marathonFromHash } from "../src/ui/marathon-events.js";
import { testPage } from "./built-page.js";

const byId = new Map(CATALOG.map((m) => [m.id, m]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (text) => new Date(text).getTime();
const MATRIX = franchiseById("the-matrix");
const fake = (id, runtime) => ({ id, title: id.toUpperCase(), year: 2000, runtime });

// ---- the math ----------------------------------------------------------------------

test("schedule: each movie starts after the last one plus the break, and the end adds up", () => {
  const start = at("2026-12-12T17:00");
  const p = planMarathon({ movies: [fake("a", 100), fake("b", 90), fake("c", 120)], start, breakMins: 15 });
  assert.deepEqual(p.slots.map((s) => s.kind), ["movie", "break", "movie", "break", "movie"], "no break after the last movie");
  assert.equal(p.slots[2].start, at("2026-12-12T18:55"));
  assert.equal(p.slots[4].start, at("2026-12-12T20:40"));
  assert.equal(p.end, at("2026-12-12T22:40"));
  assert.equal(p.minutes, 100 + 15 + 90 + 15 + 120);
  assert.equal(p.count, 3);
  const none = planMarathon({ movies: [fake("a", 100), fake("b", 90)], start, breakMins: 0 });
  assert.deepEqual(none.slots.map((s) => s.kind), ["movie", "movie"], "no breaks means no break rows");
  assert.equal(none.end, at("2026-12-12T20:10"));
});

test("schedule: skipped movies leave the schedule, and a movie with no runtime counts as 2 hours", () => {
  const start = at("2026-12-12T17:00");
  const p = planMarathon({ movies: [fake("a", 100), fake("b", 0), fake("c", 120)], start, breakMins: 10, skip: { a: true } });
  assert.deepEqual(p.slots.filter((s) => s.kind === "movie").map((s) => s.movie.id), ["b", "c"]);
  assert.equal(p.skipped, 1);
  assert.equal(p.guessed, 1);
  assert.equal(p.slots[0].mins, GUESS_RUNTIME);
  assert.equal(p.slots[0].n, 1, "numbering skips the skipped one");
  const all = planMarathon({ movies: [fake("a", 100)], start, skip: { a: true } });
  assert.equal(all.count, 0);
  assert.equal(all.end, start);
});

test("which movies: a series in release or story order, a director by year, the Marked list", () => {
  const rel = marathonMovies({ kind: "series", id: "the-matrix", byId });
  assert.equal(rel.title, "The Matrix");
  assert.deepEqual(rel.movies.map((m) => m.id), MATRIX.movies);
  const sw = franchiseById("star-wars");
  if (sw?.story) assert.deepEqual(marathonMovies({ kind: "series", id: "star-wars", order: "story", byId }).movies.map((m) => m.id), sw.story);
  assert.equal(marathonMovies({ kind: "series", id: "nope", byId }), null);

  const nolan = marathonMovies({ kind: "director", id: "Christopher Nolan", byId, movies: CATALOG });
  assert.ok(nolan.movies.length >= 8);
  const years = nolan.movies.map((m) => m.year);
  assert.deepEqual(years, [...years].sort((a, b) => a - b), "oldest first");
  assert.ok(nolan.movies.every((m) => directorsOf(m).includes("Christopher Nolan")));

  const entries = { "inception-2010": { s: "want", at: 1 }, "the-matrix-1999": { s: "want", at: 2 }, "parasite-2019": { s: "watched", r: 4, at: 3 } };
  assert.deepEqual(marathonMovies({ kind: "marked", byId, entries }).movies.map((m) => m.id), ["the-matrix-1999", "inception-2010"], "only Marked, oldest first");
  assert.equal(marathonMovies({ kind: "marked", byId, entries: {} }), null);
});

test("directors: two-name credits count for both, '& others' counts for nobody, 3+ movies to be listed", () => {
  assert.deepEqual(directorsOf({ director: "Joel Coen & Ethan Coen" }), ["Joel Coen", "Ethan Coen"]);
  assert.deepEqual(directorsOf({ director: "Lilly Wachowski, Lana Wachowski & others" }), ["Lilly Wachowski", "Lana Wachowski"]);
  assert.deepEqual(directorsOf({ director: "Unknown" }), []);
  const list = directorList(CATALOG);
  assert.ok(list.every((d) => d.count >= 3));
  assert.ok(!list.some((d) => d.name === "others"));
  assert.ok(list.some((d) => d.name === "Christopher Nolan"));
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].count >= list[i].count, "most movies first");
});

test("times: the day shows once it's past midnight, and the start box opens on the next 5 PM", () => {
  const start = at("2026-12-12T17:00");
  assert.equal(clockText(at("2026-12-12T19:31"), start), "7:31 PM");
  assert.equal(clockText(at("2026-12-13T01:40"), start), "1:40 AM (next day)");
  assert.equal(clockText(at("2026-12-14T09:00"), start), "9:00 AM (day 3)");
  assert.equal(defaultStart(at("2026-12-12T10:00")), at("2026-12-12T17:00"));
  assert.equal(defaultStart(at("2026-12-12T16:30")), at("2026-12-13T17:00"), "after 4 PM it's tomorrow");
});

test("texts: the copied schedule lists every movie; a movie night's note fits in 280 letters", () => {
  const start = at("2026-12-12T17:00");
  const src = marathonMovies({ kind: "series", id: "the-matrix", byId });
  const p = planMarathon({ movies: src.movies, start, breakMins: 15 });
  const text = planText(src.title, p);
  assert.match(text, /^The Matrix marathon\n5:00 PM {2}The Matrix \(1999\)\n/);
  assert.equal(text.split("\n").length, 1 + MATRIX.movies.length + 1);
  assert.match(text, /Ends about .+\(next day\)$/);
  const note = nightNote(src.title, p);
  assert.match(note, /^The Matrix marathon, 4 movies: The Matrix; 7:\d\d PM The Matrix Reloaded;/);
  assert.match(note, /Ends about/);
  const bond = marathonMovies({ kind: "series", id: "james-bond", byId });
  const long = nightNote(bond.title, planMarathon({ movies: bond.movies, start }));
  assert.ok(long.length <= 280, `${long.length} letters`);
  assert.match(long, /… Ends about/, "a long one is cut short but still says when it ends");
});

test("address: #marathon/series/<id> and #marathon/director/<name> name what to plan", () => {
  assert.deepEqual(marathonFromHash("#marathon/series/the-matrix"), { kind: "series", id: "the-matrix" });
  assert.deepEqual(marathonFromHash("#marathon/director/Christopher%20Nolan"), { kind: "director", id: "Christopher Nolan" });
  assert.deepEqual(marathonFromHash("#marathon/marked"), { kind: "marked", id: "" });
  assert.equal(marathonFromHash("#marathon"), null);
  assert.equal(marathonFromHash("#series/the-matrix"), null);
});

// ---- the real page ---------------------------------------------------------------------

function fakeDb(entries) {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { setTimeout(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({}) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page(entries, hash) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: `https://moviemarkey.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(entries); } });
  const doc = dom.window.document;
  for (let i = 0; i < 60 && !doc.querySelector(".mt-head, .shelf, .lbar"); i++) await wait(100);
  await wait(150);
  return { window: dom.window, doc, errors };
}
const until = async (ok) => { for (let i = 0; i < 40 && !ok(); i++) await wait(50); return ok(); };
const timed = (doc) => [...doc.querySelectorAll(".mt-row:not(.skipped)")];

test("page: a series' marathon lists every movie with a time, and skipping or changing breaks redraws it", async () => {
  const seen = { [MATRIX.movies[0]]: { s: "watched", r: 5, at: 10 }, "inception-2010": { s: "watched", r: 4, at: 5 } };
  const { window, doc, errors } = await page(seen, "#marathon/series/the-matrix");
  try {
    assert.equal(doc.querySelector("#view").dataset.tab, "marathon");
    assert.equal(window.document.title, "Plan a marathon · MovieMarkey");
    assert.equal(doc.querySelector('nav [data-tab="library"]').getAttribute("aria-current"), "page", "it lives under Library");
    assert.equal(doc.querySelector(".mt-name").textContent, "The Matrix");
    assert.equal(doc.querySelector("#mt-series").value, "the-matrix");
    assert.equal(timed(doc).length, 4);
    assert.equal(doc.querySelectorAll(".mt-break").length, 3, "a break between each pair");

    // A fixed start makes the times checkable.
    const box = doc.querySelector("#mt-start");
    box.value = "2026-12-20T17:00";
    box.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.ok(await until(() => doc.querySelector(".mt-when b")?.textContent === "5:00 PM"));
    const second = 17 * 60 + byId.get(MATRIX.movies[0]).runtime + 15;
    const hhmm = (mins) => `${((Math.floor(mins / 60) + 11) % 12) + 1}:${String(mins % 60).padStart(2, "0")} PM`;
    assert.equal(timed(doc)[1].querySelector(".mt-when b").textContent, hhmm(second));

    doc.querySelector("#mt-break-0").click();
    assert.ok(await until(() => !doc.querySelector(".mt-break")), "None takes the breaks out");
    assert.equal(timed(doc)[1].querySelector(".mt-when b").textContent, hhmm(second - 15));

    doc.querySelector("#mt-skip-seen").click();
    assert.ok(await until(() => timed(doc).length === 3), "skips the one I've watched");
    assert.ok(doc.querySelector(`#mt-row-${MATRIX.movies[0]}`).classList.contains("skipped"));
    assert.equal(timed(doc)[0].querySelector(".mt-when b").textContent, "5:00 PM", "the next one moves up to the start");
    doc.querySelector(`[data-marathon="unskip-one"][data-id="${MATRIX.movies[0]}"]`).click();
    assert.ok(await until(() => timed(doc).length === 4));
    doc.querySelector(`[data-marathon="skip"][data-id="${MATRIX.movies[3]}"]`).click();
    assert.ok(await until(() => timed(doc).length === 3));
    assert.match(doc.querySelector(".mt-notes").textContent, /1 movie skipped/);
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});

test("page: the Series page links to it, and switching to a director shows their movies", async () => {
  const { window, doc, errors } = await page({}, "#series/the-matrix");
  try {
    const link = doc.querySelector("#sr-marathon");
    assert.equal(link.getAttribute("href"), "#marathon/series/the-matrix");
    window.location.hash = "#marathon/series/the-matrix";
    assert.ok(await until(() => doc.querySelector(".mt-name")?.textContent === "The Matrix"));
    doc.querySelector("#mt-kind-director").click();
    assert.ok(await until(() => doc.querySelector("#mt-director")));
    const sel = doc.querySelector("#mt-director");
    sel.value = "Christopher Nolan";
    sel.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.ok(await until(() => doc.querySelector(".mt-name")?.textContent === "Christopher Nolan"));
    assert.ok(timed(doc).length >= 8);
    doc.querySelector("#mt-kind-marked").click();
    assert.ok(await until(() => doc.querySelector(".mt-none")), "an empty Marked list says so");
    assert.deepEqual(errors, []);
  } finally { window.close(); }
});
