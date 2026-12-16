// The For You math in its plain, slow form: one movie at a time, the way you'd say it out
// loud. It is the math src/logic/for-you/recommend.js used until Dec 2026 (NOD-516), kept here only
// as a CHECK: tests/logic/recommend-same.test.js runs both on the same people and the picks, their
// order, the stars and the reasons must match exactly.
//
// If you do this: change the pick math on purpose (new weights are fine, they're shared)
// Then this happens: tests/logic/recommend-same.test.js fails, because the two no longer agree.
// Make the same change here, or, when the math is replaced for good, delete this file and
// that test together.
import { decadeOf } from "../../src/logic/catalog.js";
import { rated, average } from "../../src/logic/taste.js";
import { quality, typicalFor } from "../../src/logic/for-you/quality.js";
import { WEIGHTS, baseline, wellKnown, starterSeeds, friendWeight, tasteTilts, bandTilt, eraTilt, liftGems, listStats } from "../../src/logic/for-you/recommend.js";

// "How much do I like X compared with my baseline?" for every genre/director/actor/decade.
// Dividing by (count + proof) keeps one lucky movie from counting too much.
// "seed" holds the taste starter answers as pretend ratings: { key: amount }.
// Each item can carry a weight w (hidden movies count half).
function affinity(list, keysOf, myAvg, seed = {}, proof = 1) {
  const acc = new Map();
  for (const [key, amount] of Object.entries(seed)) acc.set(key, { sum: amount, count: 1 });
  for (const item of list) {
    const w = item.w ?? 1;
    for (const key of keysOf(item.movie)) {
      const a = acc.get(key) || { sum: 0, count: 0 };
      a.sum += w * (item.rating - myAvg);
      a.count += w;
      acc.set(key, a);
    }
  }
  const out = new Map();
  for (const [key, a] of acc) out.set(key, a.sum / (a.count + proof));
  return out;
}

// Voice actors in an animated movie don't count as "actors you like": loving Toy Story
// doesn't mean you want every Tom Hanks drama.
const actorsOf = (m) => (m.genres.includes("Animation") ? [] : m.cast || []);
// Each movie's genre list is turned into a key once and remembered (it was re-sorted for
// every movie on every redraw).
const mixKeys = new WeakMap();
const mixKey = (genres) => {
  let key = mixKeys.get(genres);
  if (key == null) { key = [...genres].sort().join("|"); mixKeys.set(genres, key); }
  return key;
};
const ageOf = (m) => (m.rating && m.rating !== "NR" ? [m.rating] : []);

// How fully a movie's genre mix matches the mixes you've rated. The closest match (in either
// direction) wins, scaled by the overlap: the same three genres = all of it, one shared
// genre out of three = one ninth. Worked out once per mix, since thousands of movies share one.
function mixScorer(mixAff) {
  const mixes = [...mixAff].map(([key, value]) => ({ genres: key.split("|"), value }));
  const memo = new Map();
  return (genres) => {
    const key = mixKey(genres);
    if (memo.has(key)) return memo.get(key);
    let best = 0;
    for (const r of mixes) {
      const shared = r.genres.filter((g) => genres.includes(g)).length;
      if (!shared) continue;
      const v = (shared / (r.genres.length + genres.length - shared)) ** 2 * r.value;
      if (Math.abs(v) > Math.abs(best)) best = v;
    }
    memo.set(key, best);
    return best;
  };
}

// The guess that's shown never tops 5 stars. Above 4 it climbs more and more slowly, so 5
// stars is rare and means something, and two strong picks never tie (a hard cut-off at 5
// made every pick of a generous rater tie, and the order fell back to the catalog's).
const shown = (guess) => (guess <= 4 ? Math.max(0.5, guess) : 4 + (1 - Math.exp(4 - guess)));

// Lookups by id and each movie's place in the list, worked out once per list instead of on
// every redraw (a list that grows gets new ones).
const listCache = new WeakMap();
function lookupsFor(movies) {
  let c = listCache.get(movies);
  if (!c || c.size !== movies.length) {
    c = { size: movies.length, byId: new Map(movies.map((m) => [m.id, m])), place: new Map(movies.map((m, i) => [m.id, i])) };
    listCache.set(movies, c);
  }
  return c;
}

// pool (optional): a Set of movie ids to guess for, whatever you've done with them. The group
// picker used it to guess every person's stars for the same movies.
export function recommendPlain({ myEntries, friends = [], movies, inbox = [], limit = 12, from = "unwatched", starter = null, hidden = {}, pool = null, reviews = {} }) {
  const { byId, place } = lookupsFor(movies);
  const mine = rated(myEntries)
    .map((x) => ({ ...x, movie: byId.get(x.movieId) }))
    .filter((x) => x.movie)
    // Only "is there a review?" matters. The words are never read.
    .map((x) => (reviews?.[x.movieId]?.text?.trim() ? { ...x, w: WEIGHTS.reviewedWeight } : x));
  const myAvg = baseline(mine.map((x) => x.rating));
  const dislikes = Object.keys(hidden || {})
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((movie) => ({ movie, rating: myAvg + WEIGHTS.notInterested, w: WEIGHTS.notInterestedWeight }));
  const signals = [...mine, ...dislikes];

  const seeds = starterSeeds(starter);
  const P = WEIGHTS.proof;
  const genreAff = affinity(signals, (m) => m.genres, myAvg, seeds.genres, P.genre);
  const mixOf = mixScorer(affinity(signals, (m) => [mixKey(m.genres)], myAvg, {}, P.genreMix));
  const directorAff = affinity(signals, (m) => [m.director], myAvg, {}, P.director);
  const actorAff = affinity(signals, actorsOf, myAvg, {}, P.actor);
  const decadeAff = affinity(mine, (m) => [decadeOf(m.year)], myAvg, seeds.decades, P.decade);
  const ageAff = affinity(signals, ageOf, myAvg, {}, P.ageRating);
  const typical = typicalFor(movies);
  const loved = mine.filter((x) => x.rating >= 4).sort((a, b) => b.rating - a.rating);
  const explain = explainer({ loved, genreAff, starter });
  const tilt = tasteTilts({ mine, starter, movies, knownOf: (m) => wellKnown(place.get(m.id), movies.length) });
  const { gem } = listStats(movies);

  const friendData = friends.map((f) => {
    const fr = rated(f.entries);
    return {
      id: f.id,
      weight: friendWeight(f.match),
      avg: average(fr.map((x) => x.rating)) ?? 3,
      ratings: new Map(fr.map((x) => [x.movieId, x.rating])),
    };
  });
  const sentBy = new Map();
  for (const r of inbox) if (!sentBy.has(r.movieId)) sentBy.set(r.movieId, r.from);

  const candidates = movies.filter((m) => {
    if (pool) return pool.has(m.id);
    const s = myEntries?.[m.id]?.s;
    if (from === "want") return s === "want";
    return s !== "watched" && s !== "want"; // Not interested movies stay in, ranked far down (see notInterestedSink)
  });

  const results = candidates.map((movie, index) => {
    const g = average(movie.genres.map((x) => genreAff.get(x) || 0)) || 0;
    const d = directorAff.get(movie.director) || 0;
    const known = actorsOf(movie).filter((c) => actorAff.has(c)).map((c) => actorAff.get(c));
    const a = average(known) || 0;
    const dec = decadeAff.get(decadeOf(movie.year)) || 0;
    const age = ageAff.get(movie.rating) || 0;
    const content = WEIGHTS.genre * g + WEIGHTS.genreMix * mixOf(movie.genres) + WEIGHTS.director * d
      + WEIGHTS.actor * a + WEIGHTS.decade * dec + WEIGHTS.ageRating * age;
    const fame = tilt.fame * wellKnown(place.get(movie.id), movies.length) + WEIGHTS.quality * quality(movie, typical(movie));
    // NOD-529 nudges: your usual fame, what you watch, your era. Hidden gems are lifted below.
    const watch = average(movie.genres.map((x) => tilt.exposure.get(x) || 0)) || 0;
    const lv = movie.tmdbVotes > 0 ? Math.log10(movie.tmdbVotes) : NaN;
    const nudge = (lv === lv ? bandTilt(tilt, lv) : 0) + watch + eraTilt(tilt, movie.year);

    let num = 0;
    let den = 0;
    let fan = null; // the friend who liked it most, weighted by trust
    for (const f of friendData) {
      const r = f.ratings.get(movie.id);
      if (r == null) continue;
      num += f.weight * (r - f.avg);
      den += f.weight;
      if (r >= 4 && (!fan || f.weight * r > fan.weight * fan.rating)) fan = { who: f.id, rating: r, weight: f.weight };
    }
    const social = den ? num / (den + 0.25) : 0;
    const sender = sentBy.get(movie.id);
    // rank: the real guess, used for the order. score: the guess that's shown, never above 5.
    const rank = myAvg + content + fame + nudge + WEIGHTS.social * social + (sender ? WEIGHTS.sentByFriend : 0)
      - (hidden?.[movie.id] ? WEIGHTS.notInterestedSink : 0);

    return { movie, score: shown(rank), rank, reasons: explain({ movie, sender, fan }), index, gem: gem(movie) && g > 0 };
  });
  const ranks = results.map((r) => r.rank);
  liftGems(tilt, ranks, results.filter((r) => r.gem).map((r) => r.index));
  results.forEach((r, k) => { if (ranks[k] !== r.rank) { r.rank = ranks[k]; r.score = shown(r.rank); } });

  // Ties keep catalog order, which starts with classics.
  results.sort((a, b) => b.rank - a.rank || a.index - b.index);
  return results.slice(0, limit).map(({ index, gem: _gem, ...r }) => r);
}

// Up to two short reasons per pick, strongest first. The page turns them into words.
//
// If you do this: look through every loved movie again for each of the ~9,800 candidates
// Then this happens: someone with 300 loved movies makes For You do millions of checks on
// every redraw. So the loved movies are sorted into lookups (by director, by actor, by genre
// mix) once, and each candidate just looks itself up. Same reasons as before, much faster.
function explainer({ loved, genreAff, starter }) {
  const byDirector = new Map(); // director -> the first two loved movies of theirs (best first)
  const byActor = new Map();    // actor -> how many loved movies they're in
  const lovedIds = new Set();
  for (const x of loved) {
    lovedIds.add(x.movie.id);
    const list = byDirector.get(x.movie.director) || [];
    if (list.length < 2) byDirector.set(x.movie.director, [...list, x]);
    for (const c of new Set(x.movie.cast || [])) byActor.set(c, (byActor.get(c) || 0) + 1);
  }
  const similarMemo = new Map();
  const similarTo = (genres) => {
    const key = mixKey(genres);
    if (similarMemo.has(key)) return similarMemo.get(key);
    let best = null;
    for (const x of loved) {
      const overlap = x.movie.genres.filter((g) => genres.includes(g)).length;
      if (overlap >= 2 && (!best || overlap > best.overlap)) best = { movieId: x.movieId, overlap };
    }
    similarMemo.set(key, best);
    return best;
  };

  return ({ movie, sender, fan }) => {
    const reasons = [];
    if (sender) reasons.push({ type: "sent", who: sender });
    const sameDirector = (byDirector.get(movie.director) || []).find((x) => x.movie.id !== movie.id);
    if (sameDirector) reasons.push({ type: "director", movieId: sameDirector.movieId, director: movie.director });
    if (!sameDirector) {
      // An actor who's in at least 2 movies you loved (not counting this one).
      const self = (c) => (lovedIds.has(movie.id) && (movie.cast || []).includes(c) ? 1 : 0);
      const actor = (movie.cast || []).find((c) => (byActor.get(c) || 0) - self(c) >= 2);
      if (actor) reasons.push({ type: "actor", actor });
    }
    if (fan) reasons.push({ type: "friend", who: fan.who, rating: fan.rating });
    if (!reasons.length) {
      const best = similarTo(movie.genres);
      if (best) reasons.push({ type: "similar", movieId: best.movieId });
    }
    if (!reasons.length) {
      const said = movie.genres.find((g) => starter?.love?.includes(g));
      if (said && loved.length < 3) reasons.push({ type: "starter", genre: said });
    }
    if (!reasons.length) {
      const top = [...movie.genres].sort((a, b) => (genreAff.get(b) || 0) - (genreAff.get(a) || 0))[0];
      if ((genreAff.get(top) || 0) > 0.1) reasons.push({ type: "genre", genre: top });
    }
    return reasons.slice(0, 2);
  };
}
