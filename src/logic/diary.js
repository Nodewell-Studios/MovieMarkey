// The diary (#diary, opened from Library): every time you watched a movie, by day,
// rewatches included. This file is the rules and the math; ui/views/diary.js draws it and
// ui/diary-events.js handles the taps. Nothing here touches the screen or the database.
//
// Where the data lives (all in your own record, so it saves, syncs and copies like the
// rest of your movies):
//   first watch   the movie's own entry: entries[id].at is its day, entries[id].r its stars
//   rewatches     me.diary[id] = { r1, again: [{ id, d: "2026-12-11", r }] } (logic/validate.js)
//
// The rating rule (so "Your rating" and the diary never disagree):
//   - Watched once: the diary shows your rating, live. Change it anywhere, it changes here.
//   - Watched more than once: every watch keeps its own stars, and your rating is the stars
//     of your most recent watch that has some. Logging a rewatch snapshots your rating
//     onto the first watch (r1), so the first watch never loses its stars.
//
// If you do this: change entries[id].r without going through rerate()
// Then this happens: on a rewatched movie, the movie page shows one rating and the diary's
// newest watch shows another.
import { isDay, validRating, DIARY_MOVIES, AGAIN_MAX } from "./validate.js";

const pad = (n) => String(n).padStart(2, "0");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ---- days ---------------------------------------------------------------------
// A day is "YYYY-MM-DD" in YOUR time zone: a movie watched at 11 PM stays on that day.
export function dayOf(ms) {
  if (!(ms > 0)) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
// The middle of that day, so a time zone change never tips it into the day before.
export function dayToMs(day) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
}
const parts = (day) => day.split("-").map(Number);
export function dayWords(day) {
  if (!isDay(day)) return "";
  const [y, m, d] = parts(day);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
}
export function weekday(day) {
  const [y, m, d] = parts(day);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}
function monthWords(key) {
  const [y, m] = key.split("-").map(Number);
  return { month: MONTHS[m - 1], year: String(y) };
}
// "2nd", "3rd", "11th"
export function ordinal(n) {
  const t = n % 100;
  const s = t >= 11 && t <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";
  return `${n}${s}`;
}

// ---- one movie's watches ----------------------------------------------------------
// In order, oldest first: the first watch, then the rewatches by day (same day: the order
// you logged them). n is "which time this was"; key is unique across the whole diary.
export function watchesOf(movieId, entry, rec) {
  if (entry?.s !== "watched") return [];
  const many = Boolean(rec?.again?.length);
  const first = { key: `${movieId}:1`, movieId, id: null, day: dayOf(entry.at), r: many ? rec.r1 : entry.r, first: true };
  const again = many
    ? rec.again.map((a, i) => ({ a, i })).sort((x, y) => (x.a.d < y.a.d ? -1 : x.a.d > y.a.d ? 1 : x.i - y.i))
      .map(({ a }) => ({ key: `${movieId}:${a.id}`, movieId, id: a.id, day: a.d, r: a.r, first: false }))
    : [];
  return [first, ...again].map((w, i, all) => ({ ...w, n: i + 1, of: all.length }));
}

// Every watch of every movie you've marked Watched (movies we can't find are left out).
export function diaryWatches(entries, diary, byId) {
  const out = [];
  for (const [id, e] of Object.entries(entries || {})) {
    if (e?.s !== "watched") continue;
    const movie = byId.get(id);
    if (!movie) continue;
    for (const w of watchesOf(id, e, diary?.[id])) out.push({ ...w, movie });
  }
  return out;
}

// Newest first: by day, then the later watch of the same movie first.
const newestFirst = (a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : b.n - a.n || a.movie.title.localeCompare(b.movie.title));

// Grouped by month, newest month first. Watches with no day (an old import, say) go in
// `undated`, so nothing is ever hidden.
export function byMonth(watches) {
  const months = new Map();
  const undated = [];
  for (const w of [...watches].sort(newestFirst)) {
    if (!w.day) {
      undated.push(w);
      continue;
    }
    const key = w.day.slice(0, 7);
    if (!months.has(key)) months.set(key, { key, ...monthWords(key), items: [], rewatches: 0 });
    const m = months.get(key);
    m.items.push(w);
    if (!w.first) m.rewatches += 1;
  }
  undated.sort((a, b) => a.movie.title.localeCompare(b.movie.title));
  return { months: [...months.values()], undated };
}

// The numbers at the top of the page.
export function diaryTotals(watches, now = Date.now()) {
  const year = String(new Date(now).getFullYear());
  const movies = new Set(watches.map((w) => w.movieId));
  return {
    watches: watches.length,
    movies: movies.size,
    rewatches: watches.filter((w) => !w.first).length,
    thisYear: watches.filter((w) => w.day.startsWith(year)).length,
    year,
    years: [...new Set(watches.filter((w) => w.day).map((w) => w.day.slice(0, 4)))].sort().reverse(),
  };
}

// ---- changes ------------------------------------------------------------------------
// Each one takes your record ({ entries, diary }) and returns the new { entries, diary },
// or { error } in plain words. They never change what they're given.
const copy = (me) => ({ entries: { ...me.entries }, diary: { ...(me.diary || {}) } });
const watched = (me, movieId) => me.entries?.[movieId]?.s === "watched";

// Your rating = the stars of the newest watch that has some (only for rewatched movies).
function synced(entries, diary, movieId) {
  const rec = diary[movieId];
  if (!rec) return entries;
  const rated = watchesOf(movieId, entries[movieId], rec).filter((w) => w.r != null);
  const r = rated.length ? rated[rated.length - 1].r : entries[movieId].r;
  return entries[movieId].r === r ? entries : { ...entries, [movieId]: { ...entries[movieId], r } };
}

function checkDay(day, today) {
  if (!isDay(day)) return "Pick a day.";
  if (day > today) return "That day hasn't happened yet.";
  return "";
}

// Change the day of a watch. id null = the first watch, otherwise that rewatch.
export function setWatchDay(me, { movieId, id = null, day }, { today }) {
  if (!watched(me, movieId)) return { error: "That movie isn't in your Watched list any more." };
  const wrong = checkDay(day, today);
  if (wrong) return { error: wrong };
  const next = copy(me);
  const rec = next.diary[movieId];
  const firstDay = dayOf(next.entries[movieId].at);
  if (id == null) {
    const earliest = rec ? rec.again.map((a) => a.d).sort()[0] : "";
    if (earliest && day > earliest) return { error: `Your first watch can't come after a rewatch (${dayWords(earliest)}).` };
    next.entries[movieId] = { ...next.entries[movieId], at: dayToMs(day) };
  } else {
    if (!rec?.again.some((a) => a.id === id)) return { error: "That rewatch is gone. It may have been removed on another device." };
    if (firstDay && day < firstDay) return { error: `A rewatch can't come before your first watch (${dayWords(firstDay)}).` };
    next.diary[movieId] = { ...rec, again: rec.again.map((a) => (a.id === id ? { ...a, d: day } : a)) };
  }
  next.entries = synced(next.entries, next.diary, movieId);
  return next;
}

// Log a rewatch on `day`, with stars (or null for none).
export function addRewatch(me, { movieId, day, r = null }, { today, newId }) {
  if (!watched(me, movieId)) return { error: "Mark it Watched first, then log a rewatch." };
  const wrong = checkDay(day, today);
  if (wrong) return { error: wrong };
  if (r != null && !validRating(r)) return { error: "Those stars didn't work. Try again." };
  const next = copy(me);
  const entry = next.entries[movieId];
  const firstDay = dayOf(entry.at);
  if (firstDay && day < firstDay) return { error: `A rewatch can't come before your first watch (${dayWords(firstDay)}).` };
  const rec = next.diary[movieId] || { r1: entry.r, again: [] }; // the first watch keeps the stars it has now
  if (!next.diary[movieId] && Object.keys(next.diary).length >= DIARY_MOVIES) return { error: "Your diary is full. Remove an old rewatch to make room." };
  if (rec.again.length >= AGAIN_MAX) return { error: `That's ${AGAIN_MAX} rewatches of one movie, the most the diary holds.` };
  next.diary[movieId] = { ...rec, again: [...rec.again, { id: newId, d: day, r }] };
  next.entries = synced(next.entries, next.diary, movieId);
  return next;
}

// Stars for one watch of a rewatched movie. id null = the first watch.
export function setWatchStars(me, { movieId, id = null, r }) {
  if (!watched(me, movieId)) return { error: "That movie isn't in your Watched list any more." };
  if (r != null && !validRating(r)) return { error: "Those stars didn't work. Try again." };
  const next = copy(me);
  const rec = next.diary[movieId];
  if (!rec) { // watched once: the diary's stars ARE your rating
    next.entries[movieId] = { ...next.entries[movieId], r };
    return next;
  }
  if (id == null) next.diary[movieId] = { ...rec, r1: r };
  else if (rec.again.some((a) => a.id === id)) next.diary[movieId] = { ...rec, again: rec.again.map((a) => (a.id === id ? { ...a, r } : a)) };
  else return { error: "That rewatch is gone. It may have been removed on another device." };
  next.entries = synced(next.entries, next.diary, movieId);
  return next;
}

// Take a rewatch back out. Removing the last one gives the movie back its first watch's stars.
export function removeRewatch(me, { movieId, id }) {
  const rec = me.diary?.[movieId];
  if (!rec?.again.some((a) => a.id === id)) return { error: "That rewatch is already gone." };
  const next = copy(me);
  const again = rec.again.filter((a) => a.id !== id);
  if (again.length) {
    next.diary[movieId] = { ...rec, again };
    next.entries = synced(next.entries, next.diary, movieId);
  } else {
    delete next.diary[movieId];
    if (next.entries[movieId] && rec.r1 != null) next.entries[movieId] = { ...next.entries[movieId], r: rec.r1 };
  }
  return next;
}

// ---- keeping the diary in step with the rest of the app (store/store.js) -------------
// You rated a movie somewhere else (the movie page, a check-in...). On a rewatched movie
// that rating belongs to your newest watch. Returns the same diary when nothing changes.
export function rerate(diary, entry, movieId, r) {
  const rec = diary?.[movieId];
  if (!rec || entry?.s !== "watched") return diary;
  const list = watchesOf(movieId, entry, rec);
  const last = list[list.length - 1];
  const nextRec = last.first ? { ...rec, r1: r } : { ...rec, again: rec.again.map((a) => (a.id === last.id ? { ...a, r } : a)) };
  return { ...diary, [movieId]: nextRec };
}
// The movie left your Watched list: its rewatches go too (they'd be rewatches of nothing).
export function forget(diary, movieId) {
  if (!diary?.[movieId]) return diary;
  const next = { ...diary };
  delete next[movieId];
  return next;
}

// A short random id for a new rewatch: 8 letters and digits.
export function newRewatchId(rand = Math.random) {
  let s = "";
  for (let i = 0; i < 8; i++) s += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(rand() * 36)];
  return s;
}
