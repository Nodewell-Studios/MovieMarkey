// Search's "Not in the list yet?" box (src/ui/views/search-add.js): find a missing movie on
// TMDB and add it for everyone. Only TMDB's own movies can be added, never typed details.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { addBlock } from "../../src/ui/views/search-add.js";

const HEAT = { id: "heat-1995", title: "Heat", year: 1995 };
const ctx = (add) => ({ ui: { add: { loading: false, error: "", found: null, ...add } }, allMovies: [HEAT] });
const box = (html) => new JSDOM(html).window.document;

test("the box offers Find it on TMDB, saying whether the results already had a match", () => {
  const none = box(addBlock(ctx(), "Heatt", 0));
  assert.match(none.querySelector(".sub").textContent, /^Not in the list yet\? Add “Heatt”:/);
  assert.ok(none.querySelector('[data-action="add-find"]'));
  assert.match(box(addBlock(ctx(), "heat", 3)).querySelector(".sub").textContent, /^Not the one you meant\?/);
  assert.equal(box(addBlock(ctx(), "<b>x</b>", 0)).querySelector("b"), null, "what you typed is shown as text");
});

test("while it looks, it says so; when TMDB fails, it says why", () => {
  assert.match(box(addBlock(ctx({ loading: true }), "Heat", 0)).querySelector(".pulse").textContent, /Looking on TMDB for “Heat”/);
  assert.equal(box(addBlock(ctx({ error: "TMDB didn't answer." }), "Heat", 0)).querySelector(".err").textContent, "TMDB didn't answer.");
});

test("TMDB's results: Add for a new movie, Open it for one MovieMarkey has, and only TMDB's pictures", () => {
  const found = [
    { tmdbId: 949, title: "Heat", year: 1995, posterPath: "/heat.jpg" },
    { tmdbId: 1234, title: "Heat Wave", year: 2022, posterPath: "https://evil.example/x.jpg" },
    { tmdbId: 5678, title: "Heat <3", year: null, posterPath: null },
  ];
  const doc = box(addBlock(ctx({ found }), "heat", 0));
  const rows = [...doc.querySelectorAll(".tmdb-found li")];
  assert.equal(rows.length, 3);
  assert.equal(rows[0].querySelector('[data-open="heat-1995"]').textContent, "Open it", "already here: open it, don't add a double");
  assert.equal(rows[0].querySelector("img").getAttribute("src"), "https://image.tmdb.org/t/p/w92/heat.jpg");
  const add = rows[1].querySelector('[data-action="add-tmdb"]');
  assert.equal(add.dataset.tmdb, "1234");
  assert.equal(add.getAttribute("aria-label"), "Add Heat Wave (2022)");
  assert.equal(rows[1].querySelector("img"), null, "a picture from anywhere else is left out");
  assert.ok(rows[1].querySelector(".tmdb-found-blank"));
  assert.equal(rows[2].querySelector('[data-action="add-tmdb"]').getAttribute("aria-label"), "Add Heat <3", "no year: none shown");
  assert.equal(rows[2].querySelector(".tmdb-found-t").textContent.trim(), "Heat <3");
  assert.ok(doc.querySelector('[data-action="add-cancel"]'));
});
