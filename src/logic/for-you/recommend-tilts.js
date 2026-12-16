// For You's per-person nudges (NOD-529), on top of the guess in logic/for-you/recommend.js.
import { WEIGHTS } from "./recommend-weights.js";
import { listStats } from "./recommend-facts.js";

// Per-person nudges on top of the guess (NOD-529). One place, shared with the plain version of
// the math in tests/helpers/recommend-plain.js, so both always agree.
//
//   fame sized to you: someone who only rates small films gets less of the wellKnown bonus
//   your usual fame ("band"): a movie with 10x more (or fewer) votes than the movies you rate
//     is fine; past that it loses W.band stars per tenfold. A lover of 200-vote dramas isn't
//     handed a 30,000-vote blockbuster.
//   what you watch ("exposure"): 40 horror films rated 2.5 still says you like horror. The
//     share of your movies in a genre, above that genre's share of the whole list, counts.
//   your era: "newer movies" sinks anything before 2000, "classics" anything from 2000 on,
//     fading as your own ratings take over.
//   hidden gems: Titus's call (Dec 14) for brand-new people. Your best W.gemSlots lesser-known
//     movies that beat the usual score for their genres get a small lift, which fades as you
//     rate. Only in a genre you like: a gem you'd never pick (a sports documentary for an
//     action fan) gets nothing.
// If you do this: lift EVERY hidden gem instead of the best few
// Then this happens: a brand-new Pixar fan's row is all small films and loses Coco and Inside
// Out. Titus asked to MIX gems in, so only a few are lifted.
//
// If you do this: count only the stars of a genre, not how much of it you watch
// Then this happens: a harsh horror fan whose average is 2.5 gets no horror at all.
// If you do this: drop the fade on the era and gem nudges
// Then this happens: someone with 300 ratings who once said "newer movies" can never get a
// classic they'd love, and their row keeps chasing unknown films they never asked for.
export function tasteTilts({ mine, starter, movies, knownOf }) {
  const W = WEIGHTS;
  const stats = listStats(movies);
  const n = mine.length;
  let knownSum = 0;
  let logSum = 0;
  let logCount = 0;
  const count = new Map();
  for (const x of mine) {
    knownSum += knownOf(x.movie);
    if (x.movie.tmdbVotes > 0) {
      logSum += Math.log10(x.movie.tmdbVotes);
      logCount += 1;
    }
    for (const g of x.movie.genres) count.set(g, (count.get(g) || 0) + 1);
  }
  const usualKnown = (knownSum + W.bandProof * W.usualKnown) / (n + W.bandProof);
  const exposure = new Map();
  for (const [g, c] of count) {
    const lift = c / (n + W.exposureProof) - (stats.share.get(g) || 0);
    if (lift > 0) exposure.set(g, W.exposure * lift);
  }
  const era = starter?.era === "new" ? -1 : starter?.era === "classic" ? 1 : 0;
  return {
    fame: W.wellKnown * Math.min(1, usualKnown / W.usualKnown),
    usual: (logSum + W.bandProof * stats.middle) / (logCount + W.bandProof),
    // A brand-new person has no usual fame yet: the band starts at 0 and grows as they rate.
    band: W.band * logCount / (logCount + W.bandProof),
    exposure,
    era,
    eraDrop: era ? W.starterEraDrop * W.neutralFor / (n + W.neutralFor) : 0,
    gem: W.gem * W.gemFor / (n + W.gemFor),
  };
}

// The band nudge for a movie whose votes are 10^lv (NaN = no votes: no nudge).
export function bandTilt(t, lv) {
  const d = Math.abs(lv - t.usual) - 1;
  return d > 0 ? -Math.min(WEIGHTS.bandFloor, t.band * d) : 0;
}
// Lifts the best few hidden gems (candidates `gems`, by their place in `ranks`): best guess
// first, ties in list order, the same as the final sort.
export function liftGems(t, ranks, gems) {
  if (!(t.gem > 0) || !gems.length) return;
  gems.sort((x, y) => ranks[y] - ranks[x] || x - y);
  for (const k of gems.slice(0, WEIGHTS.gemSlots)) ranks[k] += t.gem;
}
// The era nudge for a movie from `year`.
export function eraTilt(t, year) {
  if (!Number.isFinite(year)) return 0;
  return (t.era < 0 && year < 2000) || (t.era > 0 && year >= 2000) ? -t.eraDrop : 0;
}
