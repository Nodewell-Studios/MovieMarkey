// Home's small touches, tested in the real built page (dist/index.html): the billboard's
// arrows, arrow keys and filling dot; arrow keys along a row; the "Because you loved" title
// opening its movie; Undo after Not interested; and movie lengths written "2h 14m".
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { runtimeText } from "../src/ui/shelves.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const RATED = { "inception-2010": 5, "the-dark-knight-2008": 5, "the-prestige-2006": 4.5, "heat-1995": 4.5, "alien-1979": 5, "the-matrix-1999": 5 };

// The page saved on this device only, opened by someone with six ratings (so picks are ready).
async function page() {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const clocks = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      const entries = Object.fromEntries(Object.entries(RATED).map(([id, r], i) => [id, { s: "watched", r, at: 1700000000000 + i }]));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, friendTipDone: true, entries } }));
      window.setInterval = (fn, ms) => { clocks.push({ fn, ms }); return 0; };
    },
  });
  await wait(250);
  const doc = dom.window.document;
  const key = (el, k) => el.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  return {
    window: dom.window, doc, errors, key,
    showing: () => [...doc.querySelectorAll(".bb-slide")].findIndex((s) => s.classList.contains("on")),
    pass: (seconds) => { for (const c of clocks) for (let t = 0; t < seconds * 1000; t += c.ms) c.fn(); },
  };
}

test("movie lengths read like a streaming site", () => {
  assert.equal(runtimeText(134), "2h 14m");
  assert.equal(runtimeText(120), "2h");
  assert.equal(runtimeText(45), "45m");
  assert.equal(runtimeText(0), "");
  assert.equal(runtimeText(undefined), "");
});

test("billboard: arrows and arrow keys change the pick, and the dot fills as time runs", async () => {
  const { window, doc, errors, key, showing, pass } = await page();
  assert.match(doc.querySelector(".bb-slide.on .hero-meta").textContent, /\d+h( \d+m)?|\d+m/, "the length is written 2h 14m");
  doc.querySelector('[data-bbstep="1"]').click();
  assert.equal(showing(), 1);
  doc.querySelector('[data-bbstep="-1"]').click();
  doc.querySelector('[data-bbstep="-1"]').click();
  assert.equal(showing(), 4, "going back from the first pick wraps to the last");

  // The keyboard: focus stays on the same button, on the pick that's now showing.
  const info = doc.querySelector(".bb-slide.on .hero-t-go");
  info.focus();
  key(info, "ArrowRight");
  assert.equal(showing(), 0);
  assert.ok(doc.activeElement.closest(".bb-slide.on"), "the keyboard followed to the new pick");
  assert.equal(doc.activeElement.dataset.open, doc.querySelector(".bb-slide.on").dataset.pick);
  // Arrow keys anywhere else leave the billboard alone.
  doc.activeElement.blur();
  key(doc.body, "ArrowRight");
  assert.equal(showing(), 0);

  const p = () => Number(doc.querySelector(".billboard").style.getPropertyValue("--p"));
  pass(1);
  const early = p();
  pass(4);
  assert.ok(early > 0 && p() > early && p() <= 1, "the dot fills up as the 8 seconds run");
  assert.ok([...doc.querySelectorAll(".bb-dot")].every((d) => d.title), "each dot names its movie");
  assert.deepEqual(errors, []);
  window.close();
});

test("rows: arrow keys step along the posters, and a row's movie title opens that movie", async () => {
  const { window, doc, errors, key } = await page();
  const posters = [...doc.querySelectorAll("#row-recs .card .poster")];
  posters[0].focus();
  key(posters[0], "ArrowRight");
  assert.equal(doc.activeElement, posters[1]);
  key(posters[1], "ArrowLeft");
  key(posters[0], "ArrowLeft");
  assert.equal(doc.activeElement, posters[0], "nothing before the first poster: it stays put");

  const seed = doc.querySelector(".shelf-h .seed");
  assert.ok(seed, "a Because you loved row links its movie");
  seed.click();
  await wait(80);
  assert.ok(doc.querySelector("#sheet .sheet"), "the movie opened");
  assert.ok(doc.querySelectorAll(".shelf-h .pages").length > 3, "every row has a spot for its page dashes");
  assert.deepEqual(errors, []);
  window.close();
});

test("Not interested can be undone from Home", async () => {
  const { window, doc, errors } = await page();
  assert.equal(doc.querySelector(".undo"), null);
  const id = doc.querySelector(".bb-slide.on").dataset.pick;
  doc.querySelector(".bb-slide.on [data-action='hide']").click();
  await wait(80);
  assert.ok(![...doc.querySelectorAll(".bb-slide")].some((s) => s.dataset.pick === id), "it left the picks");
  const undo = doc.querySelector(".undo [data-action='unhide']");
  assert.equal(undo?.dataset.id, id);
  undo.click();
  await wait(80);
  assert.equal(doc.querySelector(".undo"), null, "the offer goes away once used");
  assert.ok([...doc.querySelectorAll(".bb-slide")].some((s) => s.dataset.pick === id), "and the movie is back in the picks");
  assert.deepEqual(errors, []);
  window.close();
});
