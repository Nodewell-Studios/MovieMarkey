// The extra Home rows: "Because you loved X", "Your top <genre> picks", directors you love,
// Hidden gems, Under 100 minutes and your best decade, and the
// "More like this" row inside a movie's page (src/logic/for-you/rows.js).
import test from "node:test";
import assert from "node:assert/strict";
import { similarity, becauseRows, genreRows, bestReason, moreLikeThis, whyAlike, directorRow, moreRows, GEM_FROM, GEM_TO } from "../../src/logic/for-you/rows.js";
import { CATALOG } from "../../src/data/movies.js";
import { computeTaste } from "../../src/logic/taste.js";
import { recommend, diversify } from "../../src/logic/for-you/recommend.js";

const m = (id, { director = "D" + id, cast = [], genres = ["Drama"], year = 2000 } = {}) => ({ id, title: id, director, cast, genres, year });
const ranked = (movies) => movies.map((movie, i) => ({ movie, score: 5 - i * 0.05, reasons: [] }));

test("same director and shared actors count more than genre alone", () => {
  const seed = m("seed", { director: "Nolan", cast: ["Bale"], genres: ["Thriller"], year: 2006 });
  const sameDirector = m("a", { director: "Nolan", genres: ["Sci-Fi"], year: 2014 });
  const sameGenre = m("b", { genres: ["Thriller"], year: 1990 });
  assert.ok(similarity(seed, sameDirector) >= 3);
  assert.ok(similarity(seed, sameDirector) > similarity(seed, sameGenre));
  assert.equal(similarity(seed, seed), 0, "a movie isn't similar to itself");
});

test("Because you loved: one row per loved movie, only close matches, no repeats", () => {
  const seed = m("seed", { director: "Fincher", genres: ["Crime", "Thriller"] });
  const close = Array.from({ length: 6 }, (_, i) => m(`c${i}`, { genres: ["Crime", "Thriller"] }));
  const far = Array.from({ length: 6 }, (_, i) => m(`f${i}`, { genres: ["Comedy"], year: 1960 }));
  const used = new Set(["c0"]);
  const rows = becauseRows({ loved: [{ movie: seed, rating: 5, at: 1 }], ranked: ranked([...far, ...close]), used, min: 3 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].seed.id, "seed");
  const ids = rows[0].items.map((r) => r.movie.id);
  assert.ok(ids.every((id) => id.startsWith("c")), "only movies like the loved one");
  assert.ok(!ids.includes("c0"), "movies already on the page are skipped");
  assert.ok(ids.every((id) => used.has(id)), "the row's movies are marked as used");
});

test("Because you loved: movies rated under 4 stars don't get a row, and thin rows are dropped", () => {
  const seed = m("seed", { genres: ["Crime"] });
  const close = Array.from({ length: 6 }, (_, i) => m(`c${i}`, { genres: ["Crime"] }));
  assert.equal(becauseRows({ loved: [{ movie: seed, rating: 3.5 }], ranked: ranked(close), min: 3 }).length, 0);
  assert.equal(becauseRows({ loved: [{ movie: seed, rating: 5 }], ranked: ranked(close.slice(0, 2)), min: 3 }).length, 0);
});

test("genre rows only use genres you rate above your average", () => {
  const movies = [...Array.from({ length: 6 }, (_, i) => m(`h${i}`, { genres: ["Horror"] })), ...Array.from({ length: 6 }, (_, i) => m(`r${i}`, { genres: ["Romance"] }))];
  const genres = [{ name: "Horror", avg: 4.6 }, { name: "Romance", avg: 2.5 }];
  const rows = genreRows({ genres, avg: 3.8, ranked: ranked(movies), min: 3 });
  assert.deepEqual(rows.map((r) => r.genre), ["Horror"]);
  // taste.js's score wins when there is one: above 0 means liked more than usual
  const scored = genreRows({ genres: [{ name: "Horror", avg: 3, score: 0.4 }, { name: "Romance", avg: 4.9, score: -0.2 }], avg: 3.8, ranked: ranked(movies), min: 3 });
  assert.deepEqual(scored.map((r) => r.genre), ["Horror"]);
});

test("the shown reason is the most personal one", () => {
  assert.equal(bestReason([{ type: "genre" }, { type: "friend" }]).type, "friend");
  assert.equal(bestReason([{ type: "starter" }, { type: "director" }]).type, "director");
  assert.equal(bestReason([]), null);
});

// ---- "More like this": the row inside a movie's page ---------------------------------
const ids = (list) => list.map((x) => x.movie.id);

test("More like this: closest first, and never the movie itself", () => {
  const seed = m("seed", { director: "Mann", cast: ["Pacino"], genres: ["Crime", "Thriller"], year: 1995 });
  const sameDirector = m("mann", { director: "Mann", genres: ["Crime", "Thriller"], year: 2004 });
  const sharedActor = m("pacino", { cast: ["Pacino"], genres: ["Crime", "Thriller"], year: 1993 });
  const sameGenres = m("genres", { genres: ["Crime", "Thriller"], year: 1997 });
  const halfGenres = m("half", { genres: ["Crime"], year: 1999 });
  const nothingAlike = m("far", { genres: ["Musical"], year: 1950 });
  const list = moreLikeThis(seed, [nothingAlike, halfGenres, sameGenres, seed, sharedActor, sameDirector]);
  assert.deepEqual(ids(list), ["mann", "pacino", "genres", "half"]);
  assert.deepEqual(list.map((x) => x.why.type), ["director", "actor", "genre", "genre"]);
});

test("More like this: a movie has to share a genre, even with the same director or actor", () => {
  const seed = m("seed", { director: "Spielberg", cast: ["Neill"], genres: ["Adventure", "Sci-Fi"], year: 1993 });
  const otherKind = m("war-drama", { director: "Spielberg", cast: ["Neill"], genres: ["Drama", "War"], year: 1993 });
  const sameKind = m("dinosaurs", { genres: ["Adventure", "Sci-Fi"], year: 2015 });
  assert.deepEqual(ids(moreLikeThis(seed, [otherKind, sameKind])), ["dinosaurs"]);
});

test("More like this: at most 4 from the same director, and never more than 12", () => {
  const seed = m("seed", { director: "Nolan", genres: ["Action", "Crime"] });
  const nolan = Array.from({ length: 9 }, (_, i) => m(`n${i}`, { director: "Nolan", genres: ["Action", "Crime"] }));
  const others = Array.from({ length: 20 }, (_, i) => m(`o${i}`, { genres: ["Action", "Crime"] }));
  const list = moreLikeThis(seed, [...nolan, ...others]);
  assert.equal(list.length, 12);
  assert.deepEqual(ids(list).slice(0, 4), ["n0", "n1", "n2", "n3"], "the same director's movies come first");
  assert.equal(list.filter((x) => x.movie.director === "Nolan").length, 4, "but only 4 of them");
  assert.equal(moreLikeThis(seed, others, { limit: 5 }).length, 5);
  assert.deepEqual(moreLikeThis(null, others), [], "no movie, no row");
});

test("More like this: Not interested and excluded movies never show", () => {
  const seed = m("seed", { director: "Mann", genres: ["Crime"] });
  const hidden = m("hidden", { director: "Mann", genres: ["Crime"] }); // would be first
  const excluded = m("excluded", { genres: ["Crime", "Horror"] });
  const fine = m("fine", { genres: ["Crime"] });
  const skip = (x) => x.id === "hidden" || x.genres.includes("Horror");
  assert.deepEqual(ids(moreLikeThis(seed, [hidden, excluded, fine], { skip })), ["fine"]);
});

test("More like this: your taste only settles ties, then the better-known movie goes first", () => {
  const seed = m("seed", { genres: ["Comedy"] });
  const a = m("a", { genres: ["Comedy"] });
  const b = m("b", { genres: ["Comedy"] });
  const c = m("c", { genres: ["Comedy"] });
  const closer = m("closer", { director: "Dseed", genres: ["Comedy"] });
  const liking = (id) => ({ b: 4.5, c: 4.5, a: 3, closer: 1 }[id]);
  // a, b and c are equally close. b and c are liked more; b is earlier in the list than c.
  assert.deepEqual(ids(moreLikeThis(seed, [a, b, c, closer], { liking })), ["closer", "b", "c", "a"]);
  assert.deepEqual(ids(moreLikeThis(seed, [c, a, b])), ["c", "a", "b"], "with no taste yet, list order decides");
});

test("why a movie is in the row: director first, then a shared actor, then genres", () => {
  const seed = m("seed", { director: "Fincher", cast: ["Pitt", "Freeman"], genres: ["Crime", "Mystery", "Thriller"] });
  assert.deepEqual(whyAlike(seed, m("x", { director: "Fincher", cast: ["Pitt"] })), { type: "director", director: "Fincher" });
  assert.deepEqual(whyAlike(seed, m("y", { cast: ["Someone", "Freeman"] })), { type: "actor", actor: "Freeman" });
  assert.deepEqual(whyAlike(seed, m("z", { genres: ["Thriller", "Horror", "Crime"] })), { type: "genre", genres: ["Crime", "Thriller"] });
});

test("movies added without a director don't count as the same director", () => {
  const a = m("a", { director: "Unknown", genres: ["Drama"] });
  const b = m("b", { director: "Unknown", genres: ["Drama"] });
  const named = m("c", { director: "Dc", genres: ["Drama"] });
  assert.equal(similarity(a, b), similarity(a, named), "two Unknowns are no closer than two strangers");
  assert.equal(whyAlike(a, b).type, "genre");
});

// ---- Directors you love, Hidden gems, Under 100 minutes, your best decade ---------------
const many = (prefix, n, opts) => Array.from({ length: n }, (_, i) => m(`${prefix}${i}`, opts));

test("From directors you love: only directors you rate 4+, at most 6 each, 6 movies or no row", () => {
  const nolan = many("n", 9, { director: "Nolan" });
  const bay = many("b", 9, { director: "Bay" });
  const mann = many("m", 3, { director: "Mann" });
  const directors = [{ name: "Nolan", avg: 4.5, count: 2 }, { name: "Mann", avg: 4, count: 2 }, { name: "Bay", avg: 2, count: 3 }];
  const used = new Set(["n0"]);
  const row = directorRow({ directors, ranked: ranked([...bay, ...nolan, ...mann]), used });
  assert.deepEqual(ids(row.items), ["n1", "n2", "n3", "n4", "n5", "n6", "m0", "m1", "m2"], "no Bay, no repeat of n0, 6 per director");
  assert.ok(ids(row.items).every((id) => used.has(id)), "the row's movies are marked as used");
  assert.equal(directorRow({ directors, ranked: ranked(mann) }), null, "3 movies is too thin for a row");
  assert.equal(directorRow({ directors: [{ name: "Unknown", avg: 5, count: 4 }], ranked: ranked(many("u", 8, { director: "Unknown" })) }), null, "a blank director is nobody");
});

test("Hidden gems: only less-famous catalog movies, never the well-known or the unplaced", () => {
  const famous = many("f", 8), gems = many("g", 8), bottom = many("z", 8), added = many("a", 8);
  const fame = new Map([...famous.map((x, i) => [x.id, i]), ...gems.map((x, i) => [x.id, GEM_FROM + i]), ...bottom.map((x, i) => [x.id, GEM_TO + i])]);
  const rows = moreRows({ ranked: ranked([...famous, ...added, ...bottom, ...gems]), fame });
  assert.deepEqual(rows.map((r) => r.key), ["gems"]);
  assert.deepEqual(ids(rows[0].items), ids(ranked(gems)));
});

test("Under 100 minutes: short movies only, and a movie with no runtime doesn't count", () => {
  const short = many("s", 7).map((x, i) => ({ ...x, runtime: 80 + i }));
  const long = many("l", 7).map((x) => ({ ...x, runtime: 100 }));
  const rows = moreRows({ ranked: ranked([...long, ...many("x", 7), ...short]) });
  assert.deepEqual(rows.map((r) => r.title), ["Under 100 minutes"]);
  assert.deepEqual(ids(rows[0].items), ids(ranked(short)));
});

test("Your best decade: the decade you rate best, needs 3 watched there, skips used movies", () => {
  const nineties = many("n", 8, { year: 1994 });
  const eighties = many("e", 8, { year: 1985 });
  const all = ranked([...eighties, ...nineties]);
  const decades = [{ name: "1980s", count: 2, score: 0.9 }, { name: "1990s", count: 5, score: 0.4 }, { name: "2000s", count: 9, score: -0.2 }];
  const rows = moreRows({ ranked: all, decades, used: new Set(["n0"]) });
  assert.deepEqual(rows.map((r) => r.title), ["Your best decade: the 1990s"]);
  assert.deepEqual(ids(rows[0].items), ["n1", "n2", "n3", "n4", "n5", "n6", "n7"]);
  assert.equal(moreRows({ ranked: all, decades: [{ name: "2000s", count: 9, score: -0.2 }] }).length, 0, "no decade you like more than usual, no row");
  assert.equal(moreRows({ ranked: ranked(nineties.slice(0, 5)), decades }).length, 0, "5 movies is too thin for a row");
});

test("with the real catalog: every new row shows, none is thin, and no movie is on Home twice", () => {
  const stars = { "inception-2010": 5, "the-dark-knight-2008": 5, "interstellar-2014": 4.5, "se7en-1995": 5, "fight-club-1999": 4.5, "pulp-fiction-1994": 4.5,
    "goodfellas-1990": 4, "the-matrix-1999": 5, "toy-story-1995": 3, "shrek-2001": 2.5, "forrest-gump-1994": 3.5, "jurassic-park-1993": 4 };
  const entries = Object.fromEntries(Object.entries(stars).map(([id, r]) => [id, { s: "watched", r, at: 1 }]));
  const byId = new Map(CATALOG.map((x) => [x.id, x]));
  const fame = new Map(CATALOG.map((x, i) => [x.id, i]));
  const taste = computeTaste(entries, byId);
  const unwatched = recommend({ myEntries: entries, friends: [], movies: CATALOG, inbox: [], limit: 1e6 });
  const top = diversify(unwatched, 19);
  const used = new Set(top.map((r) => r.movie.id));
  const loved = Object.entries(entries).map(([id, e]) => ({ movie: byId.get(id), rating: e.r, at: e.at }));
  const directors = directorRow({ directors: taste.directors, ranked: unwatched, used });
  const because = becauseRows({ loved, ranked: unwatched, used });
  const genres = genreRows({ genres: taste.genres, avg: taste.avg, ranked: unwatched, used });
  const more = [directors, ...moreRows({ ranked: unwatched, decades: taste.decades, fame, used })];
  assert.deepEqual(more.map((r) => r?.key), ["directors", "gems", "short", "decade"]);
  assert.ok(because.length, "Because you loved still has rows after the directors row took its share");
  for (const row of more) assert.ok(row.items.length >= 6, `${row.title} has at least 6 movies`);
  const shown = [...top, ...because.flatMap((r) => r.items), ...genres.flatMap((r) => r.items), ...more.flatMap((r) => r.items)].map((r) => r.movie.id);
  assert.equal(new Set(shown).size, shown.length, "no movie shows twice");
  assert.ok(more[0].items.every((r) => ["Christopher Nolan", "David Fincher"].includes(r.movie.director)));
  assert.ok(more[1].items.every((r) => fame.get(r.movie.id) >= GEM_FROM && fame.get(r.movie.id) < GEM_TO));
  assert.ok(more[2].items.every((r) => r.movie.runtime < 100));
  assert.ok(more[3].items.every((r) => r.movie.year >= 1990 && r.movie.year <= 1999));
});
