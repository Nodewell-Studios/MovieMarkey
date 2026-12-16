// Keyboard shortcuts, tested in the real built page (dist/site/index.html):
//   /  jumps to the search box      M  Marks the open movie      Esc  closes
// and, just as important, none of them fire while you're typing in a box.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { shortcutKey, isTyping } from "../../src/ui/shortcuts.js";
import { testPage, homeReady, tabReady } from "../built-page.js";
import { pause, until } from "../wait.js";

// Waits until `check()` is true (up to 3 seconds). GitHub's test machines are slow, and a
// fixed short wait was sometimes over before the page had moved the cursor.
const MOVIE = "the-dark-knight-2008";
// The movie as saved on this device (no fakeDb: saves go to localStorage, 500 ms after a tap).
const saved = (window) => JSON.parse(window.localStorage.getItem("moviemarkey:v1") || "{}").me?.entries?.[MOVIE];

// The page with no database: everything is saved on this device only.
async function page() {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented: HTMLCanvasElement/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  await homeReady(dom.window.document);
  return { window: dom.window, doc: dom.window.document, errors };
}
// Press a key. `on` is where the cursor is (the page itself unless a box is given).
function press(window, key, { on = window.document.body, ...more } = {}) {
  const ev = new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
  on.dispatchEvent(ev);
  return ev;
}
// null once the movie is Watched: the Mark button is hidden then.
const marked = (doc) => doc.querySelector('#sheet .status [data-status="want"]')?.getAttribute("aria-pressed") ?? null;

test("which key presses count as shortcuts", () => {
  const on = (tag) => ({ closest: (sel) => (sel.split(", ").includes(tag) ? {} : null) });
  assert.equal(shortcutKey({ key: "/", target: on("body") }), "/");
  assert.equal(shortcutKey({ key: "m", target: on("body") }), "m");
  assert.equal(shortcutKey({ key: "M", target: on("button") }), "m", "Shift or Caps Lock still counts");
  assert.equal(shortcutKey({ key: "x", target: on("body") }), "", "other keys are left alone");
  for (const box of ["input", "textarea", "select"]) {
    assert.equal(isTyping(on(box)), true);
    assert.equal(shortcutKey({ key: "m", target: on(box) }), "", `no shortcut while in a ${box}`);
    assert.equal(shortcutKey({ key: "/", target: on(box) }), "", `no shortcut while in a ${box}`);
  }
  for (const held of ["ctrlKey", "metaKey", "altKey", "repeat"]) {
    assert.equal(shortcutKey({ key: "m", target: on("body"), [held]: true }), "", `${held} is not a shortcut`);
  }
  assert.equal(shortcutKey({ key: "m", target: null }), "m", "a key press with no target doesn't crash");
});

test("/ jumps to the search box from any tab, and is just a letter while typing", async () => {
  const { window, doc, errors } = await page();
  assert.notEqual(window.location.hash, "#search");
  const ev = press(window, "/");
  assert.ok(ev.defaultPrevented, "the / itself must not land in the search box");
  await until(() => doc.activeElement?.id === "q");
  assert.equal(window.location.hash, "#search", "the Search tab opens");
  assert.equal(doc.activeElement?.id, "q", "the cursor is in the search box");

  // Typing a "/" in the box is just typing.
  const q = doc.querySelector("#q");
  q.value = "alien";
  q.dispatchEvent(new window.Event("input", { bubbles: true }));
  await until(() => /alien/.test(doc.querySelector("#view .results h2")?.textContent || ""), { what: "the results for alien" });
  assert.equal(press(window, "/", { on: doc.querySelector("#q") }).defaultPrevented, false, "a / typed in the box is left alone");

  // Already on Search with the cursor elsewhere: / comes back and selects the old search.
  doc.querySelector("#q").blur();
  press(window, "/");
  await until(() => doc.activeElement?.id === "q");
  assert.equal(doc.activeElement?.id, "q");
  assert.equal(doc.activeElement.value, "alien", "the old search is still there");
  assert.deepEqual([doc.activeElement.selectionStart, doc.activeElement.selectionEnd], [0, 5], "selected, so typing replaces it");
  assert.deepEqual(errors, []);
  window.close();
});

test("M Marks the open movie, M again unmarks it, and / closes the movie to search", async () => {
  const { window, doc, errors } = await page();
  press(window, "m");
  await pause(50);
  assert.equal(doc.querySelector("#sheet").children.length, 0, "with no movie open, M does nothing");

  doc.querySelector(`[data-open="${MOVIE}"]`).click();
  await pause(50);
  assert.equal(marked(doc), "false");
  press(window, "m");
  await pause(50);
  assert.equal(marked(doc), "true", "M Marks it"); // (the toast here is the "first Mark" achievement)

  // Browser combos and a held-down key are not shortcuts.
  press(window, "m", { metaKey: true });
  press(window, "m", { ctrlKey: true });
  press(window, "m", { repeat: true });
  await pause(50);
  assert.equal(marked(doc), "true", "Cmd+M, Ctrl+M and a held M change nothing");

  press(window, "M");
  await pause(50);
  assert.equal(marked(doc), "false", "M again unmarks it");
  assert.equal(doc.querySelector("#toast").textContent, "Unmarked");

  press(window, "m");
  await pause(50);
  const ev = press(window, "/");
  assert.ok(ev.defaultPrevented);
  await until(() => doc.querySelector("#sheet").children.length === 0 && doc.activeElement?.id === "q", { what: "the movie to close and the cursor to reach the search box" });
  await until(() => saved(window)?.s === "want", { what: "the Mark to be saved" });
  assert.deepEqual(errors, []);
  window.close();
});

test("shortcuts stay quiet while typing a review, and M never wipes a rating", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector(`[data-open="${MOVIE}"]`).click();
  await pause(50);
  doc.querySelector('[data-status="watched"]').click();
  await pause(50);
  doc.querySelector('[data-rate="4.5"]').click();
  await pause(50);

  // Typing "m" and "/" in the review box.
  const review = doc.querySelector(`#review-${MOVIE}`);
  review.focus();
  press(window, "m", { on: review });
  const slash = press(window, "/", { on: review });
  await pause(100);
  assert.equal(slash.defaultPrevented, false, "a / in a review is just a /");
  assert.notEqual(window.location.hash, "#search", "typing / in a review doesn't jump to Search");
  assert.ok(doc.querySelector("#sheet .sheet"), "the movie stays open");
  assert.equal(marked(doc), null, "typing m in a review doesn't Mark the movie (and Mark is hidden on a watched one)");
  assert.equal(doc.querySelector('#sheet [data-status="watched"]').getAttribute("aria-pressed"), "true");

  // Outside the box, M on a watched movie changes nothing: Marking it would drop the rating.
  review.blur();
  press(window, "m");
  await until(() => doc.querySelector("#toast").textContent === "You've already watched this one", { what: "the already-watched toast" });
  await until(() => saved(window)?.r === 4.5, { what: "the rating to be saved" });
  const entry = saved(window);
  assert.equal(entry.s, "watched");
  assert.equal(entry.r, 4.5, "the rating is still there");
  assert.deepEqual(errors, []);
  window.close();
});

test("/ does nothing while Settings is open, and Esc still closes", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector('[data-action="settings-open"]').click();
  await until(() => doc.querySelector("#sheet .side"));
  assert.ok(doc.querySelector("#sheet .side"), "Settings is open");
  const ev = press(window, "/");
  await pause(100);
  assert.equal(ev.defaultPrevented, false);
  assert.notEqual(window.location.hash, "#search");
  assert.ok(doc.querySelector("#sheet .side"), "Settings stays open");

  press(window, "Escape");
  await until(() => doc.querySelector("#sheet").children.length === 0, { what: "Esc to close Settings" });
  assert.deepEqual(errors, []);
  window.close();
});

test("/ then landing on another tab: the search box doesn't grab the cursor later (NOD-415)", async () => {
  const { window, doc, errors } = await page();
  press(window, "/");
  window.location.hash = "#library"; // changed your mind before Search opened
  await tabReady(doc, "library");
  assert.equal(window.location.hash, "#library");
  window.location.hash = "#search"; // a normal visit to Search, some time later
  await tabReady(doc, "search");
  assert.ok(doc.querySelector("#q"), "Search is open");
  assert.notEqual(doc.activeElement?.id, "q", "the cursor is not pulled into the search box");
  assert.deepEqual(errors, []);
  window.close();
});

// If you do this: take the ":not([contenteditable=false])" part out of isTyping
// Then this happens: a block marked contenteditable="false" counts as typing, so / and M go dead there.
test("isTyping: contenteditable=false is not typing, contenteditable=true is", async () => {
  const { window } = new JSDOM(`<div id="a" contenteditable="false"><b id="x">x</b></div><div id="b" contenteditable="true"><b id="y">y</b></div><div id="c" contenteditable><b id="z">z</b></div>`);
  const d = window.document;
  assert.equal(isTyping(d.getElementById("x")), false);
  assert.equal(isTyping(d.getElementById("y")), true);
  assert.equal(isTyping(d.getElementById("z")), true);
});
