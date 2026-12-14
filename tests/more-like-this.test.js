// "More like this", tested in the real built page (dist/v2/index.html): the row inside a
// movie's page, tapping a poster in it, and the movies that must never show there.
// The picking itself (closest first, the 4-per-director limit) is in tests/rows.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { testPage } from "./built-page.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DARK_KNIGHT = "the-dark-knight-2008";
const BATMAN_BEGINS = "batman-begins-2005"; // same director, same lead: the closest match
const PRESTIGE = "the-prestige-2006";       // would be 2nd in the row

// The page with no database: everything is saved on this device only.
// saved: what this device already holds (your settings, say).
async function page(saved = null) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { if (saved) window.localStorage.setItem("moviemarkey:v1", JSON.stringify(saved)); },
  });
  await wait(200);
  return { window: dom.window, doc: dom.window.document, errors };
}
const title = (doc) => doc.querySelector("#sheet-title")?.textContent;
const row = (doc) => [...doc.querySelectorAll("#sheet #row-more .card .poster")].map((p) => p.dataset.open);

test("a movie's page has a More like this row, and tapping a poster opens that movie", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await wait(300); // the bottom rows come a moment after the page (ui/sheet.js)
  assert.equal(title(doc), "The Dark Knight");
  assert.equal(doc.querySelector("#sheet .shelf h3")?.textContent, "More like this");

  const shown = row(doc);
  assert.equal(shown.length, 12, "12 movies");
  assert.equal(new Set(shown).size, 12, "no movie twice");
  assert.ok(!shown.includes(DARK_KNIGHT), "never the movie you're already looking at");
  assert.equal(shown[0], BATMAN_BEGINS, "the closest match is first");
  assert.equal(doc.querySelector("#sheet #row-more .cap").textContent, "Same director", "each poster says why it's there");
  assert.ok(doc.querySelector("#sheet #row-more .card [data-status='want']"), "Mark it works straight from the row");

  // Tap the first poster: that movie opens in place of this one, with its own row.
  doc.querySelector(`#sheet #row-more [data-open="${BATMAN_BEGINS}"]`).click();
  await wait(300); // the bottom rows come a moment after the page (ui/sheet.js)
  assert.equal(title(doc), "Batman Begins");
  assert.ok(row(doc).includes(DARK_KNIGHT), "and its row leads back");
  assert.ok(!row(doc).includes(BATMAN_BEGINS));
  assert.deepEqual(errors, []);
  window.close();
});

test("Not interested takes a movie out of every More like this row", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await wait(300); // the bottom rows come a moment after the page (ui/sheet.js)
  doc.querySelector(`#sheet #row-more [data-open="${BATMAN_BEGINS}"]`).click();
  await wait(300); // the bottom rows come a moment after the page (ui/sheet.js)
  doc.querySelector(`#sheet [data-action="hide"][data-id="${BATMAN_BEGINS}"]`).click(); // Not interested (closes it)
  await wait(400);

  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await wait(300); // the bottom rows come a moment after the page (ui/sheet.js)
  const shown = row(doc);
  assert.ok(!shown.includes(BATMAN_BEGINS), "the movie you're not interested in is gone");
  assert.equal(shown.length, 12, "and the next closest movie took its place");
  assert.deepEqual(errors, []);
  window.close();
});

test("movies on your exclude lists never show in More like this", async () => {
  const exclude = { people: ["Tom Hardy"], genres: ["Horror"], movies: [PRESTIGE] };
  const { window, doc, errors } = await page({ me: { joinedAt: 1, welcomed: true, settings: { exclude } } });
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await wait(300); // the bottom rows come a moment after the page (ui/sheet.js)
  const shown = row(doc);
  assert.equal(shown.length, 12);
  assert.ok(!shown.includes(PRESTIGE), "an excluded movie");
  assert.ok(!shown.includes("the-dark-knight-rises-2012"), "a movie with an excluded actor (Tom Hardy)");
  assert.ok(shown.includes(BATMAN_BEGINS), "everything else still shows");
  assert.deepEqual(errors, []);
  window.close();
});

// Speed on old phones: the movie's page shows first, its two bottom rows a moment later.
test("opening a movie shows its page first and its bottom rows right after", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await wait(40);
  assert.equal(title(doc), "The Dark Knight", "the page is up");
  assert.ok(doc.querySelector("#sheet .sh-later"), "with a spot for the rows");
  await wait(400);
  assert.ok(doc.querySelector("#sheet #row-more"), "then More like this arrives");
  assert.equal(doc.querySelector("#sheet .sh-later"), null);
  assert.deepEqual(errors, []);
  window.close();
});

// Waits for something to be on the page (a slow machine takes its time), then hands it over.
const until = async (find, what) => {
  for (let end = Date.now() + 20000; Date.now() < end; await wait(25)) { const v = find(); if (v) return v; }
  throw new Error(`timed out waiting for ${what}`);
};

// The rows are put INTO the page that's showing (ui/sheet-later.js), not by drawing the
// whole page a second time: that second draw was the longest freeze of opening a movie.
test("the bottom rows go into the page already showing: nothing else on it is drawn again", async () => {
  const { window, doc, errors } = await page();
  (await until(() => doc.querySelector(`[data-open="${DARK_KNIGHT}"]`), "the movie's poster")).click();
  const sheet = await until(() => doc.querySelector("#movie-sheet"), "the movie's page");
  const heading = doc.querySelector("#sheet-title");
  assert.ok(heading && doc.querySelector("#sheet .sh-later"));
  await until(() => row(doc).length === 12, "More like this");
  assert.equal(doc.querySelector("#sheet .sh-later"), null, "in place of the waiting spot");
  assert.equal(doc.querySelector("#movie-sheet"), sheet, "the page is the very same element");
  assert.equal(doc.querySelector("#sheet-title"), heading, "and so is everything on it");
  assert.equal(doc.querySelector("#sheet #row-more").parentElement, doc.querySelector("#sheet .sh-later, #sheet #row-more").parentElement);
  // The app knows what's on the page now: later redraws (the tab catching up) change nothing.
  const more = doc.querySelector("#sheet #row-more");
  await wait(1900);
  assert.equal(doc.querySelector("#movie-sheet"), sheet, "a later redraw doesn't put the page back again");
  assert.equal(doc.querySelector("#sheet #row-more"), more);
  // A real change (Mark it) redraws the page, rows included, in one go.
  doc.querySelector(`#sheet .sh-acts [data-status="want"], #sheet [data-action="mark"][data-id="${DARK_KNIGHT}"]`)?.click();
  await wait(200);
  assert.equal(row(doc).length, 12, "the rows are still there after a change to the page");
  assert.deepEqual(errors, []);
  window.close();
});

test("a movie opened a second time is quick again: page first, rows a moment later", async () => {
  const { window, doc, errors } = await page();
  for (const round of [1, 2]) {
    (await until(() => doc.querySelector(`#view [data-open="${DARK_KNIGHT}"]`), "the movie's poster on Home")).click();
    await until(() => doc.querySelector("#movie-sheet"), "the movie's page");
    assert.ok(doc.querySelector("#sheet .sh-later"), `round ${round}: the page shows with a spot for its rows`);
    await until(() => row(doc).length === 12, `round ${round}: the rows`);
    doc.querySelector('#sheet .x[data-action="close"]').click();
    await until(() => !doc.querySelector("#movie-sheet"), "the page to close");
  }
  assert.deepEqual(errors, []);
  window.close();
});

// Opening a movie is often the first tap of a visit. Two slow first-time jobs are kept out of it.
test("the sound maker is switched on at the first touch, before the tap counts (and not at all when muted)", async () => {
  const open = async (device) => {
    const html = await testPage();
    let made = 0;
    const dom = new JSDOM(html, {
      url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
      beforeParse(window) {
        if (device) window.localStorage.setItem("moviemarkey:device", JSON.stringify(device));
        window.AudioContext = class { constructor() { made += 1; this.state = "running"; } };
      },
    });
    await wait(200);
    const touch = () => dom.window.document.body.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
    return { window: dom.window, touch, made: () => made };
  };
  const on = await open(null);
  assert.equal(on.made(), 0, "nothing before a touch");
  on.touch();
  assert.equal(on.made(), 1, "the first touch switches it on");
  on.touch();
  assert.equal(on.made(), 1, "once");
  on.window.close();
  const muted = await open({ muted: true });
  muted.touch();
  assert.equal(muted.made(), 0, "sounds off: never switched on");
  muted.window.close();
});
