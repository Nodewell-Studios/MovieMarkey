// The Library tab's rules (logic/library.js): sorting, the find box, quick filters,
// "Did you watch it?" check-ins and the small bits of wording.
import test from "node:test";
import assert from "node:assert/strict";
import { SORTS, sortFor, sortList, titleKey, findIn, applyFilter, filterCounts, hoursOf, checkIns, agoText, lengthText, CHECKIN_AFTER,
  WANT_FILTERS, filtersFor, genreCounts, byGenre, surprise, needStars, dateText } from "../../src/logic/library.js";

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 11);
const mk = (id, title, more = {}, e = {}) => ({ movie: { id, title, year: 2000, runtime: 100, director: "Someone", cast: [], ...more }, e: { s: "watched", at: 1, ...e } });
const ids = (list) => list.map((x) => x.movie.id);

test("library sort: titles ignore The, A and An", () => {
  assert.equal(titleKey("The Godfather"), "godfather");
  assert.equal(titleKey("A Quiet Place"), "quiet place");
  assert.equal(titleKey("An Education"), "education");
  assert.equal(titleKey("A"), "a", "a title that is only the word keeps it");
  assert.equal(titleKey("Them"), "them", "only whole words are dropped");
  const list = [mk("t", "The Matrix"), mk("a", "Alien"), mk("z", "Zodiac"), mk("q", "A Quiet Place")];
  assert.deepEqual(ids(sortList(list, "title")), ["a", "t", "q", "z"]);
});

test("library sort: ties come out the same way every time, newest first", () => {
  const list = [mk("old", "B", {}, { r: 4, at: 10 }), mk("new", "A", {}, { r: 4, at: 20 }), mk("top", "C", {}, { r: 5, at: 5 }), mk("none", "D", {}, { at: 30 })];
  assert.deepEqual(ids(sortList(list, "rating")), ["top", "new", "old", "none"]);
  assert.deepEqual(ids(sortList(list, "rating-low")), ["new", "old", "top", "none"], "unrated movies go last both ways");
  assert.deepEqual(ids(sortList(list, "oldest")), ["top", "old", "new", "none"]);
  assert.deepEqual(ids(list), ["old", "new", "top", "none"], "the list passed in is left alone");
});

test("library sort: shortest first puts unknown lengths last, and Markey's guess ranks Marked", () => {
  const list = [mk("long", "L", { runtime: 180 }), mk("unknown", "U", { runtime: null }), mk("short", "S", { runtime: 80 })];
  assert.deepEqual(ids(sortList(list, "short")), ["short", "long", "unknown"]);
  const guess = { long: 4.5, short: 3 };
  assert.deepEqual(ids(sortList(list, "guess", (id) => guess[id] ?? null)), ["long", "short", "unknown"]);
});

test("library sort: each list only offers orders that make sense for it", () => {
  assert.equal(SORTS.want.rating, undefined, "you can't sort unwatched movies by your stars");
  assert.equal(SORTS.watched.guess, undefined);
  assert.equal(sortFor("want", "rating"), "recent");
  assert.equal(sortFor("watched", "rating"), "rating");
  assert.equal(sortFor("watched", "__proto__"), "recent");
});

test("library find: every word must match the title, director or cast; accents don't matter", () => {
  const list = [mk("am", "Amélie", { director: "Jean-Pierre Jeunet", cast: ["Audrey Tautou"] }), mk("al", "Alien", { director: "Ridley Scott" })];
  assert.deepEqual(ids(findIn(list, "amelie")), ["am"]);
  assert.deepEqual(ids(findIn(list, "ridley")), ["al"]);
  assert.deepEqual(ids(findIn(list, "audrey amelie")), ["am"]);
  assert.deepEqual(ids(findIn(list, "alien tautou")), []);
  assert.equal(findIn(list, "   ").length, 2, "an empty box shows everything");
});

test("library filters: Loved, Reviewed, Not rated yet, This year", () => {
  const list = [mk("five", "A", {}, { r: 5, at: NOW - DAY }), mk("four", "B", {}, { r: 4, at: NOW - 500 * DAY }), mk("none", "C", {}, { at: NOW - 400 * DAY })];
  const opts = { reviews: { four: { text: "ok" } }, now: NOW };
  assert.deepEqual(filterCounts(list, opts), { all: 3, loved: 1, reviewed: 1, low: 0, unrated: 1, month: 1, year: 1 });
  assert.deepEqual(ids(applyFilter(list, "loved", opts)), ["five"]);
  assert.deepEqual(ids(applyFilter(list, "reviewed", opts)), ["four"]);
  assert.deepEqual(ids(applyFilter(list, "unrated", opts)), ["none"]);
  assert.equal(applyFilter(list, "nonsense", opts).length, 3);
});

test("library check-ins: only movies Marked 3+ weeks ago, oldest first, three at most, minus Not yet", () => {
  const want = (id, daysAgo) => mk(id, id, {}, { s: "want", at: NOW - daysAgo * DAY });
  const list = [want("fresh", 20), want("edge", 21), want("b", 40), want("a", 90), want("c", 30), mk("seen", "seen", {}, { at: NOW - 99 * DAY })];
  assert.equal(CHECKIN_AFTER, 21 * DAY);
  assert.deepEqual(ids(checkIns(list, { now: NOW })), ["a", "b", "c"]);
  assert.deepEqual(ids(checkIns(list, { now: NOW, skipped: { a: true } })), ["b", "c", "edge"]);
  assert.deepEqual(checkIns([want("nodate", 0), { ...want("zero", 0), e: { s: "want" } }], { now: NOW }), [], "no date saved, no question");
});

test("library wording: how long ago, and movie lengths", () => {
  assert.equal(agoText(NOW - 21 * DAY, NOW), "3 weeks ago");
  assert.equal(agoText(NOW - 59 * DAY, NOW), "8 weeks ago");
  assert.equal(agoText(NOW - 75 * DAY, NOW), "2 months ago");
  assert.equal(agoText(NOW - 800 * DAY, NOW), "over a year ago");
  assert.equal(lengthText(112), "1h 52m");
  assert.equal(lengthText(120), "2h");
  assert.equal(lengthText(45), "45m");
  assert.equal(lengthText(null), "");
  assert.equal(hoursOf([mk("a", "A", { runtime: 90 }), mk("b", "B", { runtime: 150 }), mk("c", "C", { runtime: null })]), 4);
});

// Round 2 (NOD-426)
test("library sort: longest first and oldest release put unknowns last", () => {
  const list = [mk("mid", "M", { runtime: 120, year: 1990 }), mk("unknown", "U", { runtime: null, year: null }), mk("long", "L", { runtime: 200, year: 2020 }), mk("old", "O", { runtime: 90,
    year: 1941 })];
  assert.deepEqual(ids(sortList(list, "long")), ["long", "mid", "old", "unknown"]);
  assert.deepEqual(ids(sortList(list, "year-old")), ["old", "mid", "long", "unknown"]);
  assert.ok(SORTS.watched.long && SORTS.want.long && SORTS.watched["year-old"] && SORTS.want["year-old"]);
});

test("library filters: Not for me, This month, and the Marked list's own filters", () => {
  const list = [mk("bad", "B", {}, { r: 2, at: NOW - DAY }), mk("ok", "O", {}, { r: 2.5, at: NOW - 60 * DAY }), mk("none", "N", {}, { at: NOW - 400 * DAY })];
  const opts = { reviews: {}, now: NOW };
  assert.deepEqual(ids(applyFilter(list, "low", opts)), ["bad"], "2 stars or fewer; unrated is not a dislike");
  assert.deepEqual(ids(applyFilter(list, "month", opts)), ["bad"]);

  const marked = [mk("great", "G", { runtime: 150 }, { s: "want", at: NOW - DAY }), mk("quick", "Q", { runtime: 95 }, { s: "want", at: NOW - 90 * DAY }), mk("nolen", "X", { runtime: null },
    { s: "want", at: NOW - 90 * DAY })];
  const guess = { great: 4.5, quick: 3.5 };
  const wopts = { now: NOW, guessFor: (id) => guess[id] ?? null };
  assert.equal(filtersFor("want"), WANT_FILTERS);
  assert.deepEqual(filterCounts(marked, wopts, WANT_FILTERS), { all: 3, match: 1, short: 1, fresh: 1 });
  assert.deepEqual(ids(applyFilter(marked, "short", wopts, WANT_FILTERS)), ["quick"], "no length saved is not 'under 2 hours'");
  assert.deepEqual(ids(applyFilter(marked, "match", wopts, WANT_FILTERS)), ["great"]);
  assert.equal(applyFilter(marked, "loved", wopts, WANT_FILTERS).length, 3, "a Watched filter does nothing on Marked");
});

test("library genres: counted biggest first, and one genre can be shown alone", () => {
  const list = [mk("a", "A", { genres: ["Drama", "Crime"] }), mk("b", "B", { genres: ["Drama"] }), mk("c", "C", { genres: ["Comedy"] }), mk("d", "D", {})];
  assert.deepEqual(genreCounts(list), [{ name: "Drama", count: 2 }, { name: "Comedy", count: 1 }, { name: "Crime", count: 1 }]);
  assert.deepEqual(ids(byGenre(list, "Drama")), ["a", "b"]);
  assert.equal(byGenre(list, "").length, 4);
});

test("library: Surprise me, Give these some stars, and dates", () => {
  const list = [mk("a", "A", {}, { r: 4, at: 5 }), mk("b", "B", {}, { at: 10 }), mk("c", "C", {}, { at: 20 }), mk("d", "D", {}, { at: 30 }), mk("e", "E", {}, { at: 40 })];
  assert.equal(surprise(list, () => 0).movie.id, "a");
  assert.equal(surprise(list, () => 0.999).movie.id, "e");
  assert.equal(surprise([], () => 0.5), null);
  assert.deepEqual(ids(needStars(list)), ["e", "d", "c"], "unrated only, newest first, 3 at most");
  assert.deepEqual(ids(needStars(list, { skipped: { e: true } })), ["d", "c", "b"]);
  const at = new Date(2026, 2, 3).getTime();
  assert.equal(dateText(at, new Date(2026, 11, 11).getTime()), "Mar 3");
  assert.equal(dateText(at, new Date(2027, 0, 5).getTime()), "Mar 3, 2026");
  assert.equal(dateText(0, NOW), "");
  assert.equal(agoText(NOW - 2 * DAY, NOW), "2 days ago");
  assert.equal(agoText(NOW - 1000, NOW), "today");
});
