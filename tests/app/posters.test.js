// Posters: only the ones on screen load, each spot asks TMDB for a picture
// of the right size, and a grey shimmer shows until the picture arrives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { poster, usePosters, watchPosters } from "../../src/ui/dom.js";

const movie = (id) => ({ id, title: "Heat", year: 1995, genres: ["Crime", "Drama"] });

test("posters: each spot asks for the smallest picture that still looks sharp", () => {
  usePosters(new Map([["heat-1995", "/abc123.jpg"]]));
  const m = movie("heat-1995");
  assert.match(poster(m, { size: "xs" }), /\/t\/p\/w92\/abc123\.jpg/);
  assert.match(poster(m, { size: "sm" }), /\/t\/p\/w154\/abc123\.jpg/);
  assert.match(poster(m), /\/t\/p\/w342\/abc123\.jpg/);
  assert.match(poster(m, { size: "md" }), /\/t\/p\/w342\/abc123\.jpg/);
  assert.match(poster(m, { size: "feat" }), /\/t\/p\/w500\/abc123\.jpg/);
  usePosters(null);
});

test("posters: off-screen posters wait their turn; only the big top pick loads straight away", () => {
  usePosters(new Map([["heat-1995", "/abc123.jpg"]]));
  assert.match(poster(movie("heat-1995")), /loading="lazy"/);
  assert.match(poster(movie("heat-1995"), { size: "feat" }), /loading="eager"/);
  usePosters(null);
});

test("posters: the shimmer stops when the picture arrives, and stays off on a redraw", () => {
  usePosters(new Map([["shimmer-test", "/shimmer1.jpg"]]));
  const { document, Event } = new JSDOM("<body></body>").window;
  watchPosters(document);
  document.body.innerHTML = poster(movie("shimmer-test"));
  const box = document.querySelector(".poster");
  assert.ok(box.classList.contains("img") && !box.classList.contains("ploaded"), "shimmers while loading");
  box.querySelector("img").dispatchEvent(new Event("load"));
  assert.ok(box.classList.contains("ploaded"), "shimmer off once loaded");
  document.body.innerHTML = poster(movie("shimmer-test"));
  assert.ok(document.querySelector(".poster").classList.contains("ploaded"), "no shimmer flash on a redraw");
  usePosters(null);
});

test("posters: a picture that fails to load falls back to the drawn poster with its title", () => {
  usePosters(new Map([["broken-test", "/broken1.jpg"]]));
  const { document, Event } = new JSDOM("<body></body>").window;
  watchPosters(document);
  document.body.innerHTML = poster(movie("broken-test"));
  const box = document.querySelector(".poster");
  box.querySelector("img").dispatchEvent(new Event("error"));
  assert.equal(box.querySelector("img"), null);
  assert.ok(!box.classList.contains("img"), "the drawn poster's title shows again");
  usePosters(null);
});

// A moving shimmer re-styles its poster on every frame. Posters you can't see never get their
// picture, so theirs would run for ever (NOD-517). Titus picked plain grey: no poster shimmers.
test("posters: a waiting poster is plain, still grey: nothing in any stylesheet makes it move", async () => {
  const { readdir } = await import("node:fs/promises");
  const dir = new URL("../../src/styles/", import.meta.url);
  const css = await readFile(new URL("components.css", dir), "utf8");
  const still = css.match(/\.poster\.img:not\(\.ploaded\)\{[^}]*\}/)[0];
  assert.match(still, /background:var\(--sk-grey\)/, "the grey stand-in is there");
  assert.doesNotMatch(still, /animation|gradient/, "and it's plain and still");
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".css"))) {
    const text = await readFile(new URL(file, dir), "utf8");
    for (const rule of text.match(/[^{}]*\.poster[^{}]*\{[^}]*\}/g) || []) {
      assert.doesNotMatch(rule, /animation:\s*shimmer/, `${file}: a poster rule with the shimmer`);
    }
  }
});
