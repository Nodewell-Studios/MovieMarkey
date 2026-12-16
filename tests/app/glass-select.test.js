// The glass dropdowns (src/ui/glass-select.js): every <select> gets a button and a glass list
// beside it, while the hidden <select> keeps the value, so everything listening for its
// "change" still hears it. Mouse and keyboard both work, the way a real list box does.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser, press } from "../helpers/browser.js";

const SORT = `<label for="sort">Sort by</label>
<select id="sort"><option value="added">Date added</option><option value="title" selected>Title</option><option value="year" disabled>Year</option><option value="rating">Rating</option></select>`;

let bound = null;
// A page with one dropdown (or the html given), drawn through glassSelects(), listening for taps and keys.
async function page(t, html = SORT) {
  const { window, document } = useBrowser(t);
  window.HTMLElement.prototype.scrollIntoView = function () {};
  const { glassSelects, bindGlassSelect } = await import("../../src/ui/glass-select.js");
  document.body.innerHTML = glassSelects(html);
  if (bound !== document) { bindGlassSelect(); bound = document; }
  const changes = [];
  document.addEventListener("change", (e) => changes.push(e.target.value));
  const q = (s) => document.querySelector(s);
  return { window, document, changes, q, glassSelects };
}

test("a <select> gets a glass button and list, and stays in the page as the value-holder", async (t) => {
  const { q } = await page(t);
  const sel = q("select#sort");
  assert.ok(sel.classList.contains("gsel-native"), "the real one is hidden, not removed");
  assert.equal(sel.getAttribute("tabindex"), "-1");
  assert.equal(sel.getAttribute("aria-hidden"), "true");
  const btn = q("#sort-btn");
  assert.equal(btn.textContent.trim(), "Title", "the button shows the chosen option");
  assert.equal(btn.getAttribute("aria-label"), "Sort by: Title", "named by its label");
  assert.equal(btn.getAttribute("aria-haspopup"), "listbox");
  const opts = [...q("#sort-list").querySelectorAll("[role=option]")];
  assert.deepEqual(opts.map((o) => o.textContent.replace("✓", "")), ["Date added", "Title", "Year", "Rating"]);
  assert.equal(opts[1].getAttribute("aria-selected"), "true");
  assert.equal(opts[1].querySelector(".gsel-tick").textContent, "✓");
  assert.equal(opts[2].getAttribute("aria-disabled"), "true");
  assert.ok(q("#sort-list").hidden, "closed until tapped");
});

test("selects that aren't plain dropdowns are left alone, and ids are made for ones without", async (t) => {
  const { document, glassSelects } = await page(t, "<p>no dropdown here</p>");
  assert.equal(glassSelects(""), "");
  assert.equal(glassSelects("<p>x</p>"), "<p>x</p>");
  const html = glassSelects(`<select multiple><option>a</option></select><select size="3"><option>b</option></select>
    <select data-native><option>c</option></select><select></select>
    <select aria-label="Genre"><option>Drama</option></select><select><option>Any</option></select>`, "p2");
  document.body.innerHTML = html;
  assert.equal(document.querySelectorAll(".gsel").length, 2, "only the two plain ones with options");
  assert.ok(document.querySelector("#gsp21-btn") && document.querySelector("#gsp22-btn"), "ids carry the part's key");
  assert.equal(document.querySelector("#gsp21-btn").getAttribute("aria-label"), "Genre: Drama");
  assert.equal(document.querySelector("#gsp22-btn").getAttribute("aria-label"), null, "no label: no name made up");
  assert.equal(glassSelects(html), html, "drawn twice: not wrapped twice");
});

test("tapping the button opens the list on the chosen option; tapping an option picks it", async (t) => {
  const { document, q, changes } = await page(t);
  q("#sort-btn").click();
  assert.equal(q("#sort-list").hidden, false);
  assert.equal(q("#sort-btn").getAttribute("aria-expanded"), "true");
  assert.equal(document.activeElement, q('[data-i="1"]'), "focus on the chosen one");
  q('[data-i="3"]').click();
  assert.equal(q("select").value, "rating");
  assert.deepEqual(changes, ["rating"], "the <select>'s own change event fires");
  assert.ok(q("#sort-list").hidden);
  assert.equal(document.activeElement, q("#sort-btn"), "focus back on the button");
});

test("a disabled option, or the one already chosen, changes nothing", async (t) => {
  const { q, changes } = await page(t);
  q("#sort-btn").click();
  q('[data-i="2"]').click();
  assert.equal(q("#sort-list").hidden, false, "Year is disabled: the list stays open");
  q('[data-i="1"]').click();
  assert.deepEqual(changes, [], "Title was already chosen");
  assert.ok(q("#sort-list").hidden);
});

test("a second tap on the button, or a tap anywhere else, closes the list", async (t) => {
  const { document, q } = await page(t);
  q("#sort-btn").click();
  q("#sort-btn").click();
  assert.ok(q("#sort-list").hidden);
  q("#sort-btn").click();
  document.body.click();
  assert.ok(q("#sort-list").hidden);
});

test("opening one dropdown closes the other, and it opens upward when there's no room below", async (t) => {
  const { document, q } = await page(t, `${SORT}<select id="genre"><option>Any</option><option>Drama</option></select>`);
  q("#sort-btn").click();
  const genre = q("#genre-btn");
  globalThis.innerHeight = 800; // a window 800 px tall, the button near its bottom
  genre.getBoundingClientRect = () => ({ top: 700, bottom: 740 });
  genre.click();
  assert.ok(q("#sort-list").hidden, "only one list open");
  assert.equal(q("#genre-list").hidden, false);
  assert.ok(genre.closest(".gsel").classList.contains("gsel-up"));
  assert.equal(document.activeElement.textContent, "✓Any", "focus on the chosen one (the first, when none is marked)");
});

test("keyboard: open with arrows, Enter or Space; move with arrows, Home, End and letters; pick with Enter", async (t) => {
  const { document, q, changes } = await page(t);
  const btn = q("#sort-btn");
  press(btn, "x");
  assert.ok(q("#sort-list").hidden, "other keys on the button do nothing");
  press(btn, "ArrowDown");
  assert.equal(q("#sort-list").hidden, false);
  const on = () => document.activeElement.dataset.i;
  press(document.activeElement, "ArrowDown");
  assert.equal(on(), "2");
  press(document.activeElement, "End");
  assert.equal(on(), "3");
  press(document.activeElement, "ArrowDown");
  assert.equal(on(), "3", "stops at the last");
  press(document.activeElement, "Home");
  assert.equal(on(), "0");
  press(document.activeElement, "ArrowUp");
  assert.equal(on(), "0", "stops at the first");
  press(document.activeElement, "r");
  assert.equal(on(), "3", "R jumps to Rating");
  press(document.activeElement, "d");
  assert.equal(on(), "0", "D wraps round to Date added");
  press(document.activeElement, "Enter");
  assert.deepEqual(changes, ["added"]);
  assert.equal(document.activeElement, btn);
  press(btn, " ");
  press(document.activeElement, " ");
  assert.ok(q("#sort-list").hidden, "Space picks too");
});

test("Escape closes only the list, not what's behind it; Tab closes it and moves on", async (t) => {
  const { document, q, window } = await page(t);
  let behind = 0;
  window.addEventListener("keydown", () => behind++);
  q("#sort-btn").click();
  press(document.activeElement, "Escape");
  assert.ok(q("#sort-list").hidden);
  assert.equal(document.activeElement, q("#sort-btn"));
  assert.equal(behind, 0, "the movie page behind never hears it");
  q("#sort-btn").click();
  press(document.activeElement, "Tab");
  assert.ok(q("#sort-list").hidden);
  press(document.body, "ArrowDown"); // not in a dropdown: ignored
});
