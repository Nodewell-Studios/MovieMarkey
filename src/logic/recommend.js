// The "For you" recommendation algorithm.
//
// For every movie you haven't watched it guesses the stars you'd give it:
//
//   guess = your usual rating (your "baseline")
//         + how much more (or less) you like its genres, genre mix, director, actors,
//           decade and age rating                                                       ("content")
//         + a little for being well known, so a classic beats a forgotten movie         ("well known")
//         - a little for a low TMDB score, so famous-but-bad sinks                     ("quality")
//         + how much friends with similar taste liked it                                ("social")
//         + a bonus if a friend sent it to you
//
// Movies you marked "Not interested" count as mild dislikes, so similar ones sink.
// Then it sorts by the guess, explains each pick ("Because you like Keanu Reeves"),
// and diversify() keeps the top of the list from being one director, genre or film series.
//
// New people (NOD-412): someone with 3 ratings has only told Markey what they love. So their
// ratings are compared with a neutral 3 stars, not with their own (tiny) average, and one
// movie alone isn't enough to decide they like an actor or a decade.
import { decadeOf } from "./catalog.js";
import { rated, average } from "./taste.js";
import { quality, typicalFor } from "./quality.js";

// How much each signal counts. Change these to tune the recommendations, then check the
// change with the test lab (`npm run lab`, or the "For You lab" check on a pull request).
// Dec 2026 lab runs (NOD-469), with the real TMDB scores: genre 0.6->0.85, genreMix 0.25->0.13,
// director 0.8->0.6, actor 0.5->0.6, age 0.3->0.4, wellKnown 1->0.5, quality 0.3->1,
// proof.genreMix 1->1.5. Famous now counts half as much, and a badly rated movie sinks more.
export const WEIGHTS = {
  starterLove: 1.0,     // a genre you said you love counts like one movie rated 1 star above your average
  starterSkip: -1.5,    // a genre you said you skip counts like one movie rated 1.5 stars below
  starterEra: 0.8,      // same idea for "newer movies" or "classics"
  genre: 0.85,
  genreMix: 0.13,       // the exact mix counts too: "Animation + Family + Comedy" beats plain "Comedy" for a Pixar fan
  director: 0.6,
  actor: 0.6,
  decade: 0.3,
  ageRating: 0.4,       // G, PG, PG-13, R: love mostly PG movies and R-rated ones sink a little
  wellKnown: 0.5,       // up to this many stars for a famous movie (earlier in the catalog = better known)
  quality: 1.0,         // stars lost per TMDB point BELOW the usual score for its genres, at most 2 points (logic/quality.js)
  neutral: 3,           // a new person's ratings are compared with 3 stars...
  neutralFor: 6,        // ...which counts like 6 ratings, so it fades as your own average takes over
  // "Proof needed": how many average-rated movies each group is assumed to already have.
  // Higher = one lucky movie counts less.
  proof: { genre: 1, genreMix: 1.5, director: 2, actor: 3, decade: 4, ageRating: 3 },
  social: 1.6,
  sentByFriend: 0.5,
  notInterested: -1.0,  // a Not interested movie counts like a rating 1 star below your average...
  notInterestedWeight: 0.5, // ...but only half as much as a real rating
  notInterestedSink: 4, // and the movie itself loses this many stars of rank: it sinks far down, but stays in the list
  reviewedWeight: 1.5,  // a rated movie you also wrote a review for counts one and a half times (you cared enough to write)
  unknownFriend: 0.15,  // weight for a friend whose taste match we can't work out yet
  trustAfter: 5,        // shared ratings before a friend's match is half-trusted
};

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

// Your baseline: the rating everything is compared with. Your own average, pulled toward a
// neutral 3 stars while you've rated only a few movies.
//
// If you do this: compare a new person's ratings with their own average
// Then this happens: someone who rates 5, 5 and 4.5 has an average of 4.8, so the 4.5 counts
// as a DISLIKE and the 5s barely count. Three loved movies would teach Markey nothing.
export function baseline(ratings) {
  const sum = ratings.reduce((a, b) => a + b, 0);
  return (sum + WEIGHTS.neutral * WEIGHTS.neutralFor) / (ratings.length + WEIGHTS.neutralFor);
}

// 0 to 1: how well known a movie is, from its place in the list (the catalog runs from the
// hand-picked classics down to the least-voted movies on TMDB). Falls quickly at first.
export function wellKnown(place, total) {
  return total > 1 ? 1 - Math.sqrt(place / total) : 0;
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
  const rated = [...mixAff].map(([key, value]) => ({ genres: key.split("|"), value }));
  const memo = new Map();
  return (genres) => {
    const key = mixKey(genres);
    if (memo.has(key)) return memo.get(key);
    let best = 0;
    for (const r of rated) {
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

// Turns the optional taste starter ({ love: [genres], skip: [genres], era }) into seeds.
export function starterSeeds(starter) {
  const genres = {};
  for (const g of starter?.love || []) genres[g] = WEIGHTS.starterLove;
  for (const g of starter?.skip || []) genres[g] = WEIGHTS.starterSkip;
  const decades = {};
  const eras = { new: ["2010s", "2020s"], classic: ["1940s", "1950s", "1960s", "1970s", "1980s"] }[starter?.era] || [];
  for (const d of eras) decades[d] = WEIGHTS.starterEra;
  return { genres, decades };
}

// How much a friend's ratings count: closer taste AND more shared movies = more trust.
// 100% match from 20 shared movies -> 0.8. 100% from 3 -> 0.375. 60% from 3 -> 0.135.
export function friendWeight(match) {
  if (match?.score == null) return WEIGHTS.unknownFriend;
  const shared = match.shared ?? 0;
  return (match.score / 100) ** 2 * (shared / (shared + WEIGHTS.trustAfter));
}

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
// picker (logic/group-pick.js) uses it to guess every person's stars for the same movies.
export function recommend({ myEntries, friends = [], movies, inbox = [], limit = 12, from = "unwatched", starter = null, hidden = {}, pool = null, reviews = {} }) {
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
    const fame = WEIGHTS.wellKnown * wellKnown(place.get(movie.id), movies.length) + WEIGHTS.quality * quality(movie, typical(movie));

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
    const rank = myAvg + content + fame + WEIGHTS.social * social + (sender ? WEIGHTS.sentByFriend : 0)
      - (hidden?.[movie.id] ? WEIGHTS.notInterestedSink : 0);

    return { movie, score: shown(rank), rank, reasons: explain({ movie, sender, fan }), index };
  });

  // Ties keep catalog order, which starts with classics.
  results.sort((a, b) => b.rank - a.rank || a.index - b.index);
  return results.slice(0, limit).map(({ index, ...r }) => r);
}

// Picks `limit` from a ranked list, skipping ahead when the same director, lead actor or main
// genre would repeat too much. Each repeat costs a little, so a much better pick still wins.
// The lead actor is what stops a film series (four Harry Potters) from filling the row.
export function diversify(ranked, limit, { director = 0.35, genre = 0.12, lead = 0.35 } = {}) {
  const pool = ranked.slice();
  const picked = [];
  const dirCount = new Map();
  const genreCount = new Map();
  const leadCount = new Map();
  const leadOf = (m) => (m.cast || [])[0];
  while (picked.length < limit && pool.length) {
    let best = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < Math.min(pool.length, 40); i++) {
      const m = pool[i].movie;
      const s = (pool[i].rank ?? pool[i].score) - director * (dirCount.get(m.director) || 0)
        - genre * (genreCount.get(m.genres[0]) || 0) - lead * (leadCount.get(leadOf(m)) || 0);
      if (s > bestScore) { bestScore = s; best = i; }
    }
    const [r] = pool.splice(best, 1);
    picked.push(r);
    dirCount.set(r.movie.director, (dirCount.get(r.movie.director) || 0) + 1);
    genreCount.set(r.movie.genres[0], (genreCount.get(r.movie.genres[0]) || 0) + 1);
    if (leadOf(r.movie)) leadCount.set(leadOf(r.movie), (leadCount.get(leadOf(r.movie)) || 0) + 1);
  }
  return picked;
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
