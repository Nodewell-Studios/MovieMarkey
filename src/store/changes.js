// Saving only what changed (NOD-488, migration 0029).
//
// Your record holds every movie you've marked: about 480 KB for a 5,000-movie library.
// Sending all of it on every tap was slow, used up the free plan's data, and let two
// devices wipe each other's marks: a phone that was offline sent its OLD copy of the whole
// record, so a movie marked on the laptop in the meantime vanished.
//
// So the store works out what changed since the copy the server last had, and sends only
// that, as a "patch":
//   entries: { movieId: entry, or null to take it off }   one line per movie
//   diary:   { movieId: rewatches, or null }               same, for the diary
//   set:     { field: new value }                          any other field, whole (small ones)
// The database function public.patch_me lays it on top of what's saved.
//
// If you do this: send the whole record again (or diff against something other than the
// copy this device last saved or loaded)
// Then this happens: the two-device wipe is back. Mark A on the laptop, B on an offline
// phone, reconnect the phone: A is gone.
import { diffEntries } from "./offline.js";

// Fields that never go in `set`: entries and diary go movie by movie, friends live in
// the friendships table (the adapter turns the list into requests).
const BY_MOVIE = ["entries", "diary"];
const NOT_SET = new Set([...BY_MOVIE, "friends"]);

// What changed from `before` (what the server has) to `after` (what you have now).
// null when nothing did.
export function changesBetween(before = {}, after = {}) {
  const out = {};
  for (const key of BY_MOVIE) {
    const d = diffEntries(before?.[key] || {}, after?.[key] || {});
    if (Object.keys(d).length) out[key] = d;
  }
  const set = {};
  for (const key of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (NOT_SET.has(key) || !(key in (after || {}))) continue;
    if (JSON.stringify(before?.[key]) !== JSON.stringify(after[key])) set[key] = after[key];
  }
  if (Object.keys(set).length) out.set = set;
  return Object.keys(out).length ? out : null;
}

// What patch_me does, in JavaScript (for the tests and pretend databases).
export function applyChanges(doc = {}, changes = null) {
  if (!changes) return doc;
  const out = { ...doc, ...(changes.set || {}) };
  for (const key of BY_MOVIE) {
    if (!changes[key]) continue;
    const next = { ...(doc[key] || {}) };
    for (const [id, v] of Object.entries(changes[key])) {
      if (v === null) delete next[id];
      else next[id] = v;
    }
    out[key] = next;
  }
  return out;
}
