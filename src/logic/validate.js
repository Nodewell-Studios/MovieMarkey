// The checkpoint for data we didn't write ourselves.
//
// Friends' records, movies people added, saved movie details, Claude's answers and
// this browser's storage can all hold anything: wrong types, huge strings, odd ids,
// even text made to look like code. Every one of them goes through a function here
// ONCE, as it arrives, so the rest of the app can trust the shape it gets.
//
// If you do this: skip validate*() when reading a new kind of shared data
// Then this happens: one bad record from one person can crash the page for everyone.
import { GENRES } from "../data/genres.js";
import { LIMITS, KEPT } from "./limits.js";

const GENRE_SET = new Set(GENRES);
const STATUSES = new Set(["watched", "want"]);

// Movie and record ids: lowercase letters, digits, dashes, colons, underscores.
// Blocks ids like "__proto__" or "constructor" that could confuse plain objects.
const ID = /^[a-z0-9][a-z0-9:_-]{0,119}$/i;
// The longest movie title kept, from TMDB or anywhere else.
export const TITLE_CHARS = 120;
const BAD_KEYS = new Set(["__proto__", "constructor", "prototype", "hasownproperty", "tostring", "valueof"]);
export function isSafeId(id) {
  return typeof id === "string" && ID.test(id) && !BAD_KEYS.has(id.toLowerCase());
}

export function text(v, max) {
  return typeof v === "string" ? v.slice(0, max) : "";
}
function num(v, lo, hi) {
  return typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
}
function time(v) {
  return num(v, 0, 8.64e15) ?? 0;
}
export function validRating(r) {
  return typeof r === "number" && r >= 0.5 && r <= 5 && Number.isInteger(r * 2);
}
function stringList(v, maxItems, maxLen) {
  return (Array.isArray(v) ? v : []).filter((x) => typeof x === "string" && x.trim()).map((x) => x.slice(0, maxLen)).slice(0, maxItems);
}

// A movie record (added by someone, or saved in Ask Markey picks).
export function validateMovie(raw, id = raw?.id) {
  if (!raw || typeof raw !== "object" || !isSafeId(id)) return null;
  const title = text(raw.title, TITLE_CHARS).trim();
  if (!title) return null;
  const genres = stringList(raw.genres, 3, 20).filter((g) => GENRE_SET.has(g));
  return {
    id,
    title,
    year: num(raw.year, 1880, 2100),
    genres: genres.length ? genres : ["Drama"],
    director: text(raw.director, 80).trim() || "Unknown",
    runtime: num(raw.runtime, 1, 600),
    cast: stringList(raw.cast, 5, 60),
    rating: ["G", "PG", "PG-13", "R", "NC-17", "NR"].includes(raw.rating) ? raw.rating : "NR",
    source: "added",
  };
}

// One person's movie entries: { movieId: { s, r, at, l? } }. Bad entries are dropped.
// l: true on a watched movie means it was on your list (marked) before you watched it.
// The most movies one Library holds. A record past this is cut when it's read back, so the
// store refuses movie 5,001 and the page says why (STANDARDS 7.5: no silent limits).
//
// If you do this: raise it without checking the people.doc size cap (1 MB, migration 0023)
// Then this happens: a big Library saves fine on this device, then fails on the server.
export const MAX_ENTRIES = LIMITS.library.max;
export function validateEntries(raw, limit = MAX_ENTRIES) {
  const out = Object.create(null);
  if (!raw || typeof raw !== "object") return out;
  let n = 0;
  for (const [id, e] of Object.entries(raw)) {
    if (n >= limit) break;
    if (!isSafeId(id) || !e || !STATUSES.has(e.s)) continue;
    out[id] = { s: e.s, r: e.s === "watched" && validRating(e.r) ? e.r : null, at: time(e.at) };
    if (e.s === "watched" && e.l === true) out[id].l = true;
    n += 1;
  }
  return out;
}

function validateStarter(raw) {
  if (!raw || typeof raw !== "object") return null;
  const love = stringList(raw.love, 20, 20).filter((g) => GENRE_SET.has(g));
  const skip = stringList(raw.skip, 20, 20).filter((g) => GENRE_SET.has(g) && !love.includes(g));
  const era = ["any", "new", "classic"].includes(raw.era) ? raw.era : "any";
  return { love, skip, era };
}

function validateUsage(raw) {
  if (!raw || typeof raw !== "object") return {};
  return {
    day: text(raw.day, 10),
    used: num(raw.used, 0, 1000) ?? 0,
    picksDay: text(raw.picksDay, 10),
    summaryAt: time(raw.summaryAt),
  };
}

function validatePicks(raw) {
  if (!raw || typeof raw !== "object") return null;
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((p) => ({ movie: validateMovie(p?.movie), why: text(p?.why, 160) }))
    .filter((p) => p.movie)
    .slice(0, 6);
  return { day: text(raw.day, 10), items };
}

const AGE = ["any", "G", "PG", "PG-13", "R"];
// Kinds of bell notification you can turn off (logic/inbox.js BELL_GROUPS has the words).
const BELL_GROUP_IDS = ["friends", "recs", "nights", "reviews", "reactions"];
function validateSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const ex = s.exclude && typeof s.exclude === "object" ? s.exclude : {};
  return {
    exclude: {
      people: stringList(ex.people, LIMITS.excludePeople.max, 60),
      genres: stringList(ex.genres, GENRE_SET.size, 20).filter((g) => GENRE_SET.has(g)),
      movies: idList(ex.movies, LIMITS.excludeMovies.max),
    },
    maxRating: AGE.includes(s.maxRating) ? s.maxRating : "any",
    hideUnrated: s.hideUnrated === true,
    excludeInSearch: s.excludeInSearch === true,
    profileVisibility: s.profileVisibility === "everyone" ? "everyone" : "friends",
    findable: s.findable === true, // "Let people find me by name" (NOD-465), off unless turned on
    bellOff: [...new Set((Array.isArray(s.bellOff) ? s.bellOff : []).filter((g) => BELL_GROUP_IDS.includes(g)))],
  };
}

function idList(raw, limit) {
  return [...new Set((Array.isArray(raw) ? raw : []).filter(isSafeId))].slice(0, limit);
}

// { movieId: timestamp } with safe ids only (Not interested list). Past `limit` the newest
// are kept, by their time: the database doesn't keep the order an object's keys were added in.
function idMap(raw, limit) {
  const out = Object.create(null);
  if (!raw || typeof raw !== "object") return out;
  const safe = Object.entries(raw).filter(([id]) => isSafeId(id)).map(([id, at]) => [id, time(at)]);
  for (const [id, at] of safe.sort((a, b) => b[1] - a[1]).slice(0, limit)) out[id] = at;
  return out;
}

// Your Taste page, your way: a short line, a few paragraphs about you, four favourite
// movies, up to three pinned achievements, sections to hide and an accent colour.
export const PROFILE_SECTIONS = ["stats", "style", "genres", "ratings", "hours", "decades", "directors", "actors", "favourites", "achievements"];
export const ACCENTS = ["red", "gold", "orange", "green", "teal", "blue", "purple", "pink"];
export const BIO_MAX = LIMITS.bio.max;
const BADGE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
export function validateProfile(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const bio = text(p.bio, BIO_MAX * 2).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, BIO_MAX);
  const showcase = [...new Set((Array.isArray(p.showcase) ? p.showcase : []).filter((x) => typeof x === "string" && BADGE_ID.test(x)))].slice(0, 3);
  return {
    tagline: text(p.tagline, 200).replace(/\s+/g, " ").trim().slice(0, LIMITS.tagline.max),
    bio,
    favs: idList(p.favs, 4),
    showcase,
    hide: [...new Set(stringList(p.hide, 20, 20).filter((s) => PROFILE_SECTIONS.includes(s)))],
    accent: ACCENTS.includes(p.accent) ? p.accent : "red",
  };
}

// Earned achievements: { achievementId: when }. Far more than there are, so none is ever cut.
const BADGES_READ = 1000;
function validateBadges(raw) {
  const out = Object.create(null);
  if (!raw || typeof raw !== "object") return out;
  for (const [id, at] of Object.entries(raw).slice(0, BADGES_READ)) if (BADGE_ID.test(id)) out[id] = time(at);
  return out;
}


// A whole person record: people/<id>. Used for friends AND for your own record.
export function validatePerson(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const seen = Object.create(null);
  if (r.seen && typeof r.seen === "object") {
    for (const [k, v] of Object.entries(r.seen).slice(0, KEPT.seen)) { // sent movies you added or dismissed
      if (typeof k === "string" && k.length <= 260 && (v === "added" || v === "dismissed")) seen[k] = v;
    }
  }
  return {
    entries: validateEntries(r.entries),
    seen,
    tasteSummary: text(r.tasteSummary, 600),
    tasteSummaryAt: time(r.tasteSummaryAt),
    starter: validateStarter(r.starter),
    ai: validateUsage(r.ai),
    picks: validatePicks(r.picks),
    hidden: idMap(r.hidden, LIMITS.notInterested.max),
    settings: validateSettings(r.settings),
    friends: idList(r.friends, LIMITS.friends.max),
    ignored: idList(r.ignored, Infinity).slice(-KEPT.ignored), // the newest: an array keeps its order
    welcomed: r.welcomed === true,
    friendTipDone: r.friendTipDone === true,
    blankCanvas: r.blankCanvas === true, // chose to skip the quick start
    toured: r.toured === true, // finished Markey's tutorial (ui/tutorial.js)
    joinedAt: time(r.joinedAt),
    profile: validateProfile(r.profile),
    badges: validateBadges(r.badges),
    badgesSince: time(r.badgesSince), // 0 until achievements were first checked for you
    diary: validateDiary(r.diary),
  };
}

// ---- the diary (logic/diary.js) ---------------------------------------------
// A calendar day, written "2026-12-11". Only real days from 1888 (the first film) to 2100.
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isDay(v) {
  const m = typeof v === "string" && DAY.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1888 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate(); // no 31st of April
}
// Rewatches: { movieId: { r1, again: [{ id, d, r }] } }. Only movies you've watched more
// than once are in it. r1 is the stars your first watch had when you logged the first
// rewatch; each rewatch keeps its own stars (or null). The first watch's DAY isn't here:
// it's the movie's own `at` in entries, so the rest of the app (Stats, Library's order)
// sees the same date.
//
// If you do this: raise diaryMovies or rewatches in logic/limits.js
// Then this happens: the database refuses the save (supabase/migrations/0010_diary.sql
// holds the same limits), so raise them there too, in a new migration.
export const DIARY_MOVIES = LIMITS.diaryMovies.max;
export const AGAIN_MAX = LIMITS.rewatches.max;
const AGAIN_ID = /^[a-z0-9]{4,16}$/;
export function validateDiary(raw) {
  const out = Object.create(null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  let n = 0;
  for (const [movieId, rec] of Object.entries(raw)) {
    if (n >= DIARY_MOVIES) break;
    if (!isSafeId(movieId) || !rec || typeof rec !== "object" || !Array.isArray(rec.again)) continue;
    const ids = new Set();
    const again = rec.again
      .filter((a) => a && AGAIN_ID.test(a.id) && isDay(a.d) && !ids.has(a.id) && ids.add(a.id))
      .slice(0, AGAIN_MAX)
      .map((a) => ({ id: a.id, d: a.d, r: validRating(a.r) ? a.r : null }));
    if (!again.length) continue;
    out[movieId] = { r1: validRating(rec.r1) ? rec.r1 : null, again };
    n += 1;
  }
  return out;
}

export function validateReview(raw) {
  const t = text(raw?.text, LIMITS.review.max).trim();
  return t ? { text: t, at: time(raw?.at) } : null;
}

// A recommendation a friend sent: people/<friend>/sent/<id>.
export function validateRec(raw, id, from) {
  if (!raw || !isSafeId(raw.movieId) || typeof raw.to !== "string") return null;
  return { id, from, to: raw.to, movieId: raw.movieId, note: text(raw.note, LIMITS.sendNote.max), at: time(raw.at) };
}

// A reply under a sent movie (movie notes). `recId` is the sent movie it hangs off.
export const REPLY_MAX = LIMITS.reply.max;
export function validateReply(raw, id) {
  const t = text(raw?.text, REPLY_MAX).trim();
  if (!t || typeof id !== "string" || typeof raw.recId !== "string" || typeof raw.from !== "string") return null;
  return { id, recId: raw.recId, from: raw.from, text: t, at: time(raw.at) };
}

// A movie night (v2): who hosts, which movie, when, a note, the guest list and its chat.
// Anything odd in the guest list or chat is dropped; a night with no movie or time is refused.
const REPLIES = new Set(["invited", "going", "no"]);
// More than a night can invite (LIMITS.nightGuests), so a real night is never cut.
const INVITES_READ = 50;
export function validateNight(raw, id) {
  if (!raw || !isSafeId(id) || !isSafeId(raw.host) || !isSafeId(raw.movieId)) return null;
  const at = num(raw.at, 1, 8.64e15);
  if (!at) return null;
  const seen = new Set();
  const invites = (Array.isArray(raw.invites) ? raw.invites : []).slice(0, INVITES_READ)
    .filter((i) => i && isSafeId(i.person) && i.person !== raw.host && !seen.has(i.person) && seen.add(i.person))
    .map((i) => ({ person: i.person, reply: REPLIES.has(i.reply) ? i.reply : "invited" }));
  const said = (c) => text(c.text, LIMITS.nightChat.max).trim();
  const comments = (Array.isArray(raw.comments) ? raw.comments : []).slice(-KEPT.nightChat)
    .filter((c) => c && isSafeId(c.id) && isSafeId(c.person) && said(c))
    .map((c) => ({ id: c.id, person: c.person, text: said(c), at: time(c.at) }))
    .sort((a, b) => a.at - b.at);
  return { id, host: raw.host, movieId: raw.movieId, at, note: text(raw.note, LIMITS.nightNote.max).trim(), invites, comments };
}

// A YouTube video id (the part after watch?v=). Anything else is not a trailer.
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
export function youtubeId(v) {
  return typeof v === "string" && YOUTUBE_ID.test(v) ? v : "";
}

// Overview, cast, tags and (from TMDB) a trailer, whether from Claude or the shared details/ record.
export function validateDetails(raw) {
  if (!raw || typeof raw !== "object") return null;
  const cast = (Array.isArray(raw.cast) ? raw.cast : [])
    .map((c) => ({ name: text(c?.name, 60).trim(), role: text(c?.role, 60).trim() }))
    .filter((c) => c.name)
    .slice(0, 5);
  return {
    overview: text(raw.overview, 400).trim(),
    cast,
    tags: stringList(raw.tags, 4, 24),
    at: time(raw.at),
    ...(youtubeId(raw.trailer) ? { trailer: raw.trailer } : {}),
  };
}
