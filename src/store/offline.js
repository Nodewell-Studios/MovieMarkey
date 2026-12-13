// Offline mode (v2 website): a copy of your movies kept on this device, so the installed
// app still opens with no internet and shows your Library and Want to watch.
//
// How it works, in three parts:
//   1. While you're online, the store hands every change to keepCopy(), which saves your
//      record, your reviews, the movies you've added and their posters here (one key).
//   2. Open MovieMarkey with no internet and connect-v2.js uses createOfflineAdapter():
//      the app runs from that copy. Marks you make (Want to watch, Watched, a rating) are
//      saved here as "pending".
//   3. Back online, the page reloads; once your real record has loaded, the store lays the
//      pending marks on top of it (mergePending) and saves them. Then they're cleared.
//
// Only Marks wait for the internet. Reviews, sending movies and movie nights need it, and
// the app says so instead of pretending they saved.
//
// If you do this: keep the copy after signing out
// Then this happens: the next person on this device opens the app offline and sees your
// movies. Signing out and deleting your data both call forgetCopy().
import { rerate, forget } from "../logic/diary.js";

export const COPY_KEY = "moviemarkey:offline";
const VERSION = 1;

function box() {
  try { return window.localStorage; } catch { return null; } // blocked: offline mode just isn't there
}

export function readCopy(storage = box()) {
  try {
    const c = JSON.parse(storage?.getItem(COPY_KEY) || "null");
    return c && c.v === VERSION && typeof c.meId === "string" && c.me && typeof c.me === "object" ? c : null;
  } catch { return null; }
}

function writeCopy(c, storage = box()) {
  try { storage?.setItem(COPY_KEY, JSON.stringify({ ...c, v: VERSION })); return true; } catch { return false; } // full or blocked
}

export function forgetCopy(storage = box()) {
  try { storage?.removeItem(COPY_KEY); } catch { /* nothing kept */ }
}

// The marks that changed between two sets of entries: { movieId: entry, or null when removed }.
export function diffEntries(before = {}, after = {}) {
  const out = {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (JSON.stringify(before[id] ?? null) !== JSON.stringify(after[id] ?? null)) out[id] = after[id] ?? null;
  }
  return out;
}

// Your entries with the offline marks laid on top. A mark made offline wins over the
// saved one for that movie; every other movie is left as the server has it.
export function mergePending(entries = {}, pending = {}) {
  const out = { ...entries };
  for (const [id, e] of Object.entries(pending)) {
    if (e) out[id] = e; else delete out[id];
  }
  return out;
}

// Your diary (rewatches) after the offline marks are laid on top. Offline keeps marks
// only, so the diary's own rules are applied here, when the marks reach the server:
//   a movie that left Watched offline   its rewatches go too
//   new stars on a rewatched movie      they belong to your newest watch
// `before` is your entries as the server had them. Returns the same diary when nothing changes.
//
// If you do this: merge the marks and leave the diary alone
// Then this happens: rate a rewatched movie on a plane, and back online the movie page
// shows the new stars while the diary's newest watch still shows the old ones.
export function diaryAfterPending(diary, before = {}, pending = {}) {
  let out = diary;
  for (const [id, e] of Object.entries(pending)) {
    if (!out?.[id]) continue;
    if (e?.s !== "watched") out = forget(out, id);
    else if (before[id]?.s === "watched" && before[id].r !== e.r) out = rerate(out, e, id, e.r);
  }
  return out;
}

// What the copy holds, from the store's state. Only movies in your own entries are kept
// (added movies and posters), so it stays small.
export function snapshot(state, pending = {}) {
  const ids = Object.keys(state.me?.entries || {});
  const added = ids.map((id) => state.added.get(id)).filter(Boolean);
  const posters = {};
  for (const id of ids) if (state.posters.get(id)) posters[id] = state.posters.get(id);
  return { meId: state.meId, me: state.me, reviews: state.myReviews, added, posters, pending, at: Date.now() };
}

// Saves the copy. Called after changes while you're online; `pending` is kept until a
// save to the server has gone through (see clearPending).
export function keepCopy(state, storage = box()) {
  if (!state?.meId) return false;
  const old = readCopy(storage);
  const pending = old?.meId === state.meId ? old.pending || {} : {};
  return writeCopy(snapshot(state, pending), storage);
}

// The offline marks for this person, or {} when there are none.
export function pendingFor(meId, storage = box()) {
  const c = readCopy(storage);
  return c?.meId === meId ? c.pending || {} : {};
}

export function clearPending(meId, storage = box()) {
  const c = readCopy(storage);
  if (c?.meId === meId && Object.keys(c.pending || {}).length) writeCopy({ ...c, pending: {} }, storage);
}

const offlineNow = () => ({ code: "unavailable", message: "offline" });

// An adapter (same functions as supabase.js) that reads and writes only the copy.
// kind "offline": the screens treat it like "signed in, but nothing live".
export function createOfflineAdapter(copy, storage = box()) {
  // Marks are measured against your entries as they were when the app opened (which
  // already include marks from an earlier offline visit, still pending in startPending).
  const original = copy.me.entries || {};
  const startPending = copy.pending || {};
  return {
    kind: "offline",
    platform: "web",
    async connect() { return { meId: copy.meId, canWrite: true, note: "" }; },
    watchPeople(cb) {
      queueMicrotask(() => cb([{ id: copy.meId, data: { ...copy.me, joinedAt: copy.me.joinedAt || 1 } }], { confirmed: true }));
    },
    watchReviews(id, cb) {
      if (id !== copy.meId) return;
      const reviews = copy.reviews || {};
      queueMicrotask(() => cb(Object.entries(reviews).map(([movieId, data]) => ({ id: movieId, data }))));
    },
    watchSentTo() {},
    watchMovies(cb) {
      queueMicrotask(() => cb((copy.added || []).map((m) => ({ id: m?.id, data: m }))));
    },
    // A change while offline: only the marks are remembered, to send later.
    async saveMe(_id, doc) {
      const c = readCopy(storage) || copy;
      const pending = { ...startPending, ...diffEntries(original, doc.entries) };
      if (!writeCopy({ ...c, me: { ...c.me, entries: doc.entries }, pending }, storage)) throw { code: "quota_exceeded" };
    },
    async saveReview() { throw offlineNow(); },
    async sendRec() { throw offlineNow(); },
    async saveMovie() { throw offlineNow(); },
    async getDetails() { return null; },
    async saveDetails() {},
    async getPosters() { return { posters: copy.posters || {}, tmdbIds: {} }; },
    async names() { return {}; },
    async deleteAllMine() { throw offlineNow(); },
  };
}

// The service worker (site/sw.js, stamped with a version by build.mjs) keeps the page
// itself and posters you've seen, so there is something to open with no internet.
// Website only: v1 runs inside Claude, where there's no service worker to register.
//
// If you do this: register sw.js from a page served over plain http (not localhost)
// Then this happens: the browser refuses it, and nothing else changes.
export function registerOffline(isWebsite) {
  if (!isWebsite) return;
  try {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("sw.js").catch(() => {}); // no offline mode, the site still works
  } catch { /* old browser */ }
}
