// The extra rows on Home, like a streaming site:
//   "Because you loved Se7en"     movies close to one you rated highly
//   "Your top Thriller picks"     your best-guess movies in a genre you rate high
//   "From directors you love"    unseen movies by directors you rate 4 stars or more
//   "Hidden gems for you"         good guesses for you from outside the best-known movies
//   "Under 100 minutes"           short picks for a weeknight
//   "Your best decade: the 1990s" picks from the decade you rate best
// and the row inside a movie's page:
//   "More like this"              the movies closest to the one you're looking at
// Pure functions: no page code, no AI, just counting. Tested in tests/rows.test.js.
//
// If you do this: let every row pick freely
// Then this happens: the same few movies show up in three rows at once. So each row skips
// movies already shown higher on the page (the `used` set).
import { decadeOf } from "./catalog.js";
import { pulledScore } from "./quality.js";

// How alike two movies are. Same director counts most, then shared actors, then genres.
//   Same director                      +3.5
//   Each shared main actor             +1.5 (up to 3)
//   Genre overlap (shared / all)       up to +2.5
//   Same decade                        +0.5
export function similarity(a, b) {
  if (!a || !b || a.id === b.id) return 0;
  let s = 0;
  if (sameDirector(a, b)) s += 3.5;
  const castB = new Set(b.cast || []);
  s += Math.min(3, (a.cast || []).filter((c) => castB.has(c)).length * 1.5);
  const ga = new Set(a.genres || []);
  const shared = (b.genres || []).filter((g) => ga.has(g)).length;
  const union = new Set([...(a.genres || []), ...(b.genres || [])]).size;
  if (union) s += (shared / union) * 2.5;
  if (a.year && b.year && decadeOf(a.year) === decadeOf(b.year)) s += 0.5;
  return s;
}

// "Unknown" is what a movie someone added gets when they left the director blank.
// If you do this: count two "Unknown" directors as the same person
// Then this happens: every movie added without a director looks like every other one.
const sameDirector = (a, b) => Boolean(a.director) && a.director !== "Unknown" && a.director === b.director;

const SIMILAR_ENOUGH = 2.5; // genre overlap alone (max 2.5) only passes when the genres match exactly
const LOOK_AT = 800;        // only the best-guess movies are considered, so rows stay good picks

// loved: [{ movie, rating, at }] you rated. ranked: recommend()'s list, best guess first.
// Returns [{ seed, items: [{ movie, score, reasons }] }], best seeds first.
export function becauseRows({ loved, ranked, used = new Set(), rows = 3, per = 14, min = 5 }) {
  const seeds = loved
    .filter((x) => x.rating >= 4)
    .sort((a, b) => b.rating - a.rating || (b.at || 0) - (a.at || 0));
  const pool = ranked.slice(0, LOOK_AT);
  const out = [];
  for (const seed of seeds) {
    if (out.length >= rows) break;
    const items = pool
      .filter((r) => !used.has(r.movie.id))
      .map((r) => ({ r, sim: similarity(seed.movie, r.movie) }))
      .filter((x) => x.sim >= SIMILAR_ENOUGH)
      .sort((a, b) => b.sim * 0.6 + b.r.score - (a.sim * 0.6 + a.r.score))
      .slice(0, per)
      .map((x) => x.r);
    if (items.length < min) continue;
    items.forEach((r) => used.add(r.movie.id));
    out.push({ seed: seed.movie, items });
  }
  return out;
}

// ---- "More like this": the row inside a movie's page -----------------------------------
// The movies closest to `movie`, closest first, using similarity() above. Two rules keep
// the row honest:
//   1. A movie has to share at least one genre with this one. Same director alone isn't
//      "like this": Schindler's List is not like Jurassic Park.
//   2. At most 4 come from the same director, so the row stays a mix.
// Your taste never decides who gets in. It only settles ties: when two movies are equally
// close, the one you'd like more goes first (liking). Still tied? The one that comes first
// in `movies` wins, and the catalog lists the best-known movies first.
//
// If you do this: take out rule 2
// Then this happens: The Dark Knight's row is 12 Christopher Nolan movies and nothing else.
//
//   skip(movie)   true for movies that must never show (Not interested, your exclude lists)
//   liking(id)    how much you'd like a movie, as a number (Markey's guess, or your rating)
// Returns [{ movie, sim, why }]. why is whyAlike()'s reason, for the line under the poster.
const ALIKE_ENOUGH = 1.25;   // sharing half the genres is enough on its own
const SAME_DIRECTOR_MAX = 4;

export function moreLikeThis(movie, movies, { skip = () => false, liking = () => 0, limit = 12 } = {}) {
  if (!movie) return [];
  const mine = new Set(movie.genres || []);
  const close = [];
  for (const m of movies) {
    if (!m || m.id === movie.id) continue;
    if (!(m.genres || []).some((g) => mine.has(g))) continue;
    const sim = similarity(movie, m);
    if (sim < ALIKE_ENOUGH || skip(m)) continue;
    // Rounded, so two movies that are equally close really do tie.
    close.push({ movie: m, sim: Math.round(sim * 100) / 100, like: Number(liking(m.id)) || 0 });
  }
  close.sort((a, b) => b.sim - a.sim || b.like - a.like); // sort() keeps ties in catalog order
  const out = [];
  let byDirector = 0;
  for (const x of close) {
    if (out.length >= limit) break;
    if (sameDirector(movie, x.movie) && ++byDirector > SAME_DIRECTOR_MAX) continue;
    out.push({ movie: x.movie, sim: x.sim, why: whyAlike(movie, x.movie) });
  }
  return out;
}

// Why b is like a, strongest reason only: same director, then a shared actor, then genres.
export function whyAlike(a, b) {
  if (sameDirector(a, b)) return { type: "director", director: b.director };
  const cast = new Set(b.cast || []);
  const actor = (a.cast || []).find((c) => cast.has(c));
  if (actor) return { type: "actor", actor };
  const theirs = new Set(b.genres || []);
  return { type: "genre", genres: (a.genres || []).filter((g) => theirs.has(g)) };
}

// genres: computeTaste().genres (best first). Only genres you rate above your average count:
// taste.js gives each genre a score (above 0 = you like it more than usual); without one,
// the genre's average rating is compared with yours.
export function genreRows({ genres, avg, ranked, used = new Set(), rows = 2, per = 14, min = 5 }) {
  const out = [];
  for (const g of genres) {
    if (out.length >= rows) break;
    const liked = g.score != null ? g.score > 0 : avg == null || (g.avg ?? 0) >= avg;
    if (!liked) continue;
    const items = ranked.filter((r) => !used.has(r.movie.id) && r.movie.genres.includes(g.name)).slice(0, per);
    if (items.length < min) continue;
    items.forEach((r) => used.add(r.movie.id));
    out.push({ genre: g.name, items });
  }
  return out;
}

// ---- Four more rows: directors you love, hidden gems, under 100 minutes, your decade ------
// All four pick from `ranked` (recommend()'s list, best guess for you first), so every movie
// in them is one Markey thinks you'd like. Each row adds one plain rule on top:
//
//   directors   the director is one you've rated 2+ movies from, averaging 4 stars or more.
//               At most 6 per director, so one name can't fill the row.
//   gems        the movie is one fewer people know. The catalog has no "how good is it"
//               number. Its ORDER is the only fame signal: hand-picked movies first, then
//               the rest by how many people voted on TMDB. A gem sits in places 3,000 to
//               6,500 of that order: past the well-known ones, but not at the very bottom,
//               where almost nobody voted. So "hidden gem" honestly means: less famous, and
//               it fits your taste. Movies people added themselves have no place in that
//               order, so they're left out. And since NOD-414 a gem must also be one TMDB's
//               voters rate well (7 or more out of 10, see GEM_SCORE), so "less famous"
//               never means "less famous because it's bad". A movie with no score yet keeps
//               the old rule.
//   short       runtime under 100 minutes.
//   decade      from the decade you rate best (3+ watched there, liked more than usual).
//
// If you do this: show a row with 2 movies in it
// Then this happens: Home looks broken, a row that ends before the screen does. So a row
// needs at least 6 movies (`min`) or it doesn't show at all.
//
// Every row skips movies already on the page and marks its own as shown (the `used` set),
// so no movie is in two rows.
export const GEM_FROM = 3000;
export const GEM_TO = 6500;
// A gem's TMDB score, after pulledScore() pulls it toward 6.5 by its vote count, must be at
// least 7. A 7.2 from 40 votes doesn't make it; a 7.2 from 3,000 does.
export const GEM_SCORE = 7;
const GEM_LOOK_AT = 2500;
const rated = (m) => typeof m.tmdbScore === "number";
// One rule for every "Hidden gems" (Home row, Search filter, Swipe deck).
// place: the catalog place of each movie, as a Map of id -> place or a function (id) -> place.
export function isGem(m, place) {
  const at = typeof place === "function" ? place(m.id) : place?.get(m.id);
  return at >= GEM_FROM && at < GEM_TO && (!rated(m) || pulledScore(m) >= GEM_SCORE);
}
export const SHORT_UNDER = 100;
const DIRECTOR_LOVED = 4;
const PER_DIRECTOR = 6;

function takeRow(key, title, picks, used, per, min) {
  const items = picks.slice(0, per);
  if (items.length < min) return null;
  items.forEach((r) => used.add(r.movie.id));
  return { key, title, items };
}

// directors: computeTaste().directors. Returns { key, title, items } or null.
//
// If you do this: work this row out AFTER the "Because you loved" rows
// Then this happens: it never shows. Those rows count "same director" highest, so they
// take every movie by the directors you love first. So Home works this row out first
// (it only takes 6 per director, the rest stay free) and still shows it lower down.
export function directorRow({ directors = [], ranked, used = new Set(), per = 14, min = 6 }) {
  const loved = new Set(directors.filter((d) => d.avg != null && d.avg >= DIRECTOR_LOVED && d.name !== "Unknown").map((d) => d.name));
  if (!loved.size) return null;
  const count = new Map();
  const picks = ranked.filter((r) => {
    const d = r.movie.director;
    if (used.has(r.movie.id) || !loved.has(d)) return false;
    count.set(d, (count.get(d) || 0) + 1);
    return count.get(d) <= PER_DIRECTOR;
  });
  return takeRow("directors", "From directors you love", picks, used, per, min);
}

//   decades   computeTaste().decades (best first)
//   fame      Map of movie id -> place in the catalog (0 = best known)
// Returns [{ key, title, items }]: gems, short, decade, each only if it has enough movies.
export function moreRows({ ranked, decades = [], fame = new Map(), used = new Set(), per = 14, min = 6 }) {
  const pool = ranked.slice(0, LOOK_AT);
  const free = (r) => !used.has(r.movie.id);
  const out = [];
  const add = (key, title, test) => {
    const row = takeRow(key, title, pool.filter((r) => free(r) && test(r.movie)), used, per, min);
    if (row) out.push(row);
  };
  // Gems look further down your list: since NOD-414 the badly rated less-famous movies sink, so
  // few gems reach the top 800, though the well rated ones are still good guesses for you.
  const gems = ranked.slice(0, GEM_LOOK_AT).filter((r) => free(r) && isGem(r.movie, fame));
  const gemRow = takeRow("gems", "Hidden gems for you", gems, used, per, min);
  if (gemRow) out.push(gemRow);
  add("short", `Under ${SHORT_UNDER} minutes`, (m) => m.runtime > 0 && m.runtime < SHORT_UNDER);
  const decade = decades.find((d) => d.name !== "Unknown" && d.count >= 3 && d.score > 0);
  if (decade) add("decade", `Your best decade: the ${decade.name}`, (m) => decadeOf(m.year) === decade.name);
  return out;
}

// The pick's reason to show, most personal first: a friend sent it, a friend loved it,
// same director, same actor, like a movie you loved, then genre.
const PRIORITY = ["sent", "friend", "director", "actor", "similar", "genre", "starter"];
export function bestReason(reasons = []) {
  return [...reasons].sort((a, b) => PRIORITY.indexOf(a.type) - PRIORITY.indexOf(b.type))[0] || null;
}
