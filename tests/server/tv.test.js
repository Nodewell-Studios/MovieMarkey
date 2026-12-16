// The TV app's server side (src/tv/tv-home.js, run by supabase/functions/tv).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CATALOG } from "../../src/data/movies.js";
import { tvHome, markFromTv, makeCode, cleanCode, CODE_LETTERS } from "../../src/tv/tv-home.js";

const entries = {};
for (const [id, r] of Object.entries({ "inception-2010": 5, "the-dark-knight-2008": 5, "se7en-1995": 5, "pulp-fiction-1994": 4.5 })) entries[id] = { s: "watched", r, at: 1 };
entries["heat-1995"] = { s: "want", r: null, at: 2 };

test("the TV gets a big pick and the same rows as the website", () => {
  const h = tvHome({ catalog: CATALOG, me: { entries } });
  assert.ok(h.hero, "there's a big pick");
  assert.ok(!entries[h.hero.id], "the big pick isn't one you've watched or marked");
  const titles = h.rows.map((r) => r.title);
  assert.equal(titles[0], "Top picks for you");
  assert.ok(titles.includes("Up next from your list"));
  assert.ok(titles.some((t) => t.startsWith("Because you loved ")));
  assert.deepEqual(h.rows.find((r) => r.title === "Up next from your list").items.map((m) => m.id), ["heat-1995"]);
  for (const m of [h.hero, ...h.rows.flatMap((r) => r.items)]) {
    assert.equal(typeof m.title, "string");
    assert.ok(m.score >= 0.5 && m.score <= 5);
  }
  assert.ok(JSON.stringify(h).length < 60_000, "small enough for a TV");
});

test("a new person still gets picks on the TV", () => {
  const h = tvHome({ catalog: CATALOG, me: {} });
  assert.ok(h.hero);
  assert.equal(h.rated, 0);
});

test("Not interested and exclude settings hide movies on the TV too", () => {
  const first = tvHome({ catalog: CATALOG, me: { entries } }).hero.id;
  const h = tvHome({ catalog: CATALOG, me: { entries, hidden: { [first]: Date.now() } } });
  assert.notEqual(h.hero.id, first);
});

test("Mark it from the TV never touches a watched movie", () => {
  assert.equal(markFromTv(entries, "inception-2010", true), null, "watched stays watched");
  assert.equal(markFromTv(entries, "heat-1995", true), null, "already marked");
  assert.equal(markFromTv(entries, "jaws-1975", true, 99)["jaws-1975"].s, "want");
  assert.equal(markFromTv(entries, "heat-1995", false)["heat-1995"], undefined);
});

test("TV codes are 6 easy-to-read letters and numbers", () => {
  const code = makeCode(crypto.getRandomValues(new Uint8Array(6)));
  assert.match(code, /^[A-Z0-9]{6}$/);
  assert.ok([...code].every((c) => CODE_LETTERS.includes(c)));
  assert.ok(!/[01OIL]/.test(CODE_LETTERS), "no letters that look alike");
  assert.equal(cleanCode(" ab-c 12x9 "), "ABC12X");
});

test("the tv function's bundled logic is up to date (run npm run functions:shared if this fails)", async () => {
  const bundled = await import("../../supabase/functions/tv/logic.js");
  const a = tvHome({ catalog: CATALOG, me: { entries } });
  const b = bundled.tvHome({ catalog: CATALOG, me: { entries } });
  assert.deepEqual(b, a);
  // Every tab, not only Home. The search fix in NOD-415 changed the source but not the bundle,
  // and this test didn't notice, because it only compared Home.
  //
  // If you do this: change src/tv/tv-home.js and skip npm run functions:shared
  // Then this happens: the website's tests pass, but the TV keeps running the old code.
  const source = await import("../../src/tv/tv-home.js");
  assert.deepEqual(Object.keys(bundled).sort(), Object.keys(source).sort(), "the bundle offers the same functions");
  const me = { entries };
  for (const q of ["dark knight", "J\u00f8rgen", "\u5343\u3068\u5343\u5c0b"]) {
    assert.deepEqual(bundled.tvSearch({ catalog: CATALOG, me, q }), source.tvSearch({ catalog: CATALOG, me, q }), `search "${q}"`);
    assert.equal(bundled.fold(q), source.fold(q), `fold "${q}"`);
  }
  for (const tab of ["tvLibrary", "tvTaste"]) assert.deepEqual(bundled[tab]({ catalog: CATALOG, me }), source[tab]({ catalog: CATALOG, me }), tab);
  const src = await readFile("supabase/functions/tv/index.ts", "utf8");
  for (const name of ["tvHome", "markFromTv", "makeCode", "cleanCode"]) assert.ok(src.includes(name));
});

test("the TV's other tabs: Library, Search, Taste, Friends", async () => {
  const { tvLibrary, tvSearch, tvTaste, tvFriends } = await import("../../src/tv/tv-home.js");
  const me = { entries };
  const lib = tvLibrary({ catalog: CATALOG, me });
  assert.deepEqual(lib.rows.map((r) => r.title.split("  ")[0]), ["Up next", "Recently watched", "Your highest rated"]);
  assert.equal(lib.rows[1].items.find((m) => m.id === "inception-2010").mine, 5, "your rating comes along");

  const found = tvSearch({ catalog: CATALOG, me, q: "dark knight" }).items;
  assert.equal(found[0].title, "The Dark Knight", "the closest title comes first");
  assert.equal(found[0].status, "watched");
  assert.deepEqual(tvSearch({ catalog: CATALOG, me, q: "   " }).items, []);

  const t = tvTaste({ catalog: CATALOG, me });
  assert.equal(t.watched, 4);
  assert.equal(t.marked, 1);
  assert.ok(t.genres.length > 0 && t.style.label);

  const friend = { id: "f1", name: "Ian", doc: { entries: { "heat-1995": { s: "watched", r: 5, at: 3 }, "jaws-1975": { s: "watched", r: 2, at: 4 } } } };
  const fr = tvFriends({ catalog: CATALOG, me, friends: [friend] }).friends[0];
  assert.equal(fr.name, "Ian");
  assert.deepEqual(fr.favourites.map((m) => [m.id, m.theirs]), [["heat-1995", 5]], "only their 4-star-and-up movies, with their rating");
});

test("TV search finds titles in other alphabets and with letters like ø (NOD-415)", async () => {
  const { tvSearch, fold } = await import("../../src/tv/tv-home.js");
  const catalog = [
    { id: "spirited-away-2001", title: "千と千尋の神隠し", year: 2001, genres: [] },
    { id: "brother-1997", title: "Брат", year: 1997, genres: [] },
    { id: "jorgen-2020", title: "Jørgen & Æsa: Straße", year: 2020, genres: [] },
    { id: "amelie-2001", title: "Amélie", year: 2001, genres: [] },
  ];
  const ids = (q) => tvSearch({ catalog, me: { entries: {} }, q }).items.map((m) => m.id);
  assert.deepEqual(ids("千と千尋"), ["spirited-away-2001"]);
  assert.deepEqual(ids("брат"), ["brother-1997"]);
  assert.deepEqual(ids("jorgen"), ["jorgen-2020"], "ø is found by typing o");
  assert.deepEqual(ids("aesa strasse"), ["jorgen-2020"], "æ and ß are found by ae and ss");
  assert.deepEqual(ids("amelie"), ["amelie-2001"], "accents still fold away");
  assert.equal(fold("  WALL·E!! "), "wall e");
});
