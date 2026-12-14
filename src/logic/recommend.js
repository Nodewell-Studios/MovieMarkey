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
import { factsFor, mixKey } from "./recommend-facts.js";

export { wellKnown, factsReady, warmFacts } from "./recommend-facts.js";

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


// Voice actors in an animated movie don't count as "actors you like": loving Toy Story
// doesn't mean you want every Tom Hanks drama.
const actorsOf = (m) => (m.genres.includes("Animation") ? [] : m.cast || []);
const ageOf = (m) => (m.rating && m.rating !== "NR" ? [m.rating] : []);

// How fully a movie's genre mix matches the mixes you've rated. The closest match (in either
// direction) wins, scaled by the overlap: the same three genres = all of it, one shared
// genre out of three = one ninth. recommend() asks once per mix, since thousands of movies share one.
function mixScorer(mixAff) {
  const mixes = [...mixAff].map(([key, value]) => ({ genres: key.split("|"), value }));
  return (genres) => {
    let best = 0;
    for (const r of mixes) {
      const shared = r.genres.filter((g) => genres.includes(g)).length;
      if (!shared) continue;
      const v = (shared / (r.genres.length + genres.length - shared)) ** 2 * r.value;
      if (Math.abs(v) > Math.abs(best)) best = v;
    }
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

// Your likes (a Map of name -> amount) laid out by number. A name no movie has is skipped.
function byNumber(likes, ids) {
  const out = new Float64Array(ids.size);
  for (const [name, amount] of likes) {
    const id = ids.get(name);
    if (id !== undefined) out[id] = amount || 0;
  }
  return out;
}

// What recommend() notes about each movie before the loop: one small number per movie.
const WATCHED = 1, WANT = 2, STATUS = 3, HIDDEN = 4, SENT = 8, FRIEND = 16, LOVED = 32;

// pool (optional): a Set of movie ids to guess for, whatever you've done with them. The group
// picker used it to guess every person's stars for the same movies.
export function recommend({ myEntries, friends = [], movies, inbox = [], limit = 12, from = "unwatched", starter = null, hidden = {}, pool = null, reviews = {} }) {
  const facts = factsFor(movies);
  const { byId } = facts;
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
  const actorAff = affinity(signals, actorsOf, myAvg, {}, P.actor);
  const loved = mine.filter((x) => x.rating >= 4).sort((a, b) => b.rating - a.rating);

  // Your likes, by number.
  const genreLike = byNumber(genreAff, facts.numbers.genre.ids);
  const directorLike = byNumber(affinity(signals, (m) => [m.director], myAvg, {}, P.director), facts.numbers.director.ids);
  const decadeLike = byNumber(affinity(mine, (m) => [decadeOf(m.year)], myAvg, seeds.decades, P.decade), facts.numbers.decade.ids);
  const ageLike = byNumber(affinity(signals, ageOf, myAvg, {}, P.ageRating), facts.numbers.age.ids);
  // Actors: "never rated one of theirs" (left out of the average) is not the same as "rated, came out at 0".
  const actors = facts.numbers.actor.ids;
  const actorLike = new Float64Array(actors.size);
  const actorKnown = new Uint8Array(actors.size);
  for (const [name, amount] of actorAff) {
    const id = actors.get(name);
    if (id !== undefined) { actorLike[id] = amount; actorKnown[id] = 1; }
  }
  const mixLike = new Float64Array(facts.numbers.mix.ids.size).fill(NaN); // NaN = not worked out yet

  // One note per movie: your status, Not interested, sent by a friend, rated by a friend, loved.
  const total = movies.length;
  const notes = new Uint8Array(total);
  const note = (id, bit) => {
    const i = facts.place.get(id);
    if (i === undefined) return;
    notes[i] |= bit;
    if (facts.twins?.has(id)) for (const j of facts.twins.get(id)) notes[j] |= bit;
  };
  for (const [id, e] of Object.entries(myEntries || {})) {
    if (e?.s === "watched") note(id, WATCHED); else if (e?.s === "want") note(id, WANT);
  }
  for (const [id, yes] of Object.entries(hidden || {})) if (yes) note(id, HIDDEN);
  for (const x of loved) note(x.movie.id, LOVED);
  const sentBy = new Map();
  for (const r of inbox) if (!sentBy.has(r.movieId)) sentBy.set(r.movieId, r.from);
  for (const [id, who] of sentBy) if (who) note(id, SENT);
  // Friends' ratings, sorted by movie (friend, rating, friend, rating, ...): a movie looks up
  // its own short list instead of asking every friend about every movie. Friends keep their order.
  const friendRatings = new Map();
  for (const f of friends) {
    const fr = rated(f.entries);
    const who = { id: f.id, weight: friendWeight(f.match), avg: average(fr.map((x) => x.rating)) ?? 3 };
    for (const x of fr) {
      const list = friendRatings.get(x.movieId);
      if (list) list.push(who, x.rating); else { friendRatings.set(x.movieId, [who, x.rating]); note(x.movieId, FRIEND); }
    }
  }

  const W = WEIGHTS;
  const { genreAt, genres, castAt, cast } = facts;
  const at = new Int32Array(total);       // each candidate's place in `movies`
  const ranks = new Float64Array(total);  // its real guess, used for the order
  const fans = new Map();                 // candidate -> the friend who liked it most, weighted by trust
  let count = 0;
  for (let i = 0; i < total; i++) {
    const noted = notes[i];
    if (pool) { if (!pool.has(movies[i].id)) continue; } else if (from === "want" ? (noted & STATUS) !== WANT : (noted & STATUS) !== 0) continue; // Not interested movies stay in, ranked far down (see notInterestedSink)

    let sum = 0;
    for (let k = genreAt[i]; k < genreAt[i + 1]; k++) sum += genreLike[genres[k]];
    const g = (genreAt[i + 1] > genreAt[i] ? sum / (genreAt[i + 1] - genreAt[i]) : 0) || 0;
    const d = directorLike[facts.director[i]];
    let a = 0;
    if (!facts.voiced[i]) {
      let known = 0;
      sum = 0;
      for (let k = castAt[i]; k < castAt[i + 1]; k++) if (actorKnown[cast[k]]) { sum += actorLike[cast[k]]; known += 1; }
      a = (known ? sum / known : 0) || 0;
    }
    const dec = decadeLike[facts.decade[i]];
    const age = ageLike[facts.age[i]];
    let mixed = mixLike[facts.mix[i]];
    if (mixed !== mixed) mixed = mixLike[facts.mix[i]] = mixOf(movies[i].genres); // every movie with this mix gets the same answer
    const content = W.genre * g + W.genreMix * mixed + W.director * d
      + W.actor * a + W.decade * dec + W.ageRating * age;
    const fame = W.wellKnown * facts.known[i] + W.quality * facts.drop[i];

    let num = 0;
    let den = 0;
    if (noted & FRIEND) {
      const theirs = friendRatings.get(movies[i].id);
      let fan = null;
      for (let k = 0; k < theirs.length; k += 2) {
        const f = theirs[k];
        const r = theirs[k + 1];
        num += f.weight * (r - f.avg);
        den += f.weight;
        if (r >= 4 && (!fan || f.weight * r > fan.weight * fan.rating)) fan = { who: f.id, rating: r, weight: f.weight };
      }
      if (fan) fans.set(count, fan);
    }
    const social = den ? num / (den + 0.25) : 0;
    // rank: the real guess, used for the order. score: the guess that's shown, never above 5.
    at[count] = i;
    ranks[count] = myAvg + content + fame + W.social * social + (noted & SENT ? W.sentByFriend : 0)
      - (noted & HIDDEN ? W.notInterestedSink : 0);
    count += 1;
  }

  // Best guess first. Ties keep catalog order, which starts with classics.
  const order = new Array(count);
  for (let k = 0; k < count; k++) order[k] = k;
  order.sort((x, y) => ranks[y] - ranks[x] || x - y);
  const explain = explainer({ loved, genreAff, starter, facts, notes, sentBy });
  return (limit >= count ? order : order.slice(0, limit)).map((k) => {
    const movie = movies[at[k]];
    return { movie, score: shown(ranks[k]), rank: ranks[k], reasons: explain(at[k], movie, fans.get(k)) };
  });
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
// list) once, and each candidate just looks itself up. Same reasons as before, much faster.
//
// Most picks have no personal reason (no friend, no loved director or actor), and then the
// reason depends only on the movie's genre list. So it's worked out once per genre list and
// that one answer is handed to every movie with the same list. It's frozen (can't be
// changed), so a screen that tried to edit one pick's reasons would fail loudly instead of
// quietly editing thousands of picks.
const NO_REASON = Object.freeze([]);
const one = (reason) => Object.freeze([Object.freeze(reason)]);
function explainer({ loved, genreAff, starter, facts, notes, sentBy }) {
  const byDirector = new Map(); // director -> the first two loved movies of theirs (best first)
  const directors = facts.numbers.director.ids;
  const actors = facts.numbers.actor.ids;
  const lovesDirector = new Uint8Array(directors.size);
  const lovedIn = new Int32Array(actors.size); // actor -> how many loved movies they're in
  let twice = false; // is any actor in 2+ loved movies?
  for (const x of loved) {
    const list = byDirector.get(x.movie.director) || [];
    if (list.length < 2) byDirector.set(x.movie.director, [...list, x]);
    lovesDirector[directors.get(x.movie.director)] = 1;
    for (const c of new Set(x.movie.cast || [])) if ((lovedIn[actors.get(c)] += 1) >= 2) twice = true;
  }
  const love = starter?.love;
  const liking = (g) => genreAff.get(g) || 0;
  // The reason from the genre list alone: like a movie you loved, then a genre you said you
  // love (while you've loved fewer than 3 movies), then the genre you like most.
  const fromGenres = (genres) => {
    let best = null;
    for (const x of loved) {
      const overlap = x.movie.genres.filter((g) => genres.includes(g)).length;
      if (overlap >= 2 && (!best || overlap > best.overlap)) best = { movieId: x.movieId, overlap };
    }
    if (best) return one({ type: "similar", movieId: best.movieId });
    const said = love && loved.length < 3 && genres.find((g) => love.includes(g));
    if (said) return one({ type: "starter", genre: said });
    // The genre you like most; of two you like the same, the one the movie lists first.
    let top = genres[0];
    for (const g of genres) if (liking(g) > liking(top)) top = g;
    return liking(top) > 0.1 ? one({ type: "genre", genre: top }) : NO_REASON;
  };
  const byOrder = new Array(facts.numbers.order.ids.size);

  // i: the movie's place in the list. fan: the friend who liked it most, if any.
  return (i, movie, fan) => {
    let reasons = null;
    const sender = notes[i] & SENT ? sentBy.get(movie.id) : null;
    if (sender) reasons = [{ type: "sent", who: sender }];
    let sameDirector = null;
    if (lovesDirector[facts.director[i]]) sameDirector = byDirector.get(movie.director).find((x) => x.movie.id !== movie.id);
    if (sameDirector) (reasons ??= []).push({ type: "director", movieId: sameDirector.movieId, director: movie.director });
    else if (twice) {
      // An actor who's in at least 2 movies you loved (not counting this one).
      const self = notes[i] & LOVED ? 1 : 0;
      for (let k = facts.castAt[i]; k < facts.castAt[i + 1]; k++) {
        if (lovedIn[facts.cast[k]] - self < 2) continue;
        const actor = movie.cast[k - facts.castAt[i]];
        if (actor) (reasons ??= []).push({ type: "actor", actor });
        break;
      }
    }
    if (fan) (reasons ??= []).push({ type: "friend", who: fan.who, rating: fan.rating });
    if (reasons) return reasons.length > 2 ? reasons.slice(0, 2) : reasons;
    return (byOrder[facts.order[i]] ??= fromGenres(movie.genres));
  };
}
