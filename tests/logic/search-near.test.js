// Search finds a movie when it's typed the way people remember it, not word for word (NOD-500).
// Titus typed "ms peregrine" and "school for peculiar children" and got nothing, though
// Miss Peregrine's Home for Peculiar Children was in the catalog all along.
import test from "node:test";
import assert from "node:assert/strict";
import { CATALOG } from "../../src/data/movies.js";
import { searchMovies, didYouMean } from "../../src/logic/catalog.js";

const PEREGRINE = "Miss Peregrine's Home for Peculiar Children";
const top = (q) => searchMovies(CATALOG, q, 5)[0]?.title;
const close = (q) => didYouMean(CATALOG, q).map((m) => m.title);

test("short forms count as the long word: ms = miss, mister = mr, dr = doctor", () => {
  assert.equal(top("ms peregrine"), PEREGRINE);
  assert.equal(top("dr strangelove"), "Dr. Strangelove");
  assert.ok(close("mister hollands opus").includes("Mr. Holland's Opus"));
});

test("one wrong word still suggests the movie under Did you mean", () => {
  assert.ok(close("school for peculiar children").includes(PEREGRINE));
  assert.ok(close("ms peregrines school for peculiar children").includes(PEREGRINE));
  assert.ok(close("miss peregrine school").includes(PEREGRINE));
});

test("near matches need at least 2 real words to fit", () => {
  assert.deepEqual(close("xyzzy plugh"), []);
  assert.deepEqual(close("the of for school"), [], "little words like 'the' and 'for' don't count");
});

test("exact searches are unchanged", () => {
  assert.equal(top("the dark knight"), "The Dark Knight");
  assert.equal(top("rocky 2"), "Rocky II");
  assert.equal(close("inceptoin")[0], "Inception");
});
