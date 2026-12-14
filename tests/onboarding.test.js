// Onboarding: do a brand new person's first picks fit them? (NOD-412)
// Each test is a made-up new person. If one fails, first picks got worse for that kind of person.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { recommend, diversify, baseline, wellKnown } from "../src/logic/recommend.js";
import { CATALOG, QUICK_START_IDS, QUICK_RATINGS, QUICK_START_GOAL } from "../src/data/movies.js";
import { testPage, homeReady } from "./built-page.js";

const byId = new Map(CATALOG.map((m) => [m.id, m]));
const w = (r) => ({ s: "watched", r, at: 1 });
const { love, like, nope } = QUICK_RATINGS;
// What Home shows first: the top 12 after the variety step.
const firstPicks = (entries) => diversify(recommend({ myEntries: entries, movies: CATALOG, limit: Infinity }), 12).map((r) => r.movie);

test("the starter posters: 36 real movies, no repeats, and every screen of 12 mixes tastes", () => {
  assert.equal(QUICK_START_IDS.length, 36);
  assert.equal(new Set(QUICK_START_IDS).size, 36);
  for (const id of QUICK_START_IDS) assert.ok(byId.has(id), `${id} isn't in the catalog`);
  for (let i = 0; i < 36; i += 12) {
    const genres = new Set(QUICK_START_IDS.slice(i, i + 12).flatMap((id) => byId.get(id).genres));
    for (const g of ["Horror", "Animation", "Comedy", "Romance", "Action", "Sci-Fi", "Drama"]) assert.ok(genres.has(g), `posters ${i + 1}-${i + 12} have no ${g}`);
  }
  // One-tap ratings are saved as normal stars, so they must be real star values.
  for (const r of Object.values(QUICK_RATINGS)) assert.ok(r >= 0.5 && r <= 5 && (r * 2) % 1 === 0);
  assert.ok(QUICK_START_GOAL > 3);
});

test("a new person's loved movies count as likes, not as their own average", () => {
  // Rated 5, 5 and 4.5: compared with their own average (4.8) the 4.5 would be a dislike.
  assert.ok(baseline([5, 5, 4.5]) < 4.5);
  assert.equal(baseline([]), 3);
  // After lots of ratings, your own average takes over.
  assert.ok(Math.abs(baseline(Array(200).fill(4)) - 4) < 0.05);
});

test("Pixar fan: first picks are family movies, not Tom Hanks dramas or R-rated movies", () => {
  const picks = firstPicks({ "toy-story-1995": w(love), "finding-nemo-2003": w(love), "shrek-2001": w(love) });
  assert.ok(picks.filter((m) => m.genres.includes("Family") || m.genres.includes("Animation")).length >= 10, picks.map((m) => m.title).join(", "));
  assert.ok(picks.every((m) => m.rating !== "R"), "no R-rated picks for someone who only loved G and PG movies");
  // Tom Hanks is Woody's voice. That must not turn into a taste for his dramas.
  const all = recommend({ myEntries: { "toy-story-1995": w(love), "finding-nemo-2003": w(love), "shrek-2001": w(love) }, movies: CATALOG, limit: Infinity });
  assert.ok(all.findIndex((r) => r.movie.id === "philadelphia-1993") > 500);
});

test("horror fan: first picks are horror, and they're movies people have heard of", () => {
  const picks = firstPicks({ "get-out-2017": w(love), "the-conjuring-2013": w(love), "scream-1996": w(love), "frozen-2013": w(nope), "titanic-1997": w(nope) });
  assert.ok(picks.filter((m) => m.genres.includes("Horror")).length >= 9, picks.map((m) => m.title).join(", "));
  // Well known = in the first third of the catalog (it runs from most to least known).
  const place = new Map(CATALOG.map((m, i) => [m.id, i]));
  assert.ok(picks.filter((m) => place.get(m.id) < CATALOG.length / 3).length >= 10, picks.map((m) => m.title).join(", "));
});

test("arthouse fan: a thumbs down on blockbusters keeps them out of the first picks", () => {
  const picks = firstPicks({ "lady-bird-2017": w(love), "moonlight-2016": w(love), "parasite-2019": w(love), "everything-everywhere-all-at-once-2022": w(like), "avengers-endgame-2019": w(nope), "the-hangover-2009": w(nope) });
  assert.ok(picks.filter((m) => m.genres.includes("Drama")).length >= 9, picks.map((m) => m.title).join(", "));
  assert.ok(picks.every((m) => !m.genres.includes("Action")), picks.map((m) => m.title).join(", "));
});

test("well known: of two movies alike in every way, the better known one ranks higher", () => {
  assert.ok(wellKnown(0, 1000) > wellKnown(500, 1000) && wellKnown(500, 1000) > wellKnown(999, 1000));
  const twin = (id) => ({ id, title: id, year: 2015, genres: ["Horror"], director: `Nobody ${id}`, runtime: 100, cast: [`Somebody ${id}`], rating: "R" });
  const movies = [twin("known-2015"), ...CATALOG, twin("unknown-2015")];
  const all = recommend({ myEntries: { "get-out-2017": w(love) }, movies, limit: Infinity });
  const pos = (id) => all.findIndex((r) => r.movie.id === id);
  assert.ok(pos("known-2015") < pos("unknown-2015"));
});

test("the guess that's shown never tops 5 stars, and strong picks don't tie", () => {
  // Someone who loves everything: every guess used to hit the 5-star cap and tie.
  const mine = Object.fromEntries(["toy-story-1995", "shrek-2001", "the-lion-king-1994", "up-2009", "coco-2017"].map((id) => [id, w(5)]));
  const top = recommend({ myEntries: mine, movies: CATALOG, starter: { love: ["Animation", "Family"], skip: [], era: "any" }, limit: 30 });
  assert.ok(top.every((r) => r.score <= 5 && r.score >= 0.5));
  assert.ok(new Set(top.map((r) => r.rank.toFixed(4))).size >= 15, "the top 30 should not all share one score");
  for (let i = 1; i < top.length; i++) assert.ok(top[i - 1].score >= top[i].score, "the shown guess keeps the same order");
});

test("variety: one film series doesn't fill the row", () => {
  const picks = firstPicks({ "harry-potter-and-the-sorcerer-s-stone-2001": w(love), "toy-story-1995": w(love), "finding-nemo-2003": w(like) });
  assert.ok(picks.filter((m) => m.title.startsWith("Harry Potter")).length <= 3, picks.map((m) => m.title).join(", "));
});

test("the page: three one-tap ratings bring picks, and the quick start stays until you say so", async () => {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const { window } = new JSDOM(html, { url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const doc = window.document;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await homeReady(doc, '[data-action="welcome-done"]');
  doc.querySelector('[data-action="welcome-done"]').click();
  await homeReady(doc, ".rate-card");
  assert.equal(doc.querySelectorAll(".rate-card").length, 12, "12 posters at a time");
  doc.querySelector('[data-action="quick-more"]').click();
  await wait(50);
  assert.equal(doc.querySelectorAll(".rate-card").length, 24);
  assert.equal(doc.querySelector('[data-action="quick-done"]'), null, "no Show my picks before 3 ratings");

  const tap = (kind, id) => doc.querySelector(`[data-quick="${kind}"][data-id="${id}"]`).click();
  tap("love", "toy-story-1995");
  tap("love", "shrek-2001");
  tap("nope", "get-out-2017");
  await wait(50);
  assert.ok(doc.querySelector('[data-quick="love"][data-id="toy-story-1995"]').classList.contains("on"));
  assert.ok(doc.querySelector(".quick"), "the quick start stays up after 3 ratings");
  assert.ok(doc.querySelectorAll("#row-recs [data-open]").length > 0, "and the first picks show under it");
  assert.equal(doc.querySelector(".hero"), null);

  // Tapping the lit button again undoes it.
  tap("nope", "get-out-2017");
  await wait(50);
  assert.equal(doc.querySelector('[data-quick="nope"][data-id="get-out-2017"]').classList.contains("on"), false);
  tap("like", "get-out-2017");
  await wait(50);

  doc.querySelector('[data-action="quick-done"]').click();
  await wait(50);
  assert.equal(doc.querySelector(".quick"), null, "Show my picks closes the quick start");
  assert.ok(doc.querySelector(".hero"), "and Home shows Markey's pick");

  // Saved as normal star ratings: nothing new is stored.
  let saved = null;
  for (const end = Date.now() + 10_000; Date.now() < end && !saved?.me?.entries?.["get-out-2017"]?.r; await wait(25)) saved = JSON.parse(window.localStorage.getItem("moviemarkey:v1"));
  assert.deepEqual(Object.fromEntries(Object.entries(saved.me.entries).map(([id, e]) => [id, [e.s, e.r]])),
    { "toy-story-1995": ["watched", 5], "shrek-2001": ["watched", 5], "get-out-2017": ["watched", 4] });
  assert.deepEqual(errors, []);
  window.close();
});

test("quick start: three 44px buttons sit on the poster (always on touch screens); a rated poster wears a badge", async () => {
  const html = await testPage();
  const vc = new VirtualConsole();
  vc.on("jsdomError", () => {});
  const { window } = new JSDOM(html, { url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const doc = window.document;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await homeReady(doc, '[data-action="welcome-done"]');
  doc.querySelector('[data-action="welcome-done"]').click();
  await homeReady(doc, ".rate-card");
  const card = doc.querySelector(".rate-card");
  assert.ok(card.querySelector(".poster + .rbtns, .poster ~ .rbtns"), "buttons are in the card after the poster (CSS lays them over it)");
  assert.equal(card.querySelectorAll(".rbtns button[aria-label]").length, 3, "heart, like and nope stay labelled buttons (the poster itself opens exact stars)");
  assert.equal(card.querySelector(".rmark"), null, "no badge before rating");
  card.querySelector('[data-quick="love"]').click();
  await wait(50);
  assert.ok(doc.querySelector(".rate-card .rmark.love"), "badge after rating");
  const css = await readFile(new URL("../src/styles/components.css", import.meta.url), "utf8");
  assert.match(css, /\.rate-card \.rbtn\{width:44px;min-height:44px/, "44 x 44 buttons");
  assert.match(css, /@media \(hover:none\)\{\.rate-card \.rbtns\{opacity:1/, "touch screens show them without a first tap");
});
