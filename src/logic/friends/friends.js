// Friend requests, Watch together, You vs them, and the activity feed. Pure functions,
// tested in tests/logic/friends.test.js.
//
// How friend requests work in v1: each person's record lists the people THEY added
// (`friends`). You're friends when you've both added each other. If someone added you
// and you haven't added them, that's a request. the website uses a friendships table instead
// (supabase/migrations), with the same meaning.
import { friendView } from "./privacy.js";
import { LIMITS } from "../limits.js";

// The most people (you included) whose records and reviews one page reads: each costs two live
// subscriptions, and a page may hold 64. The Friends tab says so when you pass it.
//
// If you do this: raise it past 30
// Then this happens: Supabase refuses the extra subscriptions and live updates stop for everyone.
export const MAX_PEOPLE = LIMITS.friendsRead.max;

export function relationships(meId, me, people) {
  const mine = new Set(me.friends || []);
  const ignored = new Set(me.ignored || []);
  const out = { friends: [], incoming: [], outgoing: [], others: [] };
  for (const [id, p] of people) {
    if (id === meId || !p.doc?.joinedAt) continue;
    const theyAdded = (p.doc.friends || []).includes(meId);
    if (mine.has(id) && theyAdded) out.friends.push(id);
    else if (mine.has(id)) out.outgoing.push(id);
    else if (theyAdded && !ignored.has(id)) out.incoming.push(id);
    else out.others.push(id);
  }
  return out;
}

// Adding people (a request, or saying yes to theirs): the patch for your record, or the words
// for why not. Your friends list counts requests you've sent too, up to LIMITS.friends.
//
// If you do this: add to me.friends past the cap
// Then this happens: logic/validate.js reads back only the cap, and the next save ends the
// friendship that didn't fit.
export function addFriends(me, ids) {
  const friends = [...new Set([...(me.friends || []), ...ids])];
  if (friends.length > LIMITS.friends.max) return { error: LIMITS.friends.says };
  return { patch: { friends, ignored: (me.ignored || []).filter((x) => !ids.includes(x)) } };
}

// Movies you've both Marked.
export function watchTogether(myEntries, theirEntries) {
  return Object.keys(myEntries || {})
    .filter((id) => myEntries[id]?.s === "want" && theirEntries?.[id]?.s === "want");
}

// What you agree on, what you don't, and what they loved that you haven't seen.
export function youVsThem(myEntries, theirEntries, { hidden = {} } = {}) {
  const bothLoved = [];
  const disagreements = [];
  const theirFaves = [];
  for (const [id, t] of Object.entries(theirEntries || {})) {
    if (t?.s !== "watched" || typeof t.r !== "number") continue;
    const m = myEntries?.[id];
    if (m?.s === "watched" && typeof m.r === "number") {
      if (m.r >= 4 && t.r >= 4) bothLoved.push({ id, mine: m.r, theirs: t.r });
      if (Math.abs(m.r - t.r) >= 1.5) disagreements.push({ id, mine: m.r, theirs: t.r, gap: Math.abs(m.r - t.r) });
    } else if (t.r >= 4 && m?.s !== "watched" && !hidden[id]) {
      theirFaves.push({ id, theirs: t.r });
    }
  }
  bothLoved.sort((a, b) => b.mine + b.theirs - (a.mine + a.theirs));
  disagreements.sort((a, b) => b.gap - a.gap);
  theirFaves.sort((a, b) => b.theirs - a.theirs);
  return { bothLoved, disagreements, theirFaves };
}

// Friends' recent activity, newest first. Review TEXT is not included here: the Friends
// tab reads it through friendView when it draws the line.
export function activityFeed(friends, myEntries, { now = Date.now(), days = 30, limit = 20 } = {}) {
  const since = now - days * 86400000;
  const events = [];
  for (const f of friends) {
    for (const [movieId, e] of Object.entries(f.entries || {})) {
      if (!e?.at || e.at < since) continue;
      if (e.s === "watched") events.push({ who: f.id, movieId, kind: e.r ? "rated" : "watched", rating: e.r ?? null, at: e.at });
      else if (e.s === "want") events.push({ who: f.id, movieId, kind: "marked", at: e.at });
    }
    const gated = friendView(f.entries, f.reviews);
    for (const row of gated.rows) {
      const at = f.reviews?.[row.movieId]?.at || 0;
      if (row.hasReview && at >= since) events.push({ who: f.id, movieId: row.movieId, kind: "reviewed", at });
    }
  }
  return events.sort((a, b) => b.at - a.at).slice(0, limit);
}

// A taste match % in words, so the number means something at a glance.
//
// If you do this: change a cut-off here (say 90 to 80)
// Then this happens: more friends get called "Movie soulmates". The popcorn for a 90%+
// match (ui/events.js) does NOT move with it, so keep the top one at 90.
export function matchWord(score) {
  if (typeof score !== "number") return "";
  if (score >= 90) return "Movie soulmates";
  if (score >= 75) return "Close taste";
  if (score >= 55) return "Plenty in common";
  if (score >= 35) return "Some overlap";
  return "Opposites attract";
}

// How many movies you've both watched (rated or not).
export function bothWatched(myEntries, theirEntries) {
  return Object.keys(myEntries || {})
    .filter((id) => myEntries[id]?.s === "watched" && theirEntries?.[id]?.s === "watched").length;
}

// Movies on THEIR Marked list that you haven't watched or marked yet, newest first.
// Shown when "Watch together" is empty: mark one and it becomes a movie night.
export function onTheirList(myEntries, theirEntries, { hidden = {}, limit = 8 } = {}) {
  return Object.entries(theirEntries || {})
    .filter(([id, e]) => e?.s === "want" && !myEntries?.[id] && !hidden[id])
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
    .slice(0, limit)
    .map(([id]) => id);
}
