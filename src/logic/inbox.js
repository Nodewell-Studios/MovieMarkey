// The notification bell's thinking: one list of everything friends did that involves you.
// No page code here (that's ui/bell.js) and nothing is saved to the database.
//
// Every line is worked out from data the site already has:
//   request    someone asked to be your friend
//   accepted   someone said yes to your friend request
//   sent       a friend sent you a movie
//   reply      a friend replied under a sent movie (movie notes)
//   watched    a friend watched a movie you sent them
//   invite     a friend invited you to a movie night
//   rsvp       a guest answered a movie night you host
//   chat       someone wrote in a movie night's chat
//   soon       a movie night you're part of starts within a day
//   review     a friend reviewed a movie you've ALSO watched
//   reaction   friends reacted 🍿😂😱 to your rating, mark or review (one line per update)
//   challenge  a friend invited you to a challenge ("10 Horror movies in October")
//
// What you've already looked at ("read") is remembered on this device only, in a small
// note called `memory` below. It never goes to the database.
//
// If you do this: add a line for a friend's review of a movie you have NOT watched
// Then this happens: the bell breaks the site's spoiler rule (a friend's review shows only
// after you've watched that movie too). Reviews must come through friendView, the gate.
import { friendView } from "./privacy.js";
import { upcomingNights } from "./nights.js";
import { recOwnId } from "./notes.js";
import { reactionsToMe, bellGroups, targetWords } from "./reactions.js";
import { sortChallenges, ruleText } from "./challenges.js";

const DAY = 86400000;

// Settings > Notifications: the kinds of line you can turn off, in groups.
// The ids are saved in your settings (settings.bellOff); never rename one.
export const BELL_GROUPS = [
  { id: "friends", label: "Friend requests and challenges", sub: "Someone wants to be friends, said yes to you, or invited you to a challenge", kinds: ["request", "accepted", "challenge"] },
  { id: "recs", label: "Movies friends send you", sub: "Sent movies, their notes, and when they watch one you sent", kinds: ["sent", "reply", "watched"] },
  { id: "nights", label: "Movie nights", sub: "Invites, answers, chat and \u201cstarts soon\u201d", kinds: ["invite", "rsvp", "chat", "soon"] },
  { id: "reviews", label: "Friends' reviews", sub: "Only of movies you've watched too", kinds: ["review"] },
  { id: "reactions", label: "Reactions", sub: "\u{1F37F} \u{1F602} \u{1F631} on your ratings and reviews", kinds: ["reaction"] },
];
export const INBOX_MAX = 40;        // most lines the bell ever shows
export const KEEP_DAYS = 30;        // a line leaves the bell this long after it happened
export const REVIEW_DAYS = 14;      // reviews are small news: they leave sooner
export const FIRST_RUN_DAYS = 3;    // first time on a device: only the last few days count as new
export const SOON = DAY;            // "starts soon" = within a day
const MEMORY_MAX = 600;             // most things remembered per list, so the note can't grow forever

// What the device remembers, made safe. Anything odd in it is dropped.
//   since   when the bell first ran on this device
//   read    key -> when you saw it
//   first   key -> when the bell first noticed it (for things with no time of their own)
//   asked   people you've sent a friend request to (so "accepted" can be noticed)
export function cleanMemory(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const times = (o) => {
    const out = {};
    if (!o || typeof o !== "object") return out;
    for (const [k, v] of Object.entries(o).slice(0, MEMORY_MAX * 2)) {
      if (typeof k === "string" && k.length <= 300 && Number.isFinite(v) && v > 0) out[k] = v;
    }
    return out;
  };
  return {
    since: Number.isFinite(r.since) && r.since > 0 ? r.since : 0,
    read: times(r.read),
    first: times(r.first),
    asked: (Array.isArray(r.asked) ? r.asked : []).filter((x) => typeof x === "string" && x.length <= 80).slice(0, 300),
  };
}

// Keeps the newest MEMORY_MAX entries of a key -> time list.
function trim(map) {
  const all = Object.entries(map);
  if (all.length <= MEMORY_MAX) return map;
  return Object.fromEntries(all.sort((a, b) => b[1] - a[1]).slice(0, MEMORY_MAX));
}

// Builds the bell's list.
//   meId      me
//   me        my record (entries, seen)
//   rel       { friends, incoming, outgoing } from logic/friends.js
//   people    Map: id -> { doc, reviews, sentToMe }
//   mySent    movies I sent (website only)
//   replies   Map: sent movie's own id -> replies, oldest first (website only)
//   nights    movie nights I'm part of (website only)
//   reactions reactions I left and ones left on my updates (website only)
//   myReviews my own reviews (a reaction to a review I deleted doesn't count)
//   challenges challenges I'm in or invited to (website only)
//   knows     (movieId) => true when that movie can be shown
//   memory    what this device remembers (cleanMemory)
//   firstRun  true the first time the bell runs on this device
//   off       BELL_GROUPS ids you turned off in Settings (their lines never show)
// Returns { items, memory, changed }: the lines newest first, the memory to keep, and
// whether the memory is different from the one handed in.
export function buildInbox({ meId, me, rel, people, mySent = [], replies = new Map(), nights = [], reactions = [], myReviews = {}, challenges = [], knows = () => true, memory, firstRun = false, off = [], now = Date.now() }) {
  const muted = new Set(BELL_GROUPS.filter((g) => off.includes(g.id)).flatMap((g) => g.kinds));
  const mem = cleanMemory(memory);
  const next = { since: mem.since || now, read: { ...mem.read }, first: { ...mem.first }, asked: mem.asked };
  let changed = !mem.since;
  const friendIds = new Set(rel.friends);
  const entries = me.entries || {};
  const items = [];

  // Things with no time of their own (a friend request, an answer to an invite) get the
  // moment the bell first noticed them.
  //   quiet: on a device's first run, old news like this starts out read.
  const noticed = (key, { quiet = true } = {}) => {
    if (!next.first[key]) {
      next.first[key] = now;
      changed = true;
      if (quiet && firstRun) next.read[key] = now;
    }
    return next.first[key];
  };
  const add = (item) => {
    if (muted.has(item.kind)) return;
    // `done` = already dealt with somewhere else on the site, so it never counts as new.
    // On a device's first run, anything older than a few days starts out read as well.
    const old = item.at < next.since - FIRST_RUN_DAYS * DAY && !item.needsAnswer;
    items.push({ ...item, unread: !item.done && !old && !next.read[item.key] });
  };

  // ---- friend requests ------------------------------------------------------
  for (const id of rel.incoming) {
    const key = `request:${id}`;
    add({ key, kind: "request", who: id, at: noticed(key, { quiet: false }), needsAnswer: true });
  }
  // "Accepted": someone I asked is now a friend. The device remembers who I asked.
  const asked = new Set(mem.asked);
  for (const id of rel.friends) {
    const key = `accepted:${id}`;
    if (asked.has(id)) { noticed(key, { quiet: false }); asked.delete(id); }
    const at = next.first[key];
    if (at && now - at < KEEP_DAYS * DAY) add({ key, kind: "accepted", who: id, at });
  }
  // Remember today's open requests of mine; forget ones withdrawn or answered. Only once
  // the friends list has loaded, or an empty first look would wipe the memory.
  if (people.size) {
    for (const id of [...asked]) if (!rel.outgoing.includes(id)) asked.delete(id);
    for (const id of rel.outgoing) asked.add(id);
  }
  const askedList = [...asked].sort();
  if (askedList.join() !== [...mem.asked].sort().join()) { next.asked = askedList; changed = true; }

  // ---- movies friends sent me -------------------------------------------------
  const recsToMe = rel.friends.flatMap((id) => people.get(id)?.sentToMe || []);
  for (const r of recsToMe) {
    if (!knows(r.movieId)) continue;
    const done = Boolean(me.seen?.[r.id]) || entries[r.movieId]?.s === "watched";
    if (done && now - r.at > KEEP_DAYS * DAY) continue;
    add({ key: `sent:${r.id}`, kind: "sent", who: r.from, movieId: r.movieId, at: r.at, text: r.note, recId: r.id, done, canMark: !done && !entries[r.movieId] });
  }

  // ---- movie notes: the newest reply from the other person, per sent movie ----------
  for (const rec of [...mySent, ...recsToMe]) {
    const other = rec.from === meId ? rec.to : rec.from;
    if (!friendIds.has(other) || !knows(rec.movieId)) continue;
    const list = replies.get(recOwnId(rec.id)) || [];
    const theirs = list.filter((x) => x.from !== meId);
    const last = theirs[theirs.length - 1];
    if (!last || now - last.at > KEEP_DAYS * DAY) continue;
    // If I've written back since, I've clearly seen it.
    const done = list[list.length - 1].from === meId;
    add({ key: `reply:${last.id}`, kind: "reply", who: other, movieId: rec.movieId, at: last.at, text: last.text, recId: rec.id, done, more: theirs.length - 1 });
  }

  // ---- a friend watched the movie I sent them ------------------------------------
  for (const rec of mySent) {
    if (!friendIds.has(rec.to) || !knows(rec.movieId)) continue;
    const e = people.get(rec.to)?.doc?.entries?.[rec.movieId];
    if (e?.s !== "watched" || !e.at || e.at < rec.at || now - e.at > KEEP_DAYS * DAY) continue;
    add({ key: `watched:${rec.id}`, kind: "watched", who: rec.to, movieId: rec.movieId, at: e.at, rating: typeof e.r === "number" ? e.r : null });
  }

  // ---- movie nights ---------------------------------------------------------------
  for (const n of upcomingNights(nights, meId, now)) {
    if (!n.hosting && n.myReply === "invited") {
      const key = `invite:${n.id}`;
      add({ key, kind: "invite", who: n.host, movieId: n.movieId, nightId: n.id, nightAt: n.at, at: noticed(key, { quiet: false }), text: n.note, needsAnswer: true });
    }
    if (n.hosting) {
      for (const i of n.invites) {
        if (i.reply === "invited") continue;
        const key = `rsvp:${n.id}:${i.person}:${i.reply}`;
        add({ key, kind: "rsvp", who: i.person, movieId: n.movieId, nightId: n.id, nightAt: n.at, at: noticed(key), going: i.reply === "going" });
      }
    }
    const theirs = n.comments.filter((c) => c.person !== meId);
    const last = theirs[theirs.length - 1];
    if (last) {
      const done = n.comments[n.comments.length - 1].person === meId;
      add({ key: `chat:${last.id}`, kind: "chat", who: last.person, movieId: n.movieId, nightId: n.id, nightAt: n.at, at: last.at, text: last.text, done, more: theirs.length - 1 });
    }
    const coming = n.hosting || n.myReply === "going";
    if (coming && n.at - now < SOON) {
      const key = `soon:${n.id}`;
      add({ key, kind: "soon", who: n.hosting ? "" : n.host, movieId: n.movieId, nightId: n.id, nightAt: n.at, at: noticed(key, { quiet: false }), hosting: n.hosting, started: n.at <= now });
    }
  }

  // ---- reviews I'm allowed to read --------------------------------------------------
  // friendView is the spoiler gate: `review` is only filled in for movies I've watched.
  for (const id of rel.friends) {
    const p = people.get(id);
    if (!p) continue;
    for (const row of friendView(p.doc?.entries, p.reviews, entries).rows) {
      if (!row.review || row.locked || !knows(row.movieId)) continue;
      const at = p.reviews?.[row.movieId]?.at || 0;
      if (!at || now - at > REVIEW_DAYS * DAY) continue;
      add({ key: `review:${id}:${row.movieId}:${at}`, kind: "review", who: id, movieId: row.movieId, at, text: row.review, rating: row.rating });
    }
  }

  // ---- reactions to my updates ----------------------------------------------------
  // One line per update, led by the newest reaction. Its key holds who and when, so a new
  // reaction to the same update shows as new again.
  const toMe = reactionsToMe({ reactions, meId, friendIds, myEntries: entries, myReviews });
  for (const g of bellGroups(toMe, { now, days: KEEP_DAYS })) {
    if (!knows(g.movieId)) continue;
    const r = g.latest;
    add({ key: `react:${g.movieId}:${g.target}:${r.from}:${r.kind}:${r.at}`, kind: "reaction", who: r.from, movieId: g.movieId, at: r.at, emoji: g.kinds, others: g.others, onWhat: targetWords(g.target, entries[g.movieId]) });
  }

  // ---- challenge invites ------------------------------------------------------------
  // Asked to join and not over yet. It needs an answer, like a friend request.
  for (const c of sortChallenges(challenges, meId, now).invites) {
    const key = `challenge:${c.id}`;
    add({ key, kind: "challenge", who: c.host, challengeId: c.id, at: noticed(key, { quiet: false }), label: c.name || ruleText(c), needsAnswer: true });
  }

  items.sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1));
  const trimmedRead = trim(next.read);
  const trimmedFirst = trim(next.first);
  return { items: items.slice(0, INBOX_MAX), memory: { ...next, read: trimmedRead, first: trimmedFirst }, changed };
}

// How many lines are new.
export const unreadCount = (items) => items.filter((i) => i.unread).length;

// Marks lines as read. Returns the new memory (the old one is left alone).
export function markRead(memory, keys, now = Date.now()) {
  const mem = cleanMemory(memory);
  const read = { ...mem.read };
  for (const k of keys) read[k] = now;
  return { ...mem, read: trim(read) };
}

// The panel's sections, in order: lines you haven't read yet, then the rest by when they
// happened. Empty sections are left out.
//   New        not read yet (whenever it happened)
//   Today      read, happened since midnight
//   This week  read, the 6 days before that
//   Earlier    read, older
export function bellSections(items, now = Date.now()) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const today = midnight.getTime();
  const week = today - 6 * DAY;
  const out = [
    { id: "new", title: "New", items: [] },
    { id: "today", title: "Today", items: [] },
    { id: "week", title: "This week", items: [] },
    { id: "earlier", title: "Earlier", items: [] },
  ];
  for (const i of items) {
    const at = i.unread ? 0 : i.at >= today ? 1 : i.at >= week ? 2 : 3;
    out[at].items.push(i);
  }
  return out.filter((s) => s.items.length);
}

// "Just now", "5 min ago", "2 hr ago", "Yesterday", "3 days ago", then the date.
export function agoShort(at, now = Date.now()) {
  const gone = Math.max(0, now - at);
  const min = Math.floor(gone / 60000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hr ago`;
  const days = Math.floor(hr / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", ...(days > 300 ? { year: "numeric" } : {}) });
}

// The line's words, as plain pieces the page can escape and style:
//   { who, did, title, tail }  ->  "<b>Sam</b> sent you <b>Heat</b>"
// `name` is the person's name and `title` the movie's.
export function lineWords(item, name, title) {
  const t = title || "a movie";
  switch (item.kind) {
    case "request": return { who: name, did: "wants to be friends", title: "", tail: "" };
    case "accepted": return { who: name, did: "accepted your friend request", title: "", tail: "" };
    case "sent": return { who: name, did: "sent you", title: t, tail: "" };
    case "reply": return { who: name, did: "replied about", title: t, tail: "" };
    case "watched": return { who: name, did: "watched", title: t, tail: ", the movie you sent" };
    case "invite": return { who: name, did: "invited you to watch", title: t, tail: "" };
    case "rsvp": return { who: name, did: item.going ? "is going to your night for" : "can't make your night for", title: t, tail: "" };
    case "chat": return { who: name, did: "wrote in the night for", title: t, tail: "" };
    case "soon": return { who: "", did: item.started ? "Your movie night is on now:" : "Your movie night starts soon:", title: t, tail: "" };
    case "review": return { who: name, did: "reviewed", title: t, tail: ", which you've watched too" };
    case "challenge": return { who: name, did: "challenged you:", title: item.label || "a challenge", tail: "" };
    case "reaction": {
      const others = item.others > 0 ? `and ${item.others} ${item.others === 1 ? "other" : "others"} ` : "";
      return { who: name, did: `${others}reacted ${item.emoji || ""} to ${item.onWhat || "your update on"}`.replace(/\s+/g, " "), title: t, tail: "" };
    }
    default: return { who: name, did: "", title: "", tail: "" };
  }
}
