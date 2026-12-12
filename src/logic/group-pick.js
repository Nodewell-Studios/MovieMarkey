// The group picker: you plus one or more friends, and the movies NONE of you have watched
// that fit EVERYONE's taste. Math only, no AI, and nothing is saved.
//
// How a movie gets its place:
//   1. Each person gets the same guess For You makes ("how many stars would they give it?"),
//      from their own ratings (logic/recommend.js).
//   2. That guess is compared with the person's own usual rating. This is their "lift":
//      +1 means "a full star better than their usual movie".
//   3. The group's number mixes the AVERAGE lift with the LOWEST lift, so one person hating
//      it drags a movie down even when the others would love it.
//   4. A movie somebody already Marked gets a push, and a bigger one when everybody did.
//
// If you do this: compare the raw star guesses instead of the lifts
// Then this happens: a friend who rates everything 3 stars always has the lowest guess, so
// the whole list bends to that one person's taste and the generous raters stop counting.
//
// Only what friends already share is used: what they watched, their stars and their Marked
// list. No reviews are read here at all, so the "watch it first" rule can't be broken.
import { recommend, baseline, wellKnown, diversify } from "./recommend.js";
import { rated } from "./taste.js";
import { fitsTime } from "./tonight.js";

export const MAX_FRIENDS = 8;  // friends in one group, besides you
export const MIN_RATED = 3;    // ratings before Markey will guess for someone
export const PLEASER = 1;      // every person's lift is at least this = "Crowd-pleaser"
export const STRETCH = 1.25;   // this many stars between the keenest and the least keen = "a stretch" for the least keen
export const GROUP = {
  mean: 0.55,       // how much the average lift counts
  lowest: 0.45,     // how much the least keen person counts
  marked: 0.7,      // shared out by how many of the group Marked it (half the group = half of this)
  allMarked: 0.25,  // extra when every single person Marked it
};

// Everything the picker needs to know about one person.
//   entries  their saved movies { id: { s: "watched" | "want", r } }
//   movies   the movies allowed in picks
//   ranked   (optional) guesses that are already worked out: [{ movie, rank, score, reasons }].
//            The page hands in YOUR For You guesses, so the picker shows the same stars for
//            you as the rest of the site does.
//   starter  (optional) taste starter answers; with them Markey can guess before 3 ratings
export function memberOf({ id, entries = {}, movies, ranked = null, starter = null }) {
  const ratings = rated(entries).map((x) => x.rating);
  const list = ranked || [
    ...recommend({ myEntries: entries, movies, limit: Infinity }),
    ...recommend({ myEntries: entries, movies, from: "want", limit: Infinity }),
  ];
  return {
    id,
    entries,
    usual: baseline(ratings),
    // Fewer than 3 ratings: Markey can't guess for them. What they watched and Marked still counts.
    ready: ratings.length >= MIN_RATED || Boolean(starter?.love?.length),
    guesses: new Map(list.map((r) => [r.movie.id, r])),
  };
}

// Genres a person clearly likes: the top of their taste list, positives only.
export function likedGenres(taste, limit = 6) {
  return (taste?.genres || []).filter((g) => g.score > 0 && g.count >= 2).slice(0, limit).map((g) => g.name);
}

// Genres every one of these lists has, in the first list's order.
export function commonGenres(lists) {
  if (!lists.length) return [];
  return lists[0].filter((g) => lists.every((l) => l.includes(g)));
}

// 0 to 99: the group's number as a "fit" to show. It only ever goes up with the number,
// so a higher pick never shows a lower fit.
export function fitPercent(score) {
  return Math.min(99, Math.round(100 * (1 - Math.exp(-Math.max(0, score) / 0.6))));
}

// members  [memberOf(...)], you first
// movies   the same list the members were made from
// time     "short" | "two" | "any" (logic/tonight.js)
// genre    "" for any, or one genre every pick must have
// source   "all" | "marked" (somebody Marked it) | "shared" (two or more Marked it)
// likes    Map of person id -> the genres they like (likedGenres), for the "You all like" reason
// Returns { picks, unseen, voters, common }:
//   picks   best first: [{ movie, rank, fit, people: [{ id, guess, lift, marked }], marked: [ids],
//           pleaser, stretch (id or null), reasons }]
//   unseen  how many movies passed the "nobody has watched it" check (before limit)
//   voters  how many of the group Markey can guess for
//   common  the genres every one of those people likes
export function groupPicks({ members, movies, time = "any", genre = "", source = "all", likes = new Map(), limit = 40 }) {
  const n = members.length;
  if (!n) return { picks: [], unseen: 0, voters: 0, common: [] };
  const voters = members.filter((m) => m.ready);
  const common = commonGenres(voters.map((m) => likes.get(m.id) || []));
  const out = [];
  let unseen = 0;
  movies.forEach((movie, index) => {
    // Nobody has watched it, and nobody ruled it out ("Not interested" movies have no guess).
    for (const m of members) if (m.entries?.[movie.id]?.s === "watched" || !m.guesses.has(movie.id)) return;
    unseen += 1;
    if (genre && !movie.genres.includes(genre)) return;
    if (!fitsTime(movie, time)) return;
    const marked = members.filter((m) => m.entries?.[movie.id]?.s === "want").map((m) => m.id);
    if (source === "marked" && !marked.length) return;
    if (source === "shared" && marked.length < 2) return;

    const people = members.map((m) => {
      const g = m.guesses.get(movie.id);
      return { id: m.id, guess: m.ready ? g.score : null, lift: m.ready ? g.rank - m.usual : null, marked: marked.includes(m.id) };
    });
    const lifts = people.filter((p) => p.lift != null).map((p) => p.lift);
    // Nobody to guess for yet: well-known movies first, so the list still makes sense.
    const taste = lifts.length
      ? GROUP.mean * (lifts.reduce((a, b) => a + b, 0) / lifts.length) + GROUP.lowest * Math.min(...lifts)
      : wellKnown(index, movies.length);
    const rank = taste + GROUP.marked * (marked.length / n) + (n > 1 && marked.length === n ? GROUP.allMarked : 0);
    out.push({ movie, rank, index, people, marked });
  });
  out.sort((a, b) => b.rank - a.rank || a.index - b.index);

  // Only the top of the list gets its reasons worked out and its series spread apart.
  // diversify() chooses WHICH movies make the list (not four from one series); they are then
  // shown best first, so the fit never goes up as you read down.
  const chosen = diversify(out.slice(0, Math.max(limit * 3, 60)), limit).sort((a, b) => b.rank - a.rank || a.index - b.index);
  const picks = chosen.map(({ index, ...p }) => {
    const sure = p.people.filter((x) => x.guess != null);
    const byLift = [...sure].sort((a, b) => b.lift - a.lift);
    const gap = byLift.length > 1 ? byLift[0].lift - byLift[byLift.length - 1].lift : 0;
    return {
      ...p,
      fit: sure.length ? fitPercent(p.rank) : null,
      // Everybody a full star above their own usual movie: nobody is just going along with it.
      pleaser: sure.length > 1 && sure.every((x) => x.lift >= PLEASER),
      stretch: gap >= STRETCH ? byLift[byLift.length - 1].id : null,
      reasons: explain(p, { members, common, byLift }),
    };
  });
  return { picks, unseen, voters: voters.length, common };
}

// Up to three short reasons, strongest first. The page turns them into words.
//   { type: "marked", who: [ids], all }             who has it on their Marked list
//   { type: "genre", genre }                        a genre everyone likes
//   { type: "director" | "similar", who: [ids], movieId }  a movie those people loved
//   { type: "actor", who: [ids], actor }                   an actor those people like
function explain(pick, { members, common, byLift }) {
  const reasons = [];
  if (pick.marked.length) reasons.push({ type: "marked", who: pick.marked, all: pick.marked.length === members.length });
  const genre = common.find((g) => pick.movie.genres.includes(g));
  if (genre && members.length > 1) reasons.push({ type: "genre", genre });
  // The keenest people first: why would THEY like it?
  // Two people with the same reason share one line ("You and Maya loved Heat").
  const personal = new Map();
  for (const p of byLift) {
    const own = members.find((m) => m.id === p.id).guesses.get(pick.movie.id).reasons || [];
    const r = own.find((x) => x.type === "director" || x.type === "similar" || x.type === "actor");
    if (!r) continue;
    const key = `${r.type}:${r.movieId || r.actor}`;
    if (personal.has(key)) personal.get(key).who.push(p.id);
    else personal.set(key, { ...r, who: [p.id] });
  }
  return [...reasons, ...personal.values()].slice(0, 3);
}
