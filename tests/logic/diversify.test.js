// One film of a series per For You row (NOD-529): logic/for-you/diversify.js.
import test from "node:test";
import assert from "node:assert/strict";
import { diversify, sameSeries, titleRoot } from "../../src/logic/for-you/diversify.js";

const movie = (title, year, cast, genres = ["Fantasy"], director = title) => ({ id: title, title, year, cast, genres, director });

test("title roots drop numbers, Part Two, subtitles and a leading The", () => {
  assert.equal(titleRoot("Toy Story 3"), "toy story");
  assert.equal(titleRoot("Dune: Part Two"), "dune");
  assert.equal(titleRoot("Rocky IV"), "rocky");
  assert.equal(titleRoot("The Godfather Part II"), "godfather");
  assert.equal(titleRoot("Brother Bear 2"), titleRoot("Brother Bear"));
  assert.notEqual(titleRoot("Alien"), titleRoot("Aliens"), "a plural isn't a number");
});

test("same series: same title root, or 2 of the top 3 actors with the same main genre within 12 years", () => {
  const trio = ["Daniel Radcliffe", "Rupert Grint", "Emma Watson"];
  const azkaban = movie("Harry Potter and the Prisoner of Azkaban", 2004, trio);
  assert.ok(sameSeries(azkaban, movie("Harry Potter and the Half-Blood Prince", 2009, trio)));
  assert.ok(!sameSeries(azkaban, azkaban), "a movie isn't its own sequel");
  // If you do this: count one shared actor
  // Then this happens: every Tom Hanks movie blocks every other.
  assert.ok(!sameSeries(movie("Big", 1988, ["Tom Hanks", "A"], ["Comedy"]), movie("Splash", 1984, ["Tom Hanks", "B"], ["Comedy"])));
  assert.ok(!sameSeries(azkaban, movie("Other", 2004, trio, ["Drama"])), "a different main genre");
  assert.ok(!sameSeries(azkaban, movie("Other", 2020, trio)), "more than 12 years apart");
  assert.ok(sameSeries(movie("Toy Story 2", 1999, []), movie("Toy Story", 1995, [])));
});

test("diversify keeps one film of a series, unless nothing else is left", () => {
  const trio = ["A", "B", "C"];
  const ranked = [
    { movie: movie("Wizard School 1", 2001, trio), rank: 5 },
    { movie: movie("Wizard School 2", 2002, trio), rank: 4.9 },
    { movie: movie("Dragon Tale", 2003, ["D", "E", "F"]), rank: 3 },
  ];
  assert.deepEqual(diversify(ranked, 2).map((r) => r.movie.title), ["Wizard School 1", "Dragon Tale"]);
  assert.deepEqual(diversify(ranked, 3).map((r) => r.movie.title), ["Wizard School 1", "Dragon Tale", "Wizard School 2"]);
});
