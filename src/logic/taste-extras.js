// Extra numbers for your own Taste page: the next milestone, this year against last
// year, your records, and the genres you haven't tried. Pure functions (no screen,
// nothing saved): everything is worked out from the Watched list you already have.
// Tested in tests/tabs/taste-extras.test.js. views/profile.js draws what these return.

// The next round number to aim for.
const MILESTONES = [5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
export function nextMilestone(watchedCount) {
  // Past 1,000 the goals go up a thousand at a time.
  const goal = MILESTONES.find((m) => m > watchedCount) ?? (Math.floor(watchedCount / 1000) + 1) * 1000;
  return { goal, left: goal - watchedCount };
}

// How many movies you marked Watched this year and last year.
export function yearCompare(entries, now = Date.now()) {
  const year = new Date(now).getFullYear();
  let thisYear = 0;
  let lastYear = 0;
  for (const e of Object.values(entries || {})) {
    if (e?.s !== "watched" || !(e.at > 0)) continue;
    const y = new Date(e.at).getFullYear();
    if (y === year) thisYear += 1;
    else if (y === year - 1) lastYear += 1;
  }
  return { year, thisYear, lastYear };
}

// Your records: the longest, shortest, oldest and newest movie you've watched, and the
// first one you logged. Each is { movie, e } or null when nothing fits.
//
// If you do this: count a movie with no length saved as 0 minutes
// Then this happens: it wins "shortest movie" even though nobody knows how long it is.
export function records(entries, moviesById) {
  const watched = Object.entries(entries || {})
    .filter(([, e]) => e?.s === "watched")
    .map(([id, e]) => ({ movie: moviesById.get(id), e }))
    .filter((x) => x.movie);
  const best = (list, score) => list.reduce((top, x) => (top === null || score(x) > score(top) ? x : top), null);
  const timed = watched.filter((x) => x.movie.runtime > 0);
  const dated = watched.filter((x) => x.movie.year > 0);
  const logged = watched.filter((x) => x.e.at > 0);
  const minutes = timed.reduce((n, x) => n + x.movie.runtime, 0);
  return {
    longest: best(timed, (x) => x.movie.runtime),
    shortest: timed.length > 1 ? best(timed, (x) => -x.movie.runtime) : null,
    oldest: best(dated, (x) => -x.movie.year),
    newest: dated.length > 1 ? best(dated, (x) => x.movie.year) : null,
    first: logged.length > 1 ? best(logged, (x) => -x.e.at) : null,
    // All your movies back to back, in days (one decimal).
    days: Math.round(minutes / 144) / 10,
  };
}

// Genres you haven't watched a single movie from. `tasteGenres` is taste.genres.
export const blindSpots = (tasteGenres, allGenres) => {
  const seen = new Set((tasteGenres || []).filter((g) => g.count > 0).map((g) => g.name));
  return allGenres.filter((g) => !seen.has(g));
};
