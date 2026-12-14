// Markey's tutorial (ui/tutorial.js, NOD-457): a brand-new account plays through it on
// practice data, nothing lands in the Library, and only "toured" is saved.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { needsTutorial, practicePicks, lines } from "../src/ui/tutorial.js";
import { CATALOG } from "../src/data/movies.js";
import { validatePerson } from "../src/logic/validate.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(seed) {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const { window } = new JSDOM(html, {
    url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.localStorage.setItem("moviemarkey:device", JSON.stringify({ reduceMotion: true, muted: true }));
      if (seed) w.localStorage.setItem("moviemarkey:v1", JSON.stringify(seed));
    },
  });
  await wait(250);
  return { window, doc: window.document, errors };
}

test("tutorial: only brand-new accounts get it on their own", () => {
  assert.equal(needsTutorial(validatePerson({})), true);
  assert.equal(needsTutorial(validatePerson({ toured: true })), false);
  assert.equal(needsTutorial(validatePerson({ welcomed: true })), false, "people from before the tutorial skip it");
  assert.equal(needsTutorial(validatePerson({ blankCanvas: true })), false);
  assert.equal(needsTutorial(validatePerson({ entries: { "heat-1995": { s: "want", at: 1 } } })), false);
  assert.equal(validatePerson({ toured: "yes" }).toured, false, "only a real true counts");
});

test("tutorial: one practice rating gets real picks, and Markey changes his tune for a low one", () => {
  const id = CATALOG.find((m) => m.title === "Inception").id;
  const picks = practicePicks(CATALOG, id, 5);
  assert.equal(picks.length, 6);
  assert.ok(!picks.some((m) => m.id === id), "not the movie you just rated");
  assert.match(lines({ step: "picks", r: 1 }).text, /steer away/);
  assert.doesNotMatch(lines({ step: "picks", r: 5 }).text, /steer away/);
  assert.match(lines({ step: "mark" }, "<b>x</b>").text, /&lt;b&gt;x/, "the title is escaped");
});

test("tutorial: a new account plays it through, nothing is saved but 'toured', and Home's quick start follows", async () => {
  const { window, doc, errors } = await open(null);
  const tut = doc.querySelector("#tut");
  const click = (sel) => { const el = tut.querySelector(sel); assert.ok(el, `${sel} is there`); el.click(); };
  assert.equal(tut.hidden, false, "it opens by itself");
  assert.equal(tut.getAttribute("aria-modal"), "true");
  assert.equal(tut.querySelector(".tut-x")?.textContent, "Skip", "Skip is there from the first screen");
  click('[data-tut="start"]');
  const q = tut.querySelector("#tut-q");
  assert.ok(q, "a search box");
  assert.equal(doc.activeElement, q, "the cursor is in it");
  q.value = "incepti";
  q.dispatchEvent(new window.Event("input", { bubbles: true }));
  const typed = tut.querySelector("#tut-q");
  typed.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(tut.hidden, false, "Esc in the search box clears it, it doesn't skip the tutorial");
  assert.equal(tut.querySelector("#tut-q").value, "");
  tut.querySelector("#tut-q").value = "incepti";
  tut.querySelector("#tut-q").dispatchEvent(new window.Event("input", { bubbles: true }));
  const first = tut.querySelector(".tut-grid [data-open]");
  assert.match(first.getAttribute("aria-label"), /Inception/);
  first.click();
  assert.equal(doc.querySelector("#sheet .sheet"), null, "the real movie page did not open");
  assert.match(tut.querySelector(".tut-bubble").textContent, /Inception/);
  assert.ok(tut.querySelector('[data-tut="watched"][disabled]'), "Watched waits its turn");
  click('[data-tut="mark"]');
  click('[data-tut="watched"]');
  click('[data-rate="4.5"]');
  await wait(30);
  assert.equal(tut.querySelectorAll(".tut-picks [data-open]").length, 6, "six picks from one rating");
  assert.equal(tut.querySelectorAll(".tut-dots li.done").length, 4);
  click('[data-tut="next"]');
  assert.match(tut.textContent, /read all of each other.s reviews/);
  click('[data-tut="next"]');
  assert.match(tut.textContent, /your turn/i);
  click('[data-tut="done"]');
  await wait(100);
  assert.equal(tut.hidden, true, "it closes");
  assert.ok(doc.querySelector(".quick"), "Home's quick start is next");
  assert.equal(doc.querySelector(".welcome"), null, "no second welcome card: Markey already said hi");
  assert.doesNotMatch(doc.querySelector(".quick").textContent, /Hi, I'm Markey/);
  let saved = null;
  for (const end = Date.now() + 10_000; Date.now() < end && !saved?.me?.toured; await wait(25)) saved = JSON.parse(window.localStorage.getItem("moviemarkey:v1"));
  assert.equal(saved.me.toured, true);
  assert.deepEqual(saved.me.entries || {}, {}, "the practice marks never reached the Library");
  assert.deepEqual(errors, []);
  window.close();
});

test("tutorial: Skip on the first screen closes it for good and lands on the quick start", async () => {
  const { window, doc, errors } = await open(null);
  const tut = doc.querySelector("#tut");
  assert.equal(tut.hidden, false);
  tut.querySelector(".tut-x").click();
  await wait(100);
  assert.equal(tut.hidden, true, "it closes");
  assert.ok(doc.querySelector(".quick"), "the quick start is there");
  assert.equal(doc.querySelector(".welcome"), null, "and no extra welcome card");
  let saved = null;
  for (const end = Date.now() + 10_000; Date.now() < end && !saved?.me?.toured; await wait(25)) saved = JSON.parse(window.localStorage.getItem("moviemarkey:v1"));
  assert.equal(saved.me.toured, true, "skipped counts as done, so it doesn't come back");
  assert.deepEqual(errors, []);
  window.close();
});

test("tutorial: someone who's done it doesn't see it, but can replay it from Settings and close it", async () => {
  const { window, doc, errors } = await open({ me: { joinedAt: 1, toured: true, entries: {} } });
  const tut = doc.querySelector("#tut");
  assert.equal(tut.hidden, true);
  doc.querySelector(".gear").click();
  await wait(50);
  doc.querySelector('[data-action="tutorial-open"]').click();
  await wait(50);
  assert.equal(tut.hidden, false, "Replay opens it");
  assert.equal(doc.querySelector(".side"), null, "Settings closed");
  tut.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(tut.hidden, true, "Esc closes a replay");
  assert.deepEqual(errors, []);
  window.close();
});

test("Settings: Edit my taste starter opens the starter (it used to do nothing from the sidebar)", async () => {
  const { window, doc, errors } = await open({ me: { joinedAt: 1, toured: true, entries: {} } });
  doc.querySelector(".gear").click();
  await wait(50);
  doc.querySelector('#sheet .side [data-action="starter-open"]').click();
  await wait(50);
  assert.equal(doc.querySelector("#sheet .side.set"), null, "Settings closed");
  assert.ok(doc.querySelector('#sheet [data-action="starter-save"], #sheet .starter'), "the taste starter is open");
  assert.deepEqual(errors, []);
  window.close();
});
