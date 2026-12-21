// The movies come in two files (NOD-527, data/movies-file.js): the ~2,000 best-known first,
// the rest once Home is on screen. Home may be drawn from the first part; every other screen,
// and a Home whose movies aren't all in the first part, waits for every movie.
// (That the first part's For You guesses are the whole list's: tests/logic/recommend-same.test.js.)
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { CATALOG } from "../../src/data/movies.js";
import { testPage, homeReady, tabReady, shutAfterEach } from "../built-page.js";
import { until, pause } from "../wait.js";

const openPages = shutAfterEach(afterEach);

const FAMOUS = ["inception-2010", "the-dark-knight-2008", "the-prestige-2006", "heat-1995", "alien-1979", "the-matrix-1999"];

// The page with the two movie files as the website has them, the rest held back until letRestIn().
async function pageWithRestHeld(ids) {
  const html = await testPage({ split: true });
  const errors = [];
  const vc = new VirtualConsole();
  vc.addListener("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  vc.addListener("error", (...a) => errors.push(a.map(String).join(" ")));
  let letRestIn;
  const held = new Promise((done) => { letRestIn = done; });
  const rest = { asked: false, withHome: null };
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const entries = Object.fromEntries(ids.map((id, i) => [id, { s: "watched", r: 4.5, at: 1000 + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, toured: true, entries } }));
      window.setInterval = () => 0;
      window.scrollTo = () => {};
      // The test page hands the rest in as window.mmMoviesRest: note when the app asks for it, and hold it back.
      let file = null;
      Object.defineProperty(window, "mmMoviesRest", {
        configurable: true,
        set(v) { if (v) file = v; },
        get() {
          if (!file) return null;
          rest.asked = true;
          rest.withHome = Boolean(window.document.querySelector("#view [data-open]"));
          return held.then(() => file);
        },
      });
    },
  });
  openPages.push(dom.window);
  return { window: dom.window, doc: dom.window.document, errors, rest, letRestIn };
}

test("first movies: Home shows from the first part, the rest is asked for after it, and other tabs wait for the rest", async () => {
  const { window, doc, errors, rest, letRestIn } = await pageWithRestHeld(FAMOUS);
  await homeReady(doc);
  await until(() => rest.asked, { what: "the rest of the movies to be asked for" });
  assert.equal(rest.withHome, true, "the rest is asked for once Home is on screen, not before");
  assert.ok(doc.querySelector("#view .shelf [data-open]"), "Home has its rows of movies");
  // Search needs every movie: it waits for the rest instead of searching half the catalog.
  window.location.hash = "#search";
  await pause(100); // a beat for the route to land: nothing should be drawn
  assert.equal(doc.querySelector("#view").dataset.tab, "home", "Search isn't drawn from the first part");
  letRestIn();
  await tabReady(doc, "search");
  assert.deepEqual(errors, []);
});

test("first movies: a library with a less-known movie waits for every movie before Home shows", async () => {
  const deep = CATALOG[6000].id; // in the rest, not the first ~2,000
  const { doc, errors, rest, letRestIn } = await pageWithRestHeld([...FAMOUS, deep]);
  await until(() => rest.asked, { what: "the rest of the movies to be asked for" });
  assert.equal(rest.withHome, false, "Home isn't drawn from half your taste");
  await pause(100);
  assert.equal(doc.querySelector("#view [data-open]"), null, "still the loading picture");
  letRestIn();
  await homeReady(doc);
  assert.deepEqual(errors, []);
});
