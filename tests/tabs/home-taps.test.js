// The taps only Home has (src/ui/home-events.js), called straight with a pretend store:
// the Pick for tonight tile, a Taste tile that glides to a shelf, Shuffle, a genre's See all,
// Dismiss all on friends' picks, and Back to top.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser, tap } from "../helpers/browser.js";

async function home(t, { url = "https://moviemarkey.com/#home", html = "", saves = true, motion = "on" } = {}) {
  const { window, document } = useBrowser(t, { url, html: `<!doctype html><body>${html}</body>` });
  // Motion off: the phone's own "Reduce motion" setting, which the site follows.
  if (motion === "off") window.matchMedia = (q) => ({ matches: /reduce/.test(q), addEventListener() {}, removeEventListener() {} });
  const scrolls = [];
  window.scrollTo = (...a) => scrolls.push(a);
  const { bindHome } = await import("../../src/ui/home-events.js");
  const patches = [], toasts = [];
  const store = {
    state: { me: { seen: { old: "dismissed" } } },
    patchMe: (p) => { patches.push(p); return saves; },
  };
  const ui = {};
  let draws = 0;
  bindHome({ store, ui, render: () => draws++, toast: (m) => toasts.push(m) });
  return { window, document, ui, patches, toasts, scrolls, draws: () => draws };
}

test("Pick for tonight: starts fresh and goes to the Library, or just redraws when already there", async (t) => {
  const away = await home(t, { html: '<button data-home="tonight">Tonight</button>' });
  away.ui.tonight = { time: "short", skip: 3 };
  tap(away.document, "button");
  assert.deepEqual(away.ui.tonight, { time: "any", skip: 0 }, "the panel starts over, not where you left it");
  assert.equal(away.window.location.hash, "#library");
  assert.equal(away.draws(), 0, "the address change draws the Library, not this tap");
  assert.deepEqual(away.scrolls, [[0, 0]]);
});

test("Pick for tonight from the Library itself: no address change, one redraw", async (t) => {
  const here = await home(t, { url: "https://moviemarkey.com/#library", html: '<button data-home="tonight">Tonight</button>' });
  tap(here.document, "button");
  assert.equal(here.window.location.hash, "#library");
  assert.equal(here.draws(), 1);
});

test("a Taste tile glides to its shelf, and jumps straight there with motion off", async (t) => {
  for (const [motion, behavior] of [["on", "smooth"], ["off", "auto"]]) {
    const page = await home(t, { motion, html: '<button data-home="scroll" data-to="#nights">Nights</button><section id="nights"></section>' });
    const glides = [];
    page.document.getElementById("nights").scrollIntoView = (o) => glides.push(o);
    tap(page.document, "button");
    assert.deepEqual(glides, [{ behavior, block: "start" }], `motion ${motion}`);
  }
  // A tile whose shelf isn't drawn (nothing to show yet) does nothing at all.
  const empty = await home(t, { html: '<button data-home="scroll" data-to=".lst-shelf">Lists</button>' });
  assert.doesNotThrow(() => tap(empty.document, "button"));
});

test("Shuffle: the next page of picks, round to the first after the last, row wound back", async (t) => {
  const { SHUFFLE_PAGES } = await import("../../src/logic/for-you/home-extra.js");
  const page = await home(t, { html: '<div id="row-recs"></div><button data-home="shuffle" id="shuffle">Shuffle</button>' });
  const row = page.document.getElementById("row-recs");
  row.scrollLeft = 500;
  tap(page.document, "#shuffle");
  assert.equal(page.ui.recsPage, 1);
  assert.equal(row.scrollLeft, 0, "the row starts at its first poster again");
  assert.equal(page.draws(), 1);
  page.ui.recsPage = SHUFFLE_PAGES - 1;
  tap(page.document, "#shuffle");
  assert.equal(page.ui.recsPage, 0, "after the last batch it comes back to the best ones");
});

test("See all on a genre row opens Search with only that genre, best guesses first", async (t) => {
  const page = await home(t, { html: '<a href="#search" data-home="genre" data-genre="Horror">See all</a>' });
  Object.assign(page.ui, { q: "old words", searchSort: "year", searchMore: 40 });
  tap(page.document, "a");
  assert.equal(page.ui.q, "");
  assert.deepEqual(page.ui.filters.genres, ["Horror"]);
  assert.equal(page.ui.searchSort, "guess");
  assert.equal(page.ui.searchMore, null);
  assert.equal(page.window.location.hash, "#search");
  assert.deepEqual(page.scrolls, [[0, 0]]);
  // Already on Search: the same, with a redraw instead of an address change.
  const there = await home(t, { url: "https://moviemarkey.com/#search", html: '<a href="#search" data-home="genre" data-genre="Comedy">See all</a>' });
  tap(there.document, "a");
  assert.deepEqual(there.ui.filters.genres, ["Comedy"]);
  assert.equal(there.draws(), 1);
});

test("Dismiss all: every pick marked dismissed in one save, and a toast that counts them", async (t) => {
  const page = await home(t, { html: '<button data-home="inbox-clear" data-recs="r1,r2,,r3">Dismiss all</button>' });
  tap(page.document, "button");
  assert.deepEqual(page.patches, [{ seen: { old: "dismissed", r1: "dismissed", r2: "dismissed", r3: "dismissed" } }], "one save, the old ones kept");
  assert.deepEqual(page.toasts, ["Dismissed 3 recommendations"]);
});

test("Dismiss all with nothing listed does nothing; on a read-only page it says so", async (t) => {
  const none = await home(t, { html: '<button data-home="inbox-clear" data-recs="">Dismiss all</button>' });
  tap(none.document, "button");
  assert.deepEqual([none.patches, none.toasts], [[], []]);
  const readOnly = await home(t, { saves: false, html: '<button data-home="inbox-clear" data-recs="r1">Dismiss all</button>' });
  tap(readOnly.document, "button");
  assert.deepEqual(readOnly.toasts, ["This page is read-only for you"]);
});

test("Back to top glides up, or jumps with motion off; other taps are left alone", async (t) => {
  const page = await home(t, { html: '<button data-home="top">Top</button><button id="other">Other</button>' });
  tap(page.document, "[data-home]");
  tap(page.document, "#other");
  assert.deepEqual(page.scrolls, [[{ top: 0, behavior: "smooth" }]], "only Back to top scrolled");
  const still = await home(t, { motion: "off", html: '<button data-home="top">Top</button>' });
  tap(still.document, "button");
  assert.deepEqual(still.scrolls, [[{ top: 0, behavior: "auto" }]]);
});
