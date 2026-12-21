// The For You picks' "facts" (NOD-516): everything about a movie list that's the same for
// every person, worked out once per list and stored as numbers. logic/for-you/recommend.js reads them.
import { decadeOf } from "../catalog.js";
import { quality, typicalFor, pulledScore, genreTypicals, typicalAs } from "./quality.js";

// 0 to 1: how well known a movie is, from its place in the list (the catalog runs from the
// hand-picked classics down to the least-voted movies on TMDB). Falls quickly at first.
export function wellKnown(place, total) {
  return total > 1 ? 1 - Math.sqrt(place / total) : 0;
}

// Each movie's genre list is turned into a key once and remembered (it was re-sorted for
// every movie on every redraw).
const mixKeys = new WeakMap();
export const mixKey = (genres) => {
  let key = mixKeys.get(genres);
  if (key == null) {
    key = [...genres].sort().join("|");
    mixKeys.set(genres, key);
  }
  return key;
};

// ---- The fast part (NOD-516) -------------------------------------------------------------
// recommend() runs for every movie (~10,000), twice, each time your ratings change, on
// phones. Looking a director's name up 10,000 times is slow, so it works with numbers:
//
//   1. factsFor(movies), once per movie list: every genre, director, actor, decade and age
//      rating gets a number, and each movie's facts are stored as those numbers in plain
//      number lists (typed arrays).
//   2. recommend(): your likes ("how much do I like Keanu Reeves?") are laid out in lists
//      by the same numbers, so the loop over every movie only reads numbers and adds them up.
//
// The sums are the same sums, done in the same order, as the plain version kept in
// tests/helpers/recommend-plain.js. tests/logic/recommend-same.test.js runs both and fails if a
// single pick, star or reason differs.
//
// If you do this: tidy the loops below back into map() and filter() on the movies
// Then this happens: the picks stay right, but every redraw makes ~60,000 throwaway lists
// and Home freezes for about half a second on an old iPhone again.

// Gives every different value (a genre, a director's name, ...) the next whole number.
function numbering() {
  const ids = new Map();
  return { ids, of(value) {
    let id = ids.get(value);
    if (id === undefined) {
      id = ids.size;
      ids.set(value, id);
    }
    return id;
  } };
}

// Everything about a movie list that's the same for every person, worked out once per list
// (a list that grows gets new ones). It can be built a slice at a time (warmFacts below), so
// the first build never freezes the page; factsFor() itself always finishes it.
const listCache = new WeakMap();
function startFacts(movies) {
  const n = movies.length;
  return {
    size: n, done: 0,
    ...placesOf(movies, n),       // total: how long the list counts as; first, shift: see measureAsWhole below
    place: new Map(movies.map((m, i) => [m.id, i])),
    byId: new Map(movies.map((m) => [m.id, m])),
    typical: typicalFor(movies),
    twins: null,                      // movie id -> its other places, if a list ever holds an id twice
    known: new Float64Array(n),       // wellKnown(), 0 to 1
    drop: new Float64Array(n),        // quality(), 0 or less
    genreAt: new Int32Array(n + 1),   // movie i's genres are genres[genreAt[i]] up to genres[genreAt[i + 1]]
    genres: [],
    castAt: new Int32Array(n + 1),    // the same for its cast
    cast: [],
    voiced: new Uint8Array(n),        // 1 = animated: its (voice) actors don't count as actors you like
    director: new Int32Array(n), decade: new Int32Array(n), age: new Int32Array(n),
    lv: new Float64Array(n),          // log10 of its TMDB votes, NaN when it has none (NOD-529)
    year: new Float64Array(n),        // NaN when it has none
    gem: new Uint8Array(n),           // 1 = a hidden gem (listStats)
    mix: new Int32Array(n),           // which genre mix it has (its genres, in any order)
    order: new Int32Array(n),         // which genre list it has (its genres in the movie's own order: reasons depend on it)
    numbers: { genre: numbering(), director: numbering(), actor: numbering(), decade: numbering(), age: numbering(), mix: numbering(), order: numbering() },
  };
}
function fillFacts(f, movies, upTo) {
  const { genre, director, actor, decade, age, mix, order } = f.numbers;
  const { gem } = listStats(movies);
  for (let i = f.done; i < upTo; i++) {
    const m = movies[i];
    if (f.place.get(m.id) !== i) (f.twins ??= new Map()).set(m.id, [...(f.twins.get(m.id) || []), i]);
    const at = f.place.get(m.id);
    f.known[i] = wellKnown(at < f.first ? at : at + f.shift, f.total);
    f.drop[i] = quality(m, f.typical(m));
    f.lv[i] = m.tmdbVotes > 0 ? Math.log10(m.tmdbVotes) : NaN;
    f.year[i] = Number.isFinite(m.year) ? m.year : NaN;
    f.gem[i] = gem(m) ? 1 : 0;
    // The mix and the list as plain numbers when they fit (up to 8 genres, none twice, from
    // the first 31 genres seen): one bit per genre, and the genres' numbers in a row.
    let fits = m.genres.length <= 8;
    let bits = 0;
    let row = 0;
    for (const g of m.genres) {
      const id = genre.of(g);
      f.genres.push(id);
      if (id > 30 || bits & (1 << id)) fits = false;
      bits |= 1 << id;
      row = row * 32 + id + 1;
    }
    f.genreAt[i + 1] = f.genres.length;
    f.mix[i] = mix.of(fits ? bits : mixKey(m.genres));
    f.order[i] = order.of(fits ? row : m.genres.join("|"));
    if (m.cast) for (const c of m.cast) f.cast.push(actor.of(c));
    f.castAt[i + 1] = f.cast.length;
    f.voiced[i] = m.genres.includes("Animation") ? 1 : 0;
    f.director[i] = director.of(m.director);
    f.decade[i] = decade.of(decadeOf(m.year));
    f.age[i] = age.of(m.rating);
  }
  f.done = Math.max(f.done, upTo);
}
export function factsFor(movies) {
  let f = listCache.get(movies);
  if (!f || f.size !== movies.length) listCache.set(movies, (f = startFacts(movies)));
  if (f.done < f.size) fillFacts(f, movies, f.size);
  return f;
}

// Are a movie list's facts ready?
export const factsReady = (movies) => {
  const f = listCache.get(movies);
  return Boolean(f) && f.size === movies.length && f.done >= f.size;
};

// Gets a movie list's facts ready a slice at a time. Call it again until it says true.
// The page does this in short steps before the first picks (ui/derive.js), so no single step
// is long. recommend() never depends on it: it finishes whatever is left by itself.
export function warmFacts(movies, slice = 2500) {
  let f = listCache.get(movies);
  if (!f || f.size !== movies.length) {
    listCache.set(movies, (f = startFacts(movies)));
    return f.size === 0;
  }
  if (f.done < f.size) fillFacts(f, movies, Math.min(f.size, f.done + slice));
  return f.done >= f.size;
}

// ---- The whole list's yardsticks (NOD-529) ------------------------------------------------
// What a person's taste is compared with: how common each genre is, how many votes make a
// movie "lesser known" (under 3 in 4 of the list), a middling fame (log10 of the votes most
// movies have), and which movies are hidden gems (lesser known AND better than the usual for
// their genres). Worked out once per movie list.
//
// If you do this: call any movie with few votes a hidden gem
// Then this happens: a brand-new person's row fills with forgotten movies nobody liked. A gem
// must beat the usual score for its genres by GEM_UP even after its score is pulled toward the
// usual (logic/for-you/quality.js), so a 9.5 from 12 votes doesn't count.
const GEM_UP = 0.3;
const statsCache = new WeakMap();
export function listStats(movies) {
  let s = statsCache.get(movies);
  if (s && s.size === movies.length) return s;
  s = statsFrom(movies, listMeasures(movies));
  statsCache.set(movies, s);
  return s;
}
// The numbers listStats() is made from, as plain data: how many movies, each genre's share,
// the "lesser known" vote count and the middling fame.
function listMeasures(movies) {
  const count = new Map();
  const votes = [];
  const logs = [];
  for (const m of movies) {
    for (const g of m.genres) count.set(g, (count.get(g) || 0) + 1);
    const v = m.tmdbVotes > 0 ? m.tmdbVotes : 0;
    votes.push(v);
    if (v) logs.push(Math.log10(v));
  }
  votes.sort((a, b) => a - b);
  logs.sort((a, b) => a - b);
  return {
    total: movies.length,
    share: [...count].map(([g, c]) => [g, c / Math.max(1, movies.length)]),
    lesser: votes.length ? votes[Math.floor(votes.length * 0.75)] : 0,
    middle: logs.length ? logs[Math.floor(logs.length * 0.6)] : 0,
  };
}
function statsFrom(movies, { share, lesser, middle }) {
  const typical = typicalFor(movies);
  const gem = (m) => m.tmdbVotes > 0 && m.tmdbVotes < lesser && (pulledScore(m, typical(m)) ?? 0) >= typical(m) + GEM_UP;
  return { size: movies.length, share: new Map(share), lesser, middle, gem };
}

// ---- The first part of the movies, measured as the whole list (NOD-527) -------------------
// The website draws Home from the first ~2,000 movies while the rest are still downloading
// (data/movies-file.js). Fame, "lesser known", genre shares and usual scores are all measured
// against the whole list, so the first part carries the whole list's numbers (made by
// wholeMeasures() in build.mjs) and ui/derive.js hands them over with measureAsWhole().
// Then each movie in the first part gets exactly the guess it gets once every movie is here.
//
// If you do this: measure the first 2,000 movies as if they were the whole catalog
// Then this happens: every movie looks better known than it is, the gems change, and Home's
// billboard picks swap a second after Home shows, when the rest of the movies land.
// (Movies people added count in the whole list's numbers once everything is here, but not in
// these. There are few of them next to ~10,000, so the guesses barely move.)
const asWhole = new WeakMap();
export function wholeMeasures(movies) {
  return { ...listMeasures(movies), typical: genreTypicals(movies) };
}
// list: the first `first` movies of the catalog, then any movies people added.
export function measureAsWhole(list, whole, first) {
  asWhole.set(list, { whole, first });
  typicalAs(list, whole.typical);
  statsCache.set(list, statsFrom(list, whole));
  listCache.delete(list);
}
// A movie's place counts from the top of the whole list: the movies people added come after
// all of the catalog, not after its first part.
function placesOf(list, n) {
  const a = asWhole.get(list);
  if (!a) return { total: n, first: n, shift: 0 };
  const shift = a.whole.total - a.first;
  return { total: n + shift, first: a.first, shift };
}
