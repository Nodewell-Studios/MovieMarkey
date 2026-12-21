// Works out everything the screens need from saved data: your taste, your friends
// and their taste match, your inbox, For You picks and Markey's star guesses.
// Called on every draw. It only reads; it never changes anything.
import { CATALOG, firstPartMeasures } from "../data/movies.js";
import { catalogFame, isCatalogId } from "../data/catalog-index.js";
import { computeTaste, tasteMatch } from "../logic/taste.js";
import { recommend, diversify, warmFacts, factsReady, measureAsWhole } from "../logic/for-you/recommend.js";
import { warmPeople, peopleReady } from "../logic/person.js";
import { starText } from "./dom.js";
import { relationships } from "../logic/friends/friends.js";
import { isExcluded } from "../logic/for-you/exclude.js";
import { achievementStats, evaluateAchievements } from "../logic/achievements.js";
import { becauseRows, genreRows, directorRow, moreRows } from "../logic/for-you/rows.js";
import { BILLBOARD_PICKS } from "./billboard.js";
import { pickRows, watchedRows } from "../logic/for-you/home-extra.js";
import { noteThreads, recOwnId } from "../logic/friends/notes.js";
import { allSeries, finishRow } from "../logic/franchises.js";

// Working all this out takes a while with ~10,000 movies (the For You picks alone run
// twice over every movie). So it's done once per change of saved data, and reused while
// only the screen changes: typing in Search, opening Filters, switching tabs.
// How many posters two Home rows hold.
const FRIENDS_LOVED = 14;
const UP_NEXT = 20;
let cached = null;
// Saved data's version, and how many built-in movies are here (the rest arrive after Home, data/movies-file.js).
const revOf = (s) => `${s.rev}:${s.mode}:${s.meId}:${CATALOG.length}`;
const isCached = ({ store, ui, profiles }) => {
  const s = store.state;
  return Boolean(cached) && cached.key === revOf(s) && cached.me === s.me && cached.ui === ui && cached.profiles === profiles;
};
export function buildCtx({ store, ui, profiles }) {
  if (isCached({ store, ui, profiles })) return cached.ctx;
  const s = store.state;
  const ctx = work({ store, ui, profiles });
  cached = { key: revOf(s), me: s.me, ui, profiles, ctx };
  return ctx;
}

// ---- Think first, then draw (NOD-516) -----------------------------------------------------
// Working everything out for ~10,000 movies in one go froze an old iPhone for over a second
// when Home opened. So before a draw, the app (ui/app/app.js) runs these steps one at a time,
// letting the phone breathe (scroll, show a tap) between them. Each step only fills in
// something buildCtx() remembers; when the draw then asks buildCtx(), the answers are ready.
//
// The rule that keeps this safe: a step never decides what's drawn. Skip every step and
// buildCtx() still gives exactly the same answer, just all in one go. So the tests, and any
// code that needs the answer right now, simply call buildCtx().
//
// Is there anything for the steps to do? (When not, the app draws straight away.)
export function thinkNeeded({ store, ui, profiles }) {
  if (!isCached({ store, ui, profiles })) return true;
  return !peopleReady(cached.ctx.movies) || (ui.tab === "home" && !cached.ctx.homeRowsReady());
}

// Each step answers: 0 = nothing to do, 1 = did its work, 2 = did a slice, call me again.
export function thinkSteps({ store, ui, profiles }) {
  const args = { store, ui, profiles };
  const state = () => store.state;
  return [
    () => {
      // each movie's facts, for the For You maths
      const { allowed } = movieLists(state());
      return factsReady(allowed) ? 0 : warmFacts(allowed) ? 1 : 2;
    },
    () => (isCached(args) || isPrepared(state()) ? 0 : (prepare(state()), 1)),                                    // your taste, your friends, your inbox
    () => (isCached(args) || rankedReady(prepare(state()).base, "unwatched") ? 0 : (rankedPart(prepare(state()).base, "unwatched"), 1)), // For You: movies you haven't seen
    () => (isCached(args) || rankedReady(prepare(state()).base, "want") ? 0 : (rankedPart(prepare(state()).base, "want"), 1)),           // For You: your Marked list
    () => (isCached(args) ? 0 : (buildCtx(args), 1)),                                                             // everything else the screens read
    () => {
      // who has a page (name links)
      const { movies } = buildCtx(args);
      return peopleReady(movies) ? 0 : warmPeople(movies) ? 1 : 2;
    },
    () => {
      // Home's lower rows, first half
      const c = buildCtx(args);
      return ui.tab !== "home" || c.homeRowsReady() || c.homeRowsHalfReady() ? 0 : (c.homeRowsHalf(), 1);
    },
    () => (ui.tab !== "home" || buildCtx(args).homeRowsReady() ? 0 : (buildCtx(args).homeRows(), 1)),             // Home's lower rows, the rest
  ];
}

// The full movie list, the id lookup and the "allowed" list are kept between changes unless
// the movies people added or your exclude settings changed.
//
// If you do this: build a new movies list on every change (a mark, a rating)
// Then this happens: everything remembered per list (the people directory behind every name
// link, ~10,000 movies) is thrown away, and each mark takes a beat longer on a phone.
let lists = null;
function movieLists(state) {
  const added = [...state.added.values()].filter((m) => !isCatalogId(m.id));
  const settings = state.me.settings;
  if (lists && lists.n === CATALOG.length && lists.settings === settings && lists.added.length === added.length && lists.added.every((m, i) => m === added[i])) return lists;
  const movies = [...CATALOG, ...added];
  const byId = new Map(movies.map((m) => [m.id, m]));
  const allowed = movies.filter((m) => !isExcluded(m, settings));
  // Only the first part of the movies is here: For You measures it as the whole list (NOD-527).
  const part = firstPartMeasures();
  // (Home waits for every movie when your Settings exclude any, ui/app/app-start.js homeFromFirst.)
  if (part) for (const list of allowed.length === movies.length ? [movies, allowed] : [movies]) measureAsWhole(list, part.whole, part.first);
  lists = { n: CATALOG.length, added, settings, movies, byId, allowed };
  return lists;
}

// The For You maths (two passes over ~10,000 movies) is kept until something it reads changes:
// your movies, reviews or settings, a friend's movies, or a movie sent to you. A friend's
// reviews, names or a new notification arriving don't change it.
//
// If you do this: run recommend() on every change again
// Then this happens: on an iPhone 8 the page freezes ~0.3 s for each of the 4-5 bits of data
// that arrive while it opens, and after every friend's review loads.
const recMemo = { unwatched: null, want: null, guesses: null };
const sigOf = (base) => [base.myEntries, base.movies, base.starter, base.hidden, base.reviews, ...base.friends.flatMap((f) => [f.id, f.entries]), ...base.inbox];
const sameSig = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const rankedReady = (base, from) => Boolean(recMemo[from]) && sameSig(recMemo[from].sig, sigOf(base));
// One of the two passes: "unwatched" (movies you haven't seen) or "want" (your Marked list).
function rankedPart(base, from) {
  const sig = sigOf(base);
  if (recMemo[from] && sameSig(recMemo[from].sig, sig)) return recMemo[from].out;
  const out = recommend({ ...base, from, limit: 1e6 });
  recMemo[from] = { sig, out };
  return out;
}
// Both passes, plus Markey's star guess for every movie in them (id -> stars).
function ranked(base) {
  const unwatched = rankedPart(base, "unwatched");
  const upNext = rankedPart(base, "want");
  const g = recMemo.guesses;
  if (!g || g.unwatched !== unwatched || g.upNext !== upNext) {
    const guesses = new Map();
    for (const r of unwatched) guesses.set(r.movie.id, r.score);
    for (const r of upNext) guesses.set(r.movie.id, r.score);
    recMemo.guesses = { unwatched, upNext, guesses };
  }
  return { unwatched, upNext, guesses: recMemo.guesses.guesses };
}

// Home's extra rows are kept until something they're chosen from changes: the For You list,
// your movies, your Not interested list, your settings or your taste starter.
//
// If you do this: choose the rows again on every change
// Then this happens: a friend's name or review arriving (nothing to do with your picks)
// re-walks the ~10,000-long For You list about five times while Home opens.
let rowsMemo = null;
let halfMemo = null;

// The first half of work(): your taste, who your friends are and how well you match, your
// inbox. Kept per change of saved data, so the think-first steps and work() share one copy.
let prepared = null;
const isPrepared = (state) => Boolean(prepared) && prepared.rev === revOf(state) && prepared.me === state.me;
function prepare(state) {
  if (isPrepared(state)) return prepared;
  const { movies, byId, allowed } = movieLists(state);

  const taste = computeTaste(state.me.entries, byId);
  // Only people you've BOTH added count as friends: they see your taste, send you
  // recommendations, and count in your For You picks.
  const rel = relationships(state.meId, state.me, state.people);
  // People you blocked never show anywhere (the database hides them too; this covers the
  // moment between tapping Block and the next read).
  const blockedIds = new Set((state.blocked || []).map((b) => b.id));
  if (blockedIds.size) for (const k of Object.keys(rel)) rel[k] = rel[k].filter((id) => !blockedIds.has(id));
  const friends = rel.friends
    .map((id) => [id, state.people.get(id)])
    .map(([id, p]) => ({
      id,
      entries: p.doc.entries,
      match: tasteMatch(state.me.entries, p.doc.entries),
      taste: computeTaste(p.doc.entries, byId),
    }))
    .sort((a, b) => (b.match.score ?? -1) - (a.match.score ?? -1) || b.taste.watchedCount - a.taste.watchedCount);

  // Your exclude settings: these movies never appear in picks (and in Search if you chose).
  const settings = state.me.settings;

  const inbox = friends
    .flatMap((f) => state.people.get(f.id)?.sentToMe || [])
    .filter((r) => !state.me.seen[r.id] && byId.has(r.movieId) && state.me.entries[r.movieId]?.s !== "watched" && !isExcluded(byId.get(r.movieId), settings))
    .sort((a, b) => b.at - a.at);

  const starter = state.me.starter;
  const base = { myEntries: state.me.entries, friends, movies: allowed, inbox, starter, hidden: state.me.hidden, reviews: state.myReviews };
  prepared = { rev: revOf(state), me: state.me, movies, byId, allowed, taste, rel, friends, settings, inbox, starter, base };
  return prepared;
}

function work({ store, ui, profiles }) {
  const state = store.state;
  const { movies, byId, allowed, taste, rel, friends, settings, inbox, starter, base } = prepare(state);

  // People whose profile is open to everyone on the page can be viewed without being friends.
  const publicPeople = rel.others.concat(rel.incoming, rel.outgoing)
    .filter((id) => state.people.get(id)?.doc.settings?.profileVisibility === "everyone")
    .map((id) => {
      const entries = state.people.get(id).doc.entries;
      return { id, entries, match: tasteMatch(state.me.entries, entries), taste: computeTaste(entries, byId) };
    });

  // Movie notes: replies under sent movies. Inbox cards carry their own replies;
  // threads that left the inbox (marked, dismissed, or ones I sent) show under "Movie notes".
  const replies = state.replies || new Map();
  const repliesFor = (recKey) => replies.get(recOwnId(recKey)) || [];
  const notes = state.canReply ? noteThreads({
    recs: [...(state.mySent || []), ...friends.flatMap((f) => state.people.get(f.id)?.sentToMe || [])],
    replies, meId: state.meId, friendIds: new Set(rel.friends),
    skip: new Set(inbox.map((r) => r.id)), knows: (id) => byId.has(id),
  }) : [];

  const { unwatched, upNext, guesses } = ranked(base);

  // Your achievements, with progress on each (logic/achievements.js).
  const achievements = evaluateAchievements(achievementStats(state.me, byId, { reviews: Object.keys(state.myReviews || {}).length, friends, originalNo: state.originalNo }));

  // For you: 5 big picks at the top of Home (the billboard) + a row of 14 more.
  // A blank-canvas person with no ratings gets well-known movies until they rate some.
  const recs = taste.ratedCount || starter?.love?.length || state.me.blankCanvas ? diversify(unwatched, BILLBOARD_PICKS + 14) : [];

  // Home's extra rows, worked out only when Home asks (the other tabs don't need them).
  // Each row skips movies already shown above it, so nothing repeats down the page.
  const rowsSig = [unwatched, state.me.entries, state.me.hidden, settings, starter, Boolean(state.me.blankCanvas), byId];
  const homeRowsReady = () => Boolean(rowsMemo) && sameSig(rowsMemo.sig, rowsSig);
  const homeRows = () => {
    if (!homeRowsReady()) rowsMemo = { sig: rowsSig, rows: buildHomeRows() };
    return rowsMemo.rows;
  };
  // The rows are worked out in two halves, so the think-first steps (thinkSteps above) can
  // let the phone breathe in between. The first half is kept until the second has used it.
  const homeRowsHalfReady = () => Boolean(halfMemo) && sameSig(halfMemo.sig, rowsSig);
  const homeRowsHalf = () => {
    if (!homeRowsHalfReady()) halfMemo = { sig: rowsSig, half: firstRows() };
    return halfMemo.half;
  };
  const firstRows = () => {
    if (taste.ratedCount < 3) return null;
    const used = new Set(recs.map((r) => r.movie.id));
    // "Finish the series" (ui/series/series-pieces.js) gets first choice of the next movie in each series
    // you've started, so the rows below don't show those posters a second time.
    for (const x of finishRow({ going: allSeries({ entries: state.me.entries, byId, skip: (m) => isExcluded(m, settings) }).going, hidden: state.me.hidden })) used.add(x.movie.id);
    const loved = Object.entries(state.me.entries)
      .filter(([, e]) => e.s === "watched" && e.r)
      .map(([id, e]) => ({ movie: byId.get(id), rating: e.r, at: e.at }))
      .filter((x) => x.movie);
    // Worked out before "Because you loved" (which would take all its movies), shown after.
    const directors = directorRow({ directors: taste.directors, ranked: unwatched, used });
    const because = becauseRows({ loved, ranked: unwatched, used });
    const friendsLoved = unwatched.filter((r) => !used.has(r.movie.id) && r.reasons.some((x) => x.type === "friend")).slice(0, FRIENDS_LOVED);
    friendsLoved.forEach((r) => used.add(r.movie.id));
    const genres = genreRows({ genres: taste.genres, avg: taste.avg, ranked: unwatched, used });
    return { used, directors, because, friendsLoved, genres };
  };
  const buildHomeRows = () => {
    const half = homeRowsHalf();
    halfMemo = null; // used up: the second half adds to `used`
    if (!half) return { because: [], friendsLoved: [], genres: [], more: [], yours: [] };
    const { used, directors, because, friendsLoved, genres } = half;
    const more = [directors, ...moreRows({ ranked: unwatched, decades: taste.decades, fame: catalogFame(), used })].filter(Boolean);
    // Seven more rows (logic/for-you/home-extra.js): five of picks, worked out last so the older rows
    // keep first choice of movies, and two made from movies you've already watched.
    more.push(...pickRows({ ranked: unwatched, taste, fame: catalogFame(), skip: starter?.skip || [], used }));
    const yours = watchedRows({ entries: state.me.entries, byId });
    return { because, friendsLoved: friendsLoved.length >= 4 ? friendsLoved : [], genres, more, yours };
  };

  // A stand-in for a name that hasn't loaded (or was never set): "A friend" for your
  // friends, "Someone" for everybody else. Decided here only, so every screen agrees.
  //
  // If you do this: swap the stand-in inside one view (the invited card used to)
  // Then this happens: the same person is "Someone" in one spot and "A friend" in another.
  const friendIds = new Set(rel.friends);
  const nameOf = (id) => profiles.get(id)?.name || (friendIds.has(id) ? "A friend" : "Someone");
  return {
    store, state, ui, byId, taste, friends, inbox, notes, repliesFor, starter, rel, publicPeople, settings, achievements,
    movies: settings.excludeInSearch ? allowed : movies,
    allMovies: movies,
    isExcluded: (m) => isExcluded(m, settings),
    recs,
    // The first n picks, mixed: Home's Shuffle button asks for the batches after the first.
    pickAll: (n) => diversify(unwatched, n),
    homeRows,
    homeRowsReady,
    homeRowsHalf,
    homeRowsHalfReady,
    upNext: upNext.slice(0, UP_NEXT),
    // "Pick for tonight" (logic/for-you/tonight.js): your whole Marked list, best guess first, and
    // your picks to fall back on.
    tonight: { marked: upNext, picks: unwatched },
    // No guesses until Markey has something to go on.
    guessFor: (id) => (guesses.has(id) && (taste.ratedCount >= 3 || starter) ? Math.round(guesses.get(id) * 2) / 2 : null),
    nameOf,
    profileOf: (id) => ({ name: nameOf(id), avatarUrl: profiles.get(id)?.avatarUrl || "" }),
    badge: (id) => {
      const e = state.me.entries[id];
      if (e?.s === "watched") return e.r ? starText(e.r) : "✓";
      if (e?.s === "want") return "Marked";
      return "";
    },
  };
}
