// Reactions (NOD-399): 🍿, 😂 or 😱 on a friend's movie news. Pure functions, no page code
// (that's ui/reactions.js). The database rules are in supabase/migrations/0012_reactions.sql.
//
// A reaction hangs off one friend's update about one movie:
//   mark     their Watched (with or without stars) or Marked
//   review   their written review
// One reaction per person per update. Tapping another emoji swaps it; tapping the same
// one again takes it away.
//
// Only the person who reacted and the person whose update it is can see a reaction, so on
// a friend's update you only ever see your own.
//
// If you do this: offer a reaction on a review the viewer can't read yet
// Then this happens: the database refuses it, and worse, the button tells them a review
// exists. canReact must say no to it, the same as the database does.
import { isSafeId } from "./validate.js";

export const KINDS = [
  { id: "popcorn", emoji: "🍿", label: "Popcorn" },
  { id: "laugh", emoji: "😂", label: "Ha" },
  { id: "scream", emoji: "😱", label: "Whoa" },
];
const BY_ID = new Map(KINDS.map((k) => [k.id, k]));
export const kindOf = (id) => BY_ID.get(id) || null;
export const TARGETS = ["mark", "review"];
export const REACT_DAYS = 30; // reactions to you stay in the bell this long

// One row from the database, made safe. Anything odd is dropped.
export function validateReaction(raw) {
  if (!raw || typeof raw !== "object") return null;
  const { from, to, movieId, target, kind } = raw;
  if (typeof from !== "string" || typeof to !== "string" || !from || !to || from === to) return null;
  if (from.length > 80 || to.length > 80 || !isSafeId(movieId) || !TARGETS.includes(target) || !BY_ID.has(kind)) return null;
  const at = Number(raw.at);
  return { from, to, movieId, target, kind, at: Number.isFinite(at) && at > 0 ? at : 0 };
}

export const reactionKey = (r) => `${r.from}|${r.to}|${r.movieId}|${r.target}`;

// The page's copy of the database's rule (private.can_react). Both must agree.
//   friendIds   Set of accepted friends
//   friend      { entries, reviews } of the friend whose update it is
export function canReact({ meId, owner, movieId, target, friendIds, friend, myEntries }) {
  if (!meId || !owner || owner === meId || !friendIds?.has(owner) || !isSafeId(movieId)) return false;
  if (target === "mark") {
    const s = friend?.entries?.[movieId]?.s;
    return s === "watched" || s === "want";
  }
  if (target === "review") {
    return Boolean(friend?.reviews?.[movieId]?.text);
  }
  return false;
}

// My reaction on someone's update, or null.
export function myReaction(reactions, meId, owner, movieId, target) {
  return reactions.find((r) => r.from === meId && r.to === owner && r.movieId === movieId && r.target === target) || null;
}

// What a tap does: "add", "swap" or "remove", given what I had before.
export function tapResult(current, kind) {
  if (!current) return "add";
  return current.kind === kind ? "remove" : "swap";
}

// Reactions friends left on MY updates, still standing. A reaction whose update is gone
// (I took the movie off, or deleted the review) or from someone who isn't a friend any
// more is left out.
export function reactionsToMe({ reactions, meId, friendIds, myEntries, myReviews }) {
  return reactions.filter((r) => r.to === meId && friendIds.has(r.from) && (
    r.target === "mark" ? ["watched", "want"].includes(myEntries?.[r.movieId]?.s) : Boolean(myReviews?.[r.movieId]?.text)
  ));
}

// Reactions to my updates on one movie, grouped by update, newest first in each.
//   { mark: [reaction...], review: [reaction...] }
export function onMyMovie(mine, movieId) {
  const out = { mark: [], review: [] };
  for (const r of mine) if (r.movieId === movieId) out[r.target].push(r);
  for (const list of Object.values(out)) list.sort((a, b) => b.at - a.at);
  return out;
}

// For the bell: one line per update of mine that got reactions, newest reaction first.
// Returns [{ movieId, target, latest, others, kinds }].
//   latest   the newest reaction (its person and time lead the line)
//   others   how many more people reacted to that update
//   kinds    the emoji used, in KINDS order, no repeats
export function bellGroups(mine, { now = Date.now(), days = REACT_DAYS } = {}) {
  const groups = new Map();
  for (const r of mine) {
    const k = `${r.movieId}|${r.target}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const out = [];
  for (const list of groups.values()) {
    list.sort((a, b) => b.at - a.at);
    const latest = list[0];
    if (!latest.at || now - latest.at > days * 86400000) continue;
    const used = new Set(list.map((r) => r.kind));
    out.push({ movieId: latest.movieId, target: latest.target, latest, others: list.length - 1, kinds: KINDS.filter((k) => used.has(k.id)).map((k) => k.emoji).join("") });
  }
  return out.sort((a, b) => b.latest.at - a.latest.at);
}

// "your rating of", "your review of", "you watching", "you marking": what got the reaction.
export function targetWords(target, myEntry) {
  if (target === "review") return "your review of";
  if (myEntry?.s === "want") return "you marking";
  return typeof myEntry?.r === "number" && myEntry.r > 0 ? "your rating of" : "you watching";
}
