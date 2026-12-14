// Snappy taps (NOD-477): marking a movie lights its button at once, and the tab hidden under
// a movie's page isn't rebuilt on every tap. Loads the real built page (dist/index.html).
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM as RealJSDOM, VirtualConsole } from "jsdom";

// Every page a test opens is closed when that test ends, pass or fail (see page.test.js).
const openPages = [];
class JSDOM extends RealJSDOM {
  constructor(...args) { super(...args); openPages.push(this.window); }
}
afterEach(() => { for (const w of openPages.splice(0)) w.close(); });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ID = "inception-2010";

async function openPage() {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const doc = dom.window.document;
  await wait(200);
  doc.querySelector('[data-action="welcome-done"]')?.click();
  await wait(50);
  const shown = async (sel) => {
    for (const end = Date.now() + 5000; Date.now() < end; await wait(10)) {
      const el = doc.querySelector(sel);
      if (el) return el;
    }
    assert.fail(`${sel} never showed up`);
  };
  // Opens a movie's page the way a tap on its poster does.
  const openMovie = async (id) => {
    const b = doc.createElement("button");
    b.dataset.open = id;
    doc.body.append(b);
    b.click();
    b.remove();
    return shown('#sheet .status [data-status="want"]');
  };
  return { window: dom.window, doc, errors, shown, openMovie };
}

test("Mark it lights up the moment it's tapped, then the redraw shows it as Marked", async () => {
  const { errors, openMovie, shown } = await openPage();
  const mark = await openMovie(ID);
  assert.equal(mark.getAttribute("aria-pressed"), "false");
  mark.click();
  // Straight after the tap, before any redraw: the same button is already lit.
  assert.ok(mark.classList.contains("snap-on"), "the tapped button should light up at once");
  await shown('#sheet .status [data-status="want"][aria-pressed="true"]');
  assert.deepEqual(errors, []);
});

test("a star lights up at once too", async () => {
  const { doc, errors, openMovie, shown } = await openPage();
  await openMovie(ID);
  doc.querySelector('#sheet [data-status="watched"]').click();
  const four = await shown('#sheet [data-rate="4"]');
  four.click();
  const stars = [...four.closest(".stars").querySelectorAll(".star")];
  assert.deepEqual(stars.map((s) => s.classList.contains("full")), [true, true, true, true, false]);
  await shown('#sheet [data-rate="4"][aria-pressed="true"]');
  assert.deepEqual(errors, []);
});

test("the tab under a movie's page waits, then catches up when the page closes", async () => {
  const { doc, errors, openMovie } = await openPage();
  const mark = await openMovie(ID);
  await wait(50);
  // What Home shows, as HTML. (Not "is its first element a new one?": since NOD-516 a redraw
  // changes only the pieces that differ, so the first element usually stays the same one.)
  const home = () => doc.querySelector("#view").innerHTML;
  // Home must have finished its own redraws first (a busy test machine can still be at it).
  for (let last = null, end = Date.now() + 5000; Date.now() < end && last !== home(); await wait(120)) last = home();
  const before = home();
  assert.ok(mark, "the movie's page has a Mark it button");
  // Asked for again: the movie's page has drawn its lower rows by now, which made a new button.
  doc.querySelector('#sheet .status [data-status="want"]').click();
  await wait(100);
  assert.equal(home(), before, "Home under the movie's page shouldn't be redrawn for one tap");
  doc.querySelector('#sheet [data-action="close"]').click();
  // Asks again until Home has caught up (up to 5 seconds), instead of one fixed wait: GitHub's
  // 2-core test machine was sometimes slower than the wait, and the test failed at random.
  for (const end = Date.now() + 5000; Date.now() < end && (doc.querySelector("#sheet .sheet") || home() === before); await wait(10));
  assert.notEqual(home(), before, "Home should catch up once the movie's page is closed");
  assert.deepEqual(errors, []);
});

test("press styles: instant, themed, and calm when motion is off", async () => {
  const css = await readFile(new URL("../src/styles/snappy.css", import.meta.url), "utf8");
  const page = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  assert.ok(page.includes(".btn.snap-on,.qbtn.snap-on"), "snappy.css must be in the built page");
  assert.match(css, /transition-duration:0s/, "pressing shows at once");
  assert.match(css, /prefers-reduced-motion:reduce/, "the device's reduce-motion setting is honoured");
  assert.match(css, /\.calm /, "Reduce animations is honoured");
  assert.match(css, /\.snap-on\{background:var\(--red\)/, "the lit colour follows the theme");
  assert.doesNotMatch(css, /[^-]transform\s*:/, "use scale, so a press never replaces an element's own transform");
});
