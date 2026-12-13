// NOD-464: the tile shelves, Friends jump strip and Search feature tiles.
import test from "node:test";
import assert from "node:assert/strict";
import { FEATURES, featureState, findFeatures, lockText } from "../src/logic/features.js";
import { tileShelf, featureHits } from "../src/ui/views/tiles.js";

test("every feature has a name, a place to go and an icon", () => {
  const ids = new Set();
  for (const f of FEATURES) {
    assert.ok(f.name && f.sub && f.to, f.id);
    assert.ok(!ids.has(f.id), `duplicate ${f.id}`);
    ids.add(f.id);
  }
  const html = tileShelf({ title: "All", ids: [...ids], state: { watched: 99, shared: true } });
  assert.equal((html.match(/class="ft"/g) || []).length, FEATURES.length);
  assert.equal((html.match(/<svg/g) || []).length, FEATURES.length);
});

test("a locked feature says how to unlock and is not a link", () => {
  const html = tileShelf({ title: "t", ids: ["tiers"], state: { watched: 1 } });
  assert.match(html, /ft-lock/);
  assert.match(html, /Watch 3 movies to unlock/);
  assert.doesNotMatch(html, /href="#tiers"/);
  assert.match(tileShelf({ title: "t", ids: ["tiers"], state: { watched: 3 } }), /href="#tiers"/);
  assert.equal(lockText({ need: 1 }), "Watch 1 movie to unlock");
});

test("friends-only features are left out when signed out or switched off", () => {
  assert.equal(featureState({ id: "x", need: 0, shared: true }, { shared: false }), "off");
  assert.equal(featureState({ id: "lists", need: 0, shared: true }, { shared: true, off: ["lists"] }), "off");
  assert.equal(tileShelf({ title: "t", ids: ["challenges"], state: { watched: 9, shared: false } }), "");
});

test("Search finds a feature by its name or a word people use", () => {
  assert.deepEqual(findFeatures("tier").map((f) => f.id), ["tiers"]);
  assert.equal(findFeatures("brack")[0].id, "bracket");
  assert.ok(findFeatures("tournament").some((f) => f.id === "bracket"));
  assert.deepEqual(findFeatures("ti"), []); // under 3 letters it stays out of the way
  assert.deepEqual(findFeatures("zzzz"), []);
  assert.match(featureHits(findFeatures("diary"), { watched: 5 }), /href="#diary"/);
  assert.equal(featureHits([], {}), "");
});

test("buttons that the page already listens to", () => {
  const html = tileShelf({ title: "t", ids: ["bracket", "tonight", "badges", "lists"], state: { watched: 0, shared: true } });
  assert.match(html, /data-bk="open"/);
  assert.match(html, /data-home="tonight"/);
  assert.match(html, /data-action="badge-case"/);
  assert.match(html, /data-to="\.lst-shelf"/);
});
