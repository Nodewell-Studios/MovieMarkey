// Works out everything the screens need from saved data: your taste, your friends
// and their taste match, your inbox, For You picks and Markey's star guesses.
// Called on every draw. It only reads; it never changes anything.
import { CATALOG } from "../data/movies.js";
import { catalogFame, isCatalogId } from "../data/catalog-index.js";
import { computeTaste, tasteMatch } from "../logic/taste.js";
import { recommend, diversify } from "../logic/recommend.js";
import { starText } from "./dom.js";
import { relationships } from "../logic/friends.js";
import { isExcluded } from "../logic/exclude.js";
import { achievementStats, evaluateAchievements } from "../logic/achievements.js";
import { becauseRows, genreRows, directorRow, moreRows } from "../logic/rows.js";
import { BILLBOARD_PICKS } from "./billboard.js";
import { pickRows, watchedRows } from "../logic/home-extra.js";
import { noteThreads, recOwnId } from "../logic/notes.js";
import { allSeries, finishRow } from "../logic/franchises.js";

// A movie's place in the catalog, 0 = best known. The Hidden gems row uses it (logic/rows.js).
export const isCatalogMovie = (id) => isCatalogId(id);

// Working all this out takes a while with ~10,000 movies (the For You picks alone run
// twice over every movie). So it's done once per change of saved data, and reused while
// only the screen changes: typing in Search, opening Filters, switching tabs.
let cached = null;
export function buildCtx({ store, ui, profiles }) {
  const s = store.state;
  const key = `${s.rev}:${s.mode}:${s.meId}`;
  if (cached && cached.key === key && cached.me === s.me && cached.ui === ui && cached.profiles === profiles) return cached.ctx;
  const ctx = work({ store, ui, profiles });
  cached = { key, me: s.me, ui, profiles, ctx };
  return ctx;
}

// The full movie list, the id lookup and the "allowed" list are kept between changes unless
// the movies people added, your Ask Markey picks or your exclude settings changed.
//
// If you do this: build a new movies list on every change (a mark, a rating)
// Then this happens: everything remembered per list (the people directory behind every name
// link, ~10,000 movies) is thrown away, and each mark takes a beat longer on a phone.
let lists = null;
const NO_PICKS = [];
function movieLists(state) {
  const added = [...state.added.values()].filter((m) => !isCatalogId(m.id));
  const picks = state.me.picks?.items || NO_PICKS;
  const settings = state.me.settings;
  if (lists && lists.n === CATALOG.length && lists.picks === picks && lists.settings === settings && lists.added.length === added.length && lists.added.every((m, i) => m === added[i])) return lists;
  const movies = [...CATALOG, ...added];
  const byId = new Map(movies.map((m) => [m.id, m]));
  // Ask Markey picks can be movies nobody has added yet: findable by id, not in search.
  for (const p of picks) if (!byId.has(p.movie.id)) byId.set(p.movie.id, p.movie);
  const allowed = movies.filter((m) => !isExcluded(m, settings));
  lists = { n: CATALOG.length, added, picks, settings, movies, byId, allowed };
  return lists;
}

// The For You maths (two passes over ~10,000 movies) is kept until something it reads changes:
// your movies, reviews or settings, a friend's movies, or a movie sent to you. A friend's
// reviews, names or a new notification arriving don't change it.
//
// If you do this: run recommend() on every change again
// Then this happens: on an iPhone 8 the page freezes ~0.3 s for each of the 4-5 bits of data
// that arrive while it opens, and after every friend's review loads.
let recMemo = null;
function ranked(base) {
  const sig = [base.myEntries, base.movies, base.starter, base.hidden, base.reviews, ...base.friends.flatMap((f) => [f.id, f.entries]), ...base.inbox];
  if (recMemo && recMemo.sig.length === sig.length && recMemo.sig.every((x, i) => x === sig[i])) return recMemo.out;
  const out = { unwatched: recommend({ ...base, limit: 1e6 }), upNext: recommend({ ...base, from: "want", limit: 1e6 }) };
  recMemo = { sig, out };
  return out;
}

function work({ store, ui, profiles }) {
  const state = store.state;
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

  // People whose profile is open to everyone on the page can be viewed without being friends.
  const publicPeople = rel.others.concat(rel.incoming, rel.outgoing)
    .filter((id) => state.people.get(id)?.doc.settings?.profileVisibility === "everyone")
    .map((id) => {
      const entries = state.people.get(id).doc.entries;
      return { id, entries, match: tasteMatch(state.me.entries, entries), taste: computeTaste(entries, byId) };
    });

  // Your exclude settings: these movies never appear in picks (and in Search if you chose).
  const settings = state.me.settings;

  const inbox = friends
    .flatMap((f) => state.people.get(f.id)?.sentToMe || [])
    .filter((r) => !state.me.seen[r.id] && byId.has(r.movieId) && state.me.entries[r.movieId]?.s !== "watched" && !isExcluded(byId.get(r.movieId), settings))
    .sort((a, b) => b.at - a.at);

  // Movie notes: replies under sent movies (v2 only). Inbox cards carry their own replies;
  // threads that left the inbox (marked, dismissed, or ones I sent) show under "Movie notes".
  const replies = state.replies || new Map();
  const repliesFor = (recKey) => replies.get(recOwnId(recKey)) || [];
  const notes = state.canReply ? noteThreads({
    recs: [...(state.mySent || []), ...friends.flatMap((f) => state.people.get(f.id)?.sentToMe || [])],
    replies, meId: state.meId, friendIds: new Set(rel.friends),
    skip: new Set(inbox.map((r) => r.id)), knows: (id) => byId.has(id),
  }) : [];

  const starter = state.me.starter;
  const base = { myEntries: state.me.entries, friends, movies: allowed, inbox, starter, hidden: state.me.hidden, reviews: state.myReviews };
  const { unwatched, upNext } = ranked(base);
  const guesses = new Map([...unwatched, ...upNext].map((r) => [r.movie.id, r.score]));

  // Your achievements, with progress on each (logic/achievements.js).
  const achievements = evaluateAchievements(achievementStats(state.me, byId, { reviews: Object.keys(state.myReviews || {}).length, friends, originalNo: state.originalNo }));

  // For you: 5 big picks at the top of Home (the billboard) + a row of 14 more.
  // A blank-canvas person with no ratings gets well-known movies until they rate some.
  const recs = taste.ratedCount || starter?.love?.length || state.me.blankCanvas ? diversify(unwatched, BILLBOARD_PICKS + 14) : [];

  // Home's extra rows, worked out only when Home asks (the other tabs don't need them).
  // Each row skips movies already shown above it, so nothing repeats down the page.
  let rowsMemo = null;
  const homeRows = () => (rowsMemo ??= buildHomeRows());
  const buildHomeRows = () => {
    if (taste.ratedCount < 3) return { because: [], friendsLoved: [], genres: [], more: [], yours: [] };
    const used = new Set(recs.map((r) => r.movie.id));
    // "Finish the series" (ui/series.js) gets first choice of the next movie in each series
    // you've started, so the rows below don't show those posters a second time.
    for (const x of finishRow({ going: allSeries({ entries: state.me.entries, byId, skip: (m) => isExcluded(m, settings) }).going, hidden: state.me.hidden })) used.add(x.movie.id);
    const loved = Object.entries(state.me.entries)
      .filter(([, e]) => e.s === "watched" && e.r)
      .map(([id, e]) => ({ movie: byId.get(id), rating: e.r, at: e.at }))
      .filter((x) => x.movie);
    // Worked out before "Because you loved" (which would take all its movies), shown after.
    const directors = directorRow({ directors: taste.directors, ranked: unwatched, used });
    const because = becauseRows({ loved, ranked: unwatched, used });
    const friendsLoved = unwatched.filter((r) => !used.has(r.movie.id) && r.reasons.some((x) => x.type === "friend")).slice(0, 14);
    friendsLoved.forEach((r) => used.add(r.movie.id));
    const genres = genreRows({ genres: taste.genres, avg: taste.avg, ranked: unwatched, used });
    const more = [directors, ...moreRows({ ranked: unwatched, decades: taste.decades, fame: catalogFame(), used })].filter(Boolean);
    // Seven more rows (logic/home-extra.js): five of picks, worked out last so the older rows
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
    upNext: upNext.slice(0, 20),
    // "Pick for tonight" (logic/tonight.js): your whole Marked list, best guess first, and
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
