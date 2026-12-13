// How good TMDB's voters think a movie is, as a small push up or down for For You (NOD-414).
// The catalog's ORDER only says how famous a movie is, and famous is not the same as good:
// Bee Movie and Allegiant are very well known and rated about 6 out of 10.
//
// Each built-in movie can carry tmdbScore (0 to 10) and tmdbVotes (src/data/scores.js).
// quality() turns them into "points above or below a typical movie":
//   Typical movie (6.5)                    0
//   The Godfather (8.7 from 20,000 votes)  +2 (the most it can be)
//   Bee Movie (6.0 from 5,000 votes)       about -0.5
//   No score, or a movie people added      0, so it's never punished for being unknown
//
// If you do this: trust a 9.5 from 12 votes as much as a 9.5 from 12,000
// Then this happens: a tiny film with a handful of fans tops everyone's For You. So every
// score is pulled toward 6.5 as if it had TRUST_VOTES extra votes of exactly 6.5. A score
// only counts fully once far more people than that have voted.
export const TYPICAL = 6.5;
export const TRUST_VOTES = 300;
const MOST = 2;

export function quality(movie) {
  const s = movie?.tmdbScore;
  const v = movie?.tmdbVotes;
  if (typeof s !== "number" || typeof v !== "number" || v <= 0) return 0;
  const pulled = (v * s + TRUST_VOTES * TYPICAL) / (v + TRUST_VOTES);
  return Math.max(-MOST, Math.min(MOST, pulled - TYPICAL));
}

// TMDB's answer -> what src/data/scores.js keeps: [average x 10, votes to 2 digits].
// Small numbers keep the file small: 9,800 movies is about 300 KB, not 1 MB.
export function packScore(average, votes) {
  if (!Number.isFinite(average) || !Number.isFinite(votes) || votes < 1 || average <= 0) return null;
  const digits = 10 ** Math.max(0, Math.floor(Math.log10(votes)) - 1);
  return [Math.round(average * 10), Math.round(votes / digits) * digits];
}

// [78, 2100] -> { tmdbScore: 7.8, tmdbVotes: 2100 }, or {} when there is no score.
export function unpackScore(packed) {
  if (!Array.isArray(packed) || packed.length !== 2) return {};
  const [s, v] = packed;
  if (!Number.isInteger(s) || !Number.isInteger(v) || s < 1 || s > 100 || v < 1) return {};
  return { tmdbScore: s / 10, tmdbVotes: v };
}
