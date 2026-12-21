// How good TMDB's voters think a movie is, used to SINK famous-but-bad movies in For You
// (NOD-414). The catalog's ORDER only says how famous a movie is, and famous is not the same
// as good: Bee Movie and Allegiant are very well known and rated about 6 out of 10.
//
// Each built-in movie can carry tmdbScore (0 to 10) and tmdbVotes (src/data/scores.js).
//
// pulledScore(): the score, trusted more the more people voted.
// If you do this: trust a 9.5 from 12 votes as much as a 9.5 from 12,000
// Then this happens: a tiny film with a handful of fans looks like a masterpiece. So every
// score is pulled toward the usual score as if it had TRUST_VOTES extra votes of exactly that.
//
// quality(): how far BELOW the usual score for its genres a movie is (0 or less).
//   A typical or better movie                    0
//   Bee Movie (6.1 from 5,500 votes, comedy)     about -0.4
//   The Room (4.0 from 1,600 votes)              about -2 (the most it can be)
//   No score, or a movie people added            0, so it's never punished for being unknown
//
// If you do this: also give acclaimed movies a bonus (MOST_UP above 0)
// Then this happens: nearly every famous movie scores above its genre's usual, so the bonus
// lands on all of them, and it pushed "newer movies" fans toward 1970s classics and Pixar fans
// toward R-rated comedies in the tests. Sinking the bad ones is what fixes Bee Movie.
//
// If you do this: compare every movie with the same 6.5
// Then this happens: TMDB's voters score whole genres lower (horror averages 6.2, animation
// 7.1), so a horror fan's picks drift toward other genres. So `typical` is the usual score for
// THIS movie's genres (typicalFor below), and a movie is only compared with its own kind.
export const TYPICAL = 6.5;
const TRUST_VOTES = 300;
const MOST_UP = 0;
const MOST_DOWN = 2;

export function pulledScore(movie, typical = TYPICAL) {
  const s = movie?.tmdbScore;
  const v = movie?.tmdbVotes;
  if (typeof s !== "number" || typeof v !== "number" || v <= 0) return null;
  return (v * s + TRUST_VOTES * typical) / (v + TRUST_VOTES);
}

export function quality(movie, typical = TYPICAL) {
  const pulled = pulledScore(movie, typical);
  return pulled == null ? 0 : Math.max(-MOST_DOWN, Math.min(MOST_UP, pulled - typical));
}

// The usual TMDB score of each genre in a movie list (movies with 50+ votes), worked out once
// per list. Returns (movie) -> the average of its genres' usual scores, or TYPICAL.
const typicalCache = new WeakMap();
export function typicalFor(movies) {
  if (!typicalCache.has(movies)) typicalCache.set(movies, typicalFrom(genreTypicals(movies)));
  return typicalCache.get(movies);
}
// Each genre's usual score in a movie list: [[genre, average], ...].
export function genreTypicals(movies) {
  const acc = new Map();
  for (const m of movies) {
    if (typeof m.tmdbScore !== "number" || !(m.tmdbVotes >= 50)) continue;
    for (const g of m.genres || []) {
      const a = acc.get(g) || { sum: 0, n: 0 };
      a.sum += m.tmdbScore;
      a.n += 1;
      acc.set(g, a);
    }
  }
  // A genre needs 20 scored movies before its own average is trusted.
  return [...acc].filter(([, a]) => a.n >= 20).map(([g, a]) => [g, a.sum / a.n]);
}
function typicalFrom(pairs) {
  const byGenre = new Map(pairs);
  return (movie) => {
    const known = (movie?.genres || []).filter((g) => byGenre.has(g)).map((g) => byGenre.get(g));
    return known.length ? known.reduce((x, y) => x + y, 0) / known.length : TYPICAL;
  };
}
// Gives a list the usual scores measured over a bigger one (recommend-facts.js measureAsWhole).
export const typicalAs = (movies, pairs) => typicalCache.set(movies, typicalFrom(pairs));

// TMDB's answer -> what src/data/scores.js keeps: [average x 10, votes to 2 digits].
// Small numbers keep the file small: 9,800 movies is about 300 KB, not 1 MB.
export function packScore(average, votes) {
  if (!Number.isFinite(average) || !Number.isFinite(votes) || votes < 1 || average <= 0) return null;
  const digits = 10 ** Math.max(0, Math.floor(Math.log10(votes)) - 1);
  return [Math.round(average * 10), Math.round(votes / digits) * digits];
}

export { unpackScore } from "../../data/score-format.js";
