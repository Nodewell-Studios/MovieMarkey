// "Pick for tonight": you say how much time you have, Markey picks ONE movie.
// Math only, no AI: it walks your Marked list, best guess first, and takes the first
// movie that fits the time. "Not this one" moves to the next best. Saves nothing.
// Pure functions, tested in tests/tabs/tonight.test.js.
//
// If you do this: pick at random instead of best-first
// Then this happens: the same tap can give a different movie each time, the tests can't
// check it, and "Not this one" could hand back the movie you just turned down.

// How much time you have. max is the longest movie that fits, in minutes.
export const TIMES = {
  short: { label: "Under 1½ hours", max: 90 },
  two: { label: "About 2 hours", max: 135 },
  any: { label: "Any length", max: Infinity },
};
export const POOL = 20; // top picks to choose from when the Marked list can't help

// Does this movie fit the time? A movie with no length saved only fits "Any length":
// we can't promise it's short.
export function fitsTime(movie, time) {
  const t = TIMES[time] || TIMES.any;
  if (t.max === Infinity) return true;
  return Number.isFinite(movie.runtime) && movie.runtime > 0 && movie.runtime <= t.max;
}

// marked   your Marked list, already ranked best first: [{ movie, score }]
// picks    your For You picks, ranked best first (used when nothing Marked fits)
// time     "short" | "two" | "any"
// skip     how many times "Not this one" was tapped
// entries  your saved movies, hidden: your "Not interested" list (both double-checked here)
// Returns { movie, score, from: "marked" | "picks", at, total } or null when nothing fits.
export function pickTonight({ marked = [], picks = [], time = "any", skip = 0, entries = {}, hidden = {} }) {
  const ok = (r) => r?.movie && entries?.[r.movie.id]?.s !== "watched" && !hidden?.[r.movie.id] && fitsTime(r.movie, time);
  let from = "marked";
  let pool = marked.filter(ok);
  if (!pool.length) {
    from = "picks";
    pool = [];
    for (const r of picks) {
      if (ok(r)) pool.push(r);
      if (pool.length === POOL) break;
    }
  }
  if (!pool.length) return null;
  // After the last one, "Not this one" starts again from the best.
  const at = ((Math.trunc(skip) || 0) % pool.length + pool.length) % pool.length;
  return { movie: pool[at].movie, score: pool[at].score, from, at, total: pool.length };
}
