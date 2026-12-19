// The hover preview (NOD-384): rest the mouse on a poster and it grows into a card.
// The thinking (logic/hover-preview.js) is tested by itself; the card is tested in the
// real built page (dist/site/index.html) with a pretend mouse.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { DWELL, WARM_FOR, dwellFor, previewWidth, placePreview, friendAverage, friendsText, shortText } from "../../src/logic/hover-preview.js";
import { testPage } from "../built-page.js";
import { until, fakeClock } from "../wait.js";

// Waits for something to become true instead of sleeping a fixed time (fixed sleeps are
// what make page tests fail at random on a slow machine).

// ---- the thinking -----------------------------------------------------------

test("you have to rest on a poster before it opens, and browsing a row is quicker", () => {
  assert.equal(dwellFor(10_000, 0), DWELL.first, "the first poster takes the full wait");
  assert.equal(dwellFor(10_000, 10_000 - 100), DWELL.next, "just closed one: the next opens quickly");
  assert.equal(dwellFor(10_000, 10_000 - WARM_FOR - 1), DWELL.first, "a while later it's the full wait again");
  assert.ok(DWELL.first >= 300, "short enough to feel alive, long enough that sliding past doesn't open it");
});

test("the card is about twice the poster, within limits", () => {
  assert.equal(previewWidth(100), 300);
  assert.equal(previewWidth(180), 342);
  assert.equal(previewWidth(260), 380);
  assert.equal(previewWidth(undefined), 300);
});

test("the card sits centred on its poster and grows out of it", () => {
  const spot = placePreview({ poster: { left: 600, top: 300, width: 200, height: 300 }, card: { width: 380, height: 400 }, view: { width: 1440, height: 900 } });
  assert.deepEqual({ left: spot.left, top: spot.top }, { left: 510, top: 250 });
  assert.deepEqual({ x: spot.originX, y: spot.originY }, { x: 190, y: 200 }, "it grows from its own middle, which is the poster's middle");
  assert.ok(Math.abs(spot.scale - 200 / 380) < 0.001, "it starts the poster's width");
});

test("near an edge the card slides inwards, and still grows out of the poster", () => {
  const view = { width: 1440, height: 900 };
  const card = { width: 380, height: 400 };
  const first = placePreview({ poster: { left: 20, top: 300, width: 200, height: 300 }, card, view });
  assert.equal(first.left, 12, "never off the left edge");
  assert.equal(first.originX, 108, "the poster's middle (120) measured inside the card (which starts at 12)");
  const last = placePreview({ poster: { left: 1300, top: 700, width: 200, height: 300 }, card, view });
  assert.equal(last.left, 1440 - 380 - 12, "never off the right edge");
  assert.equal(last.top, 900 - 400 - 12, "never off the bottom");
  const top = placePreview({ poster: { left: 600, top: 40, width: 200, height: 300 }, card, view, minTop: 70 });
  assert.equal(top.top, 70, "it starts under the header");
  const tall = placePreview({ poster: { left: 600, top: 40, width: 200, height: 300 }, card: { width: 380, height: 500 }, view: { width: 1440, height: 560 }, minTop: 70 });
  assert.equal(tall.top, 12, "on a short screen the card may cover the header to keep its buttons on screen");
});

test("friends' ratings are counted, never their reviews", () => {
  const friends = [
    { "heat-1995": { s: "watched", r: 4 } },
    { "heat-1995": { s: "watched", r: 5 } },
    { "heat-1995": { s: "want" } },           // Marked only: not a rating
    { "heat-1995": { s: "watched" } },        // watched with no stars: not a rating
    undefined,
  ];
  assert.deepEqual(friendAverage(friends, "heat-1995"), { n: 2, avg: 4.5 });
  assert.equal(friendsText({ n: 2, avg: 4.5 }), "2 friends rate it ★ 4.5");
  assert.equal(friendsText({ n: 1, avg: 4 }), "1 friend rated it ★ 4.0");
  assert.equal(friendsText(friendAverage(friends, "alien-1979")), "");
});

test("a long overview is cut at a word", () => {
  assert.equal(shortText("Short one."), "Short one.");
  const long = shortText("word ".repeat(80));
  assert.ok(long.length <= 151 && long.endsWith("word…"), long);
  assert.equal(shortText(null), "");
});

// ---- the card, in the built page ---------------------------------------------

const RATED = { "inception-2010": 5, "the-dark-knight-2008": 5, "the-prestige-2006": 4.5, "heat-1995": 4.5, "alien-1979": 5, "the-matrix-1999": 5 };

// The page saved on this device only, opened by someone with six ratings (so picks are ready).
//   mouse  true: a computer with a mouse. false: a phone (no hover).
async function page({ mouse = true } = {}) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const entries = Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: 1700000000000 + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, entries } }));
      window.setInterval = () => 0; // the billboard's clock: not needed here
      // The test browser has no screen, so it's told what kind of device it is.
      window.matchMedia = (q) => ({ matches: /hover:hover/.test(q) ? mouse : false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    },
  });
  const { window } = dom;
  const doc = window.document;
  await until(() => doc.querySelector("#view .shelf .card .poster"), { what: "Home's rows" });
  const point = (el, type, more = {}) => el.dispatchEvent(new window.PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "mouse", ...more }));
  const saved = () => JSON.parse(window.localStorage.getItem("moviemarkey:v1")).me;
  const hp = () => doc.querySelector("#hp-layer .hp:not(.out)");
  // Rest the mouse on a movie's poster until its card opens. The page can redraw while
  // we wait (the poster is swapped for a fresh copy); a real mouse is still on top of the
  // new one, so here we point again.
  const rest = async (id) => {
    for (let tries = 0; tries < 10; tries++) {
      const poster = doc.querySelector(`#view .card > .poster[data-open="${id}"]`);
      if (poster) point(poster, "pointerover");
      const card = await until(hp, { timeout: DWELL.first + 250, what: "the preview card" }).catch(() => null);
      if (card) return card;
    }
    assert.fail("the preview card never opened");
  };
  return { window, doc, errors, point, saved, hp, rest };
}

// A poster in Home's rows for a movie that isn't on a list yet.
const freshPoster = (doc) => [...doc.querySelectorAll("#view .shelf .card > .poster")].find((p) => !RATED[p.dataset.open]);

test("pointing at a poster opens a card with the movie, its buttons and its genres", async () => {
  const { window, doc, errors, point, hp, rest } = await page();
  const poster = freshPoster(doc);
  const id = poster.dataset.open;
  const title = poster.querySelector(".pt").textContent; // the spoken name adds the year
  point(poster, "pointerover");
  assert.equal(hp(), null, "not straight away: you have to rest on it");
  const card = await rest(id);
  assert.equal(card.dataset.id, id);
  assert.equal(card.querySelector(".hp-title").textContent, title);
  assert.ok(card.querySelector(`.hp-btns [data-status="want"][data-id="${id}"]`), "Mark it");
  assert.ok(card.querySelector(`.hp-btns [data-status="watched"][data-id="${id}"]`), "Watched");
  assert.ok(card.querySelector(`.hp-btns [data-action="hide"][data-id="${id}"]`), "Not interested");
  assert.ok(card.querySelector(`.hp-btns [data-open="${id}"]`), "More info");
  assert.ok(card.querySelectorAll(".hp-genres span").length >= 1, "its genres");
  assert.match(card.querySelector(".hp-facts").textContent, /\d{4}/, "its year");
  assert.equal(card.querySelector("iframe"), null, "nothing from YouTube just for pointing");
  for (const b of card.querySelectorAll("button")) assert.ok(b.getAttribute("aria-label"), "every button has a name");
  assert.ok(!card.closest("#view"), "the card lives outside the tab, so a redraw can't wipe it");
  assert.deepEqual(errors, []);
  window.close();
});

test("Mark it, Watched and the stars all work from the card, which stays open", async () => {
  const { window, doc, errors, saved, hp, rest } = await page();
  const id = freshPoster(doc).dataset.open;
  const card = await rest(id);

  card.querySelector('[data-status="want"]').click();
  await until(() => saved().entries[id]?.s === "want", { what: "the Mark to be saved" });
  await until(() => card.querySelector(".hp-btn.on"), { what: "the button to turn into a gold tick" });
  assert.ok(hp(), "still open after the page redrew underneath");
  assert.equal(card.querySelector('[data-action="hide"]'), null, "a Marked movie has no Not interested");

  card.querySelector(".hp-btn.on").click();
  await until(() => !saved().entries[id], { what: "pressing the tick to unmark it" });
  await until(() => card.querySelector('[data-status="want"]'), { what: "Mark it to come back" });

  card.querySelector('[data-status="watched"]').click();
  await until(() => card.querySelector(".hp-rate [data-rate]"), { what: "the stars to appear" });
  assert.equal(card.querySelector('[data-status="want"]'), null, "a watched movie can't be moved back to Marked from here");
  card.querySelector('.hp-rate [data-rate="4.5"]').click();
  await until(() => saved().entries[id]?.r === 4.5, { what: "the rating to be saved" });
  await until(() => /4\.5 \/ 5/.test(card.querySelector(".star-n")?.textContent || ""), { what: "the card to show the rating" });
  assert.deepEqual(errors, []);
  window.close();
});

test("sliding past a poster doesn't open anything, and leaving the card closes it", async (t) => {
  const { window, doc, errors, point, hp, rest } = await page();
  const poster = freshPoster(doc);
  const card = await rest(poster.dataset.open);
  card.dispatchEvent(new window.PointerEvent("pointerleave", { pointerType: "mouse" }));
  await until(() => !hp(), { what: "the card to close" });
  await until(() => !doc.querySelector("#hp-layer .hp"), { what: "the card to be taken off the page" });

  // In fake time (wait.js): past the whole wait for a card, and none opened.
  const clock = fakeClock(t);
  const other = freshPoster(doc);
  point(other, "pointerover");
  point(other, "pointerout", { relatedTarget: doc.body });
  await clock.advance(DWELL.first + 150);
  assert.equal(hp(), null, "the mouse had already moved on");
  clock.stop();
  assert.deepEqual(errors, []);
  window.close();
});

test("Not interested closes the card, More info opens the movie, Esc closes the card", async (t) => {
  const { window, doc, errors, point, saved, hp, rest } = await page();
  let poster = freshPoster(doc);
  let id = poster.dataset.open;
  let card = await rest(id);
  card.querySelector('[data-action="hide"]').click();
  await until(() => saved().hidden?.[id], { what: "Not interested to be saved" });
  await until(() => !hp(), { what: "the card to close with its movie" });

  poster = freshPoster(doc);
  id = poster.dataset.open;
  card = await rest(id);
  doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await until(() => !hp(), { what: "Esc to close it" });

  card = await rest(id);
  card.querySelector(".hp-more").click();
  await until(() => doc.querySelector("#sheet .sheet"), { what: "the movie's page" });
  assert.equal(doc.querySelector("#sheet #sheet-title").textContent, poster.querySelector(".pt").textContent);
  await until(() => !doc.querySelector("#hp-layer .hp"), { what: "the card to step aside" });
  // With a movie open on top, pointing at posters behind it does nothing (fake time, wait.js).
  const clock = fakeClock(t);
  point(freshPoster(doc), "pointerover");
  await clock.advance(DWELL.first + 150);
  assert.equal(hp(), null);
  clock.stop();
  assert.deepEqual(errors, []);
  window.close();
});

test("phones and finger taps never get a preview", async (t) => {
  // In fake time (wait.js): past the whole wait for a card, and none opened.
  const phone = await page({ mouse: false });
  let clock = fakeClock(t);
  phone.point(freshPoster(phone.doc), "pointerover");
  await clock.advance(DWELL.first + 150);
  assert.equal(phone.hp(), null, "no mouse, no card");
  clock.stop();
  phone.window.close();

  // A touch-screen laptop: there IS a mouse, but this was a finger.
  const laptop = await page();
  clock = fakeClock(t);
  laptop.point(freshPoster(laptop.doc), "pointerover", { pointerType: "touch" });
  await clock.advance(DWELL.first + 150);
  assert.equal(laptop.hp(), null, "a finger taps to open the movie instead");
  clock.stop();
  assert.deepEqual(laptop.errors, []);
  laptop.window.close();
});

test("the trailer only loads after you press its button", async () => {
  const { previewMedia } = await import("../../src/ui/hover-preview.js");
  const m = { id: "heat-1995", title: "Heat", genres: ["Crime"] };
  const ctx = (details) => ({ state: { details: new Map(details ? [["heat-1995", details]] : []) } });
  const none = previewMedia(ctx(null), m);
  assert.ok(!/data-hp="trailer"/.test(none), "no trailer saved: no button");
  const has = previewMedia(ctx({ trailer: "dQw4w9WgXcQ" }), m);
  assert.match(has, /data-hp="trailer" data-v="dQw4w9WgXcQ"/);
  assert.ok(!/iframe|youtube/.test(has), "the card itself carries nothing from YouTube");
  const odd = previewMedia(ctx({ trailer: '"><script>' }), m);
  assert.ok(!/data-hp="trailer"/.test(odd), "an odd trailer id is dropped");
  // The policy's promise: nothing is sent to YouTube until you tap the button.
  const policy = await readFile(new URL("../../site/privacy.html", import.meta.url), "utf8");
  assert.match(policy, /Nothing is sent to either until you tap the button/);
});
