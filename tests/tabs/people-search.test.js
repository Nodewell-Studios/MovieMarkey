// People in Search (NOD-402): typing a name shows a row of that person's movies.
// The logic (src/logic/people-search.js) and the row in the real built page.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { findPeople } from "../../src/logic/people-search.js";
import { hasPerson } from "../../src/logic/filter.js";
import { CATALOG } from "../../src/data/movies.js";
import { testPage, homeReady, redrawn } from "../built-page.js";
import { pause, timeoutForFakes } from "../wait.js";


test("a last name finds the director, with their movies newest first", () => {
  const [p] = findPeople(CATALOG, "Nolan");
  assert.equal(p.name, "Christopher Nolan");
  assert.equal(p.role, "director");
  assert.ok(p.movies.some((m) => m.title === "Inception"));
  assert.ok(p.movies.every((m) => hasPerson(m, "Christopher Nolan")));
  assert.ok(p.movies.every((m, i, a) => !i || (a[i - 1].year || 0) >= (m.year || 0)), "newest first");
});

test("an actor's name finds the actor, whatever the capitals", () => {
  const [p] = findPeople(CATALOG, "  keanu REEVES ");
  assert.equal(p.name, "Keanu Reeves");
  assert.equal(p.role, "actor");
  assert.ok(p.movies.some((m) => m.title === "The Matrix"));
});

test("at most 2 people, and the one with more movies comes first", () => {
  const found = findPeople(CATALOG, "Scott");
  assert.equal(found.length, 2);
  assert.ok(found[0].movies.length >= found[1].movies.length);
  assert.deepEqual(findPeople(CATALOG, "Nolan").map((p) => p.name), ["Christopher Nolan"], "a 2-movie namesake gets no second row");
});

test("too little text, title words and half-typed names stay quiet", () => {
  assert.deepEqual(findPeople(CATALOG, "no"), [], "2 letters is too few");
  assert.deepEqual(findPeople(CATALOG, "the"), [], "'the' is a title word, not a name");
  assert.deepEqual(findPeople(CATALOG, "nol"), [], "3 letters of a half-typed name is too few");
  assert.deepEqual(findPeople(CATALOG, "zzzzqq"), []);
  const half = findPeople(CATALOG, "tom ha");
  assert.equal(half.length, 1, "a half-typed name gets 1 row");
  assert.match(half[0].name, /^Tom Ha/);
});

test("a person with 1 movie needs their whole name; two directors on one movie both count", () => {
  const movies = [
    { id: "a", title: "A", year: 2001, genres: ["Drama"], director: "Ana Lima & Bo Chen", cast: ["Solo Star"] },
    { id: "b", title: "B", year: 2005, genres: ["Drama"], director: "Bo Chen", cast: [] },
  ];
  assert.deepEqual(findPeople(movies, "Star"), []);
  assert.equal(findPeople(movies, "solo star")[0].name, "Solo Star");
  const bo = findPeople(movies, "Chen")[0];
  assert.equal(bo.role, "director");
  assert.deepEqual(bo.movies.map((m) => m.id), ["b", "a"]);
});

// ---- in the real page ----------------------------------------------------------------
function fakeDb() {
  const rows = { people: [{ id: "u_me", data: { joinedAt: 1, welcomed: true, friends: [], entries: {} } }] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { timeoutForFakes(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true, profiles: async () => ({ u_me: { id: "u_me", name: "Titus" } }) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page() {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#search", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fakeDb = fakeDb(); } });
  await homeReady(dom.window.document, "#q");
  return { window: dom.window, doc: dom.window.document, errors };
}
const type = (window, el, text) => redrawn(window.document, () => { el.focus(); el.value = text; el.dispatchEvent(new window.Event("input", { bubbles: true })); });
const rowTitles = (doc) => [...doc.querySelectorAll("#view .shelf h2")].map((h) => h.textContent.trim());

test("Search page: 'Nolan' shows a Movies by Christopher Nolan row above the results, and See all turns it into a filter", async () => {
  const { window, doc, errors } = await page();
  await type(window, doc.querySelector("#q"), "Nolan");
  assert.ok(rowTitles(doc).includes("Movies by Christopher Nolan"), `rows were: ${rowTitles(doc).join(", ")}`);
  const row = doc.querySelector("#view .shelf");
  const grid = doc.querySelector("#view .sec.results");
  assert.ok(row.compareDocumentPosition(grid) & window.Node.DOCUMENT_POSITION_FOLLOWING, "the person row sits above the title results");
  assert.ok(row.querySelectorAll(".card").length >= 5);
  assert.equal(doc.activeElement?.id, "q", "the search box keeps focus");

  await type(window, doc.querySelector("#q"), "Keanu Reeves");
  assert.ok(rowTitles(doc).includes("Movies with Keanu Reeves"));
  const all = doc.querySelector('#view [data-fperson="Keanu Reeves"]');
  assert.ok(all, "a long row has See all");
  all.click();
  await pause(80);
  assert.equal(doc.querySelector("#q").value, "", "See all clears the box…");
  assert.ok(doc.querySelector('#view [data-fremove="person"][data-v="Keanu Reeves"]'), "…and picks the person as a filter");
  assert.equal(doc.querySelector('#view [data-fperson]'), null, "no row for a person who is already the filter");
  assert.deepEqual(errors, []);
  window.close();
});

test("Search page: a name that is also a movie title shows the movie and the person", async () => {
  const { window, doc, errors } = await page();
  await type(window, doc.querySelector("#q"), "Ford");
  assert.ok(doc.querySelector("#view .hero.compact"), "the title match keeps its spotlight");
  assert.ok(rowTitles(doc).includes("Movies with Harrison Ford"), `rows were: ${rowTitles(doc).join(", ")}`);
  assert.deepEqual(errors, []);
  window.close();
});
