// v2 server logic: "slow down" for the server functions (NOD-470).
//
// Counts each person's requests in the function's own memory. Nothing is saved anywhere,
// so nothing about who asked for what is kept. A server function can run as several
// copies and each forgets when it restarts, so this is a speed bump, not a wall: the wall
// is the daily budget in the database (supabase/migrations/0023_limits.sql).
//
// If you do this: take the limiter out of a server function
// Then this happens: one person with a loop in the browser console can make thousands of
// outside lookups a minute on MovieMarkey's free allowances.

// makeLimiter(120, 60_000) -> allow(id): true for the first 120 asks a minute from `id`.
export function makeLimiter(max, windowMs, maxPeople = 5000) {
  const seen = new Map(); // id -> { start, n }
  function allow(id, now = Date.now()) {
    const key = String(id);
    let row = seen.get(key);
    if (!row || now - row.start >= windowMs) {
      if (!row && seen.size >= maxPeople) {
        for (const [k, v] of seen) if (now - v.start >= windowMs) seen.delete(k);
        if (seen.size >= maxPeople) seen.clear(); // memory stays small, whatever happens
      }
      row = { start: now, n: 0 };
      seen.set(key, row);
    }
    row.n += 1;
    return row.n <= max;
  }
  allow.size = () => seen.size; // how many people it is holding, for the tests
  return allow;
}

// The site-wide lookups allowed per day (UTC), counted by spend_budget() in the database.
//   triggers: asks sent to DoesTheDogDie (a movie takes up to 3). They give 5,000 a month;
//             150 a day is 4,650 in a 31-day month.
//   add:      new movies saved from TMDB. Each is a row or two in the free database.
export const DAILY_BUDGET = { triggers: 150, add: 1000 };
