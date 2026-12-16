// How src/data/scores.js packs a TMDB score. It lives in src/data because the movie list there
// unpacks it, and data never imports from logic. src/logic/for-you/quality.js re-exports it.

// [78, 2100] -> { tmdbScore: 7.8, tmdbVotes: 2100 }, or {} when there is no score.
export function unpackScore(packed) {
  if (!Array.isArray(packed) || packed.length !== 2) return {};
  const [s, v] = packed;
  if (!Number.isInteger(s) || !Number.isInteger(v) || s < 1 || s > 100 || v < 1) return {};
  return { tmdbScore: s / 10, tmdbVotes: v };
}
