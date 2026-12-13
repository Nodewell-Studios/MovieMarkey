// TMDB's score for each built-in movie: id -> [average x 10, number of votes].
// [78, 2100] means 7.8 out of 10 from about 2,100 votes. Votes are rounded to 2 digits.
// MADE BY scripts/tmdb-scores.mjs (GitHub Action "TMDB scores"). Don't edit by hand.
// Used by src/logic/quality.js. Movies missing here count as average.
export const SCORES = {
};
