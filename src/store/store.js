// The store: holds your data and everyone else's, and saves your changes.
// It doesn't know WHERE data is saved. That's the adapter's job (store/adapters/supabase.js
// on the website; tests hand in a pretend one). Here: your own record, reviews and friends'
// data. The rest is in method groups beside it: social.js, list-saves.js, movie-info.js,
// account.js, posters.js, and live.js for what arrives live.
//
// Every piece of data that comes back from an adapter goes through logic/validate.js.
import { validatePerson, validateReview, validateRec, isSafeId, validRating, MAX_ENTRIES } from "../logic/validate.js";
import { mergePending, diaryAfterPending } from "./offline.js";
import { changesBetween } from "./changes.js";
import { WORDS_MSG, wordProblem } from "../logic/words.js";
import { rerate, forget, dayOf, setWatchDay, addRewatch, setWatchStars, removeRewatch, newRewatchId } from "../logic/diary.js";
import { socialMethods } from "./social.js";
import { listMethods } from "./list-saves.js";
import { movieInfoMethods } from "./movie-info.js";
import { accountMethods } from "./account.js";
import { createPosters } from "./posters.js";
import { watchLive } from "./live.js";

// The diary's changes (logic/diary.js), by name, for store.diaryEdit().
const DIARY_EDITS = { day: setWatchDay, again: addRewatch, stars: setWatchStars, remove: removeRewatch };

import { MAX_PEOPLE } from "../logic/friends.js"; // people whose reviews this page reads (two live subscriptions each)
const SAVE_DELAY = 500; // ms to wait so a burst of taps becomes one save

const emptyMe = () => validatePerson({});

export function createStore(chooseAdapter) {
  const state = {
    mode: "loading", // "loading" | "shared" (signed in) | "offline" (the copy on this device, store/offline.js)
    note: "",        // a problem to show the person, if any
    meId: null,
    canWrite: true,
    me: emptyMe(),
    myReviews: {},
    people: new Map(),  // friendId -> { doc, reviews: {}, sentToMe: [] }
    mySent: [],         // movies I sent to friends (v2 only; for movie notes)
    replies: new Map(), // sent movie's own id -> replies under it, oldest first (v2 only)
    canReply: false,    // movie notes work here (v2 website only)
    added: new Map(),   // movieId -> movie someone added
    details: new Map(), // movieId -> { overview, cast, tags }
    triggers: new Map(), // movieId -> { found, dtddId, topics } (v2, read when asked for)
    watch: new Map(), // movieId -> { link, stream, free, buy } or null: where to watch, this visit only (v2)
    posters: new Map(), // movieId -> TMDB poster path, or null when TMDB has none (v2 only)
    tmdbIds: new Map(), // movieId -> its TMDB number, for the link on its card (v2 only)
    nights: [],         // movie nights I host or am invited to (v2 only)
    nightsOn: false,    // can movie nights be planned here? (only where the database has them)
    lists: [],          // custom lists: mine and my friends' (v2 only, logic/lists.js)
    listsOn: false,     // can lists be made here? (only where the database has them)
    listsReady: false,  // have the lists arrived yet? (so a list page can say "loading")
    reactions: [],      // 🍿😂😱 I left on friends' updates, and ones left on mine (v2 only)
    canReact: false,    // reactions work here (v2 website only)
    blocked: [],        // people you blocked: [{ id, at }] (v2 website only, NOD-465)
    originalNo: null,   // my place among the first 100 members, 1..100 (v2 only; Certified Original)
  };
  const listeners = new Set();
  // rev goes up with every change, so the screens can skip re-working-out things that
  // didn't change (ui/derive.js). Typing in Search changes no data, so it costs almost nothing.
  //
  // If you do this: change state somewhere without calling emit()
  // Then this happens: the screens keep showing the old data until something else changes.
  state.rev = 0;
  const emit = () => { state.rev += 1; listeners.forEach((fn) => fn(state)); copySoon(); };
  // Posters arriving change only pictures, not your taste or picks: the screens redraw but
  // keep everything they worked out (rev stays). posterRev counts these instead.
  //
  // If you do this: call emit() when posters arrive
  // Then this happens: every 20 posters looked up while scrolling re-ran the For You maths
  // over ~10,000 movies; on an iPhone 8 that froze the page for about a second each time.
  state.posterRev = 0;
  const emitPosters = () => { state.posterRev += 1; listeners.forEach((fn) => fn(state)); copySoon(); };
  let adapter = null;
  // A movie's name for phone pop-ups ("Sam sent you Heat"). The page sets it (setTitles);
  // the store itself doesn't hold the catalog.
  let titleOf = () => "";

  // ---- offline copy (v2 website, store/offline.js) ---------------------------
  // A second after things settle, your movies are copied to this device so the app can
  // open with no internet. Only the website's adapter has keepCopy; v1 never copies.
  let copyTimer = null;
  function copySoon() {
    if (!adapter?.keepCopy || state.mode !== "shared") return;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => adapter.keepCopy(state), 1000);
  }

  // ---- saving my record: one write at a time, coalesced --------------------
  let dirty = false;
  let saving = false;
  let timer = null;
  // The copy of my record the server is known to have: the last one loaded while nothing
  // was waiting to save, or the last one saved. Each save sends only what changed since
  // it (store/changes.js), so marks made on another device in the meantime survive.
  //
  // If you do this: work out the changes against the copy that just arrived from the
  // server while a save was waiting
  // Then this happens: the other device's new marks look like things you took off, and
  // the save deletes them.
  let serverMe = null;
  function scheduleSave() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(save, SAVE_DELAY);
  }
  async function save() {
    if (saving || !dirty) return;
    saving = true;
    dirty = false;
    try {
      const doc = JSON.parse(JSON.stringify(state.me));
      // null = the server's copy isn't known (a brand-new record): the whole record goes.
      const changes = serverMe ? changesBetween(serverMe, doc) : null;
      await retryOnce(() => adapter.saveMe(state.meId, doc, changes));
      serverMe = doc;
      adapter.clearPending?.(state.meId); // marks made offline are on the server now
      if (state.note.startsWith("A change didn't save")) state.note = "";
    } catch (e) {
      dirty = e?.code !== "invalid_argument" && e?.code !== "words"; // try again with the next change
      problem(e);
    } finally {
      saving = false;
    }
    if (dirty) scheduleSave();
  }
  async function retryOnce(fn) {
    try { return await fn(); } catch (e) {
      if (e?.code !== "unavailable") throw e;
      await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
      return fn();
    }
  }
  function problem(e) {
    if (e?.code === "words") {
      state.note = WORDS_MSG; // the database refused a blocked word (NOD-497); everything else still saves
    } else if (e?.code === "invalid_argument") {
      state.canWrite = false;
      state.note = "MovieMarkey isn't letting you save right now. Sign out and back in, then try again.";
    } else if (state.mode === "offline") {
      state.note = "You're offline, so that needs the internet. Marks still save, and send when you're back.";
    } else if (e?.code === "quota_exceeded") {
      state.note = "The site's storage is full, so that change wasn't saved.";
    } else {
      state.note = "A change didn't save. Check your connection. It will try again with your next change.";
    }
    emit();
  }

  // Changes are refused while loading (they'd be overwritten by the saved copy)
  // and when this person can't write.
  function canChange() {
    return state.mode !== "loading" && state.canWrite;
  }
  function changeMe(patch) {
    if (!canChange() || Object.keys(patch.entries || {}).length > MAX_ENTRIES) return false; // full Library: ui/refused.js says so
    state.me = { ...state.me, ...patch };
    scheduleSave();
    emit();
    return true;
  }

  // ---- reading everyone's data ------------------------------------------
  const watching = new Set();
  function person(id) {
    if (!state.people.has(id)) state.people.set(id, { doc: emptyMe(), reviews: {}, sentToMe: [] });
    return state.people.get(id);
  }
  function watchPerson(id) {
    if (watching.has(id) || watching.size >= MAX_PEOPLE) return;
    watching.add(id);
    const isMe = id === state.meId;
    adapter.watchReviews(id, (rows) => {
      const reviews = {};
      for (const { id: movieId, data } of rows) {
        const r = isSafeId(movieId) && validateReview(data);
        if (r) reviews[movieId] = r;
      }
      if (isMe) state.myReviews = { ...reviews, ...pendingReviews };
      else person(id).reviews = reviews;
      emit();
    });
    if (!isMe) {
      adapter.watchSentTo(id, state.meId, (rows) => {
        person(id).sentToMe = rows
          .map(({ id: recId, data }) => validateRec(data, `${id}:${recId}`, id))
          .filter((r) => r && r.to === state.meId);
        emit();
      });
    }
  }
  const pendingReviews = {};
  // Saves my review of a movie; empty text deletes it.
  async function saveMyReview(movieId, text) {
    if (!canChange() || !isSafeId(movieId)) return false;
    const review = validateReview({ text, at: Date.now() });
    const next = { ...state.myReviews };
    if (review) next[movieId] = review; else delete next[movieId];
    state.myReviews = next;
    pendingReviews[movieId] = review || undefined;
    emit();
    try {
      await retryOnce(() => adapter.saveReview(state.meId, movieId, review));
      return true;
    } catch (e) { problem(e); return false; }
    finally { delete pendingReviews[movieId]; }
  }

  function onPeople(rows, { confirmed }) {
    let iExist = false;
    // Your own reviews are read first, before anyone else's.
    //
    // If you do this: read them last (they used to be, after the loop below)
    // Then this happens: with more than MAX_PEOPLE people on the page every slot is taken
    // before your turn, and your own reviews never load.
    if (state.meId) watchPerson(state.meId);
    for (const { id, data } of rows) {
      if (!isSafeId(id)) continue;
      if (id === state.meId) {
        iExist = true;
        if (!dirty && !saving) { state.me = validatePerson(data); serverMe = state.me; }
      } else {
        person(id).doc = validatePerson(data);
      }
      watchPerson(id);
    }
    // Every confirmed read is the whole list. Someone who isn't in it any more (they
    // removed or blocked you, or deleted their account) is emptied out here.
    //
    // If you do this: only ever add and update people, never take one away
    // Then this happens: their old record stays until you reload, still saying "I added
    // you", so someone who just removed you shows up as a brand-new friend request.
    if (confirmed) {
      const here = new Set(rows.map((r) => r.id));
      for (const [id, p] of state.people) if (!here.has(id) && p.doc.joinedAt) p.doc = emptyMe();
    }
    if (state.mode === "loading") {
      state.mode = adapter.kind;
      // Marks made while offline go on top of the record that just loaded, then save.
      const pending = adapter.pendingFor?.(state.meId) || {};
      if (iExist && Object.keys(pending).length) {
        // The diary follows along: offline only keeps marks, so a rating changed offline on
        // a rewatched movie would otherwise disagree with the diary's newest watch.
        state.me = { ...state.me, entries: mergePending(state.me.entries, pending), diary: diaryAfterPending(state.me.diary, state.me.entries, pending) };
        scheduleSave();
      }
      if (!iExist && state.canWrite && adapter.kind === "shared") {
        state.me = { ...state.me, joinedAt: Date.now() }; // join, so friends can see you
        scheduleSave();
      }
    }
    if (confirmed && state.note.startsWith("Can't reach")) state.note = "";
    emit();
  }

  // What the method groups in the other files share. adapter is read each time it's used,
  // because start() only sets it once the page knows where data is saved.
  //
  // If you do this: write `adapter: adapter` here instead of the getter
  // Then this happens: every group keeps the null from before start(), and nothing saves.
  const core = {
    state, emit, emitPosters, problem, retryOnce, canChange, changeMe, pendingReviews,
    get adapter() { return adapter; },
    titleOf: (id) => titleOf(id),
  };
  const posters = createPosters(core);
  core.takePosters = posters.take;

  return {
    state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    async start() {
      adapter = await chooseAdapter();
      const who = await adapter.connect();
      state.meId = who.meId;
      state.canWrite = who.canWrite;
      if (who.note) state.note = who.note;
      const slow = setTimeout(() => {
        if (state.mode === "loading") { state.note = "Can't reach your saved movies yet. Still trying."; emit(); }
      }, 10000);
      // Certified Original: asked once. If it can't be reached, you simply don't have it yet.
      adapter.originalNumber?.().then((n) => { if (n && n !== state.originalNo) { state.originalNo = n; emit(); } }, () => {});
      adapter.watchPeople((rows, meta) => { if (meta.confirmed) clearTimeout(slow); onPeople(rows, meta); }, () => {
        clearTimeout(slow);
        state.note = "Saved movies couldn't load. Reload the page to try again.";
        emit();
      });
      watchLive(core); // everything else that arrives live (store/live.js)
    },

    names: (ids) => (adapter ? adapter.names(ids) : Promise.resolve({})),
    setTitles(fn) { if (typeof fn === "function") titleOf = (id) => String(fn(id) || ""); },

    // Each change returns false if it couldn't be made (still loading, or read-only).
    setStatus(movieId, s) {
      if (!isSafeId(movieId) || (s && s !== "watched" && s !== "want")) return false;
      const entries = { ...state.me.entries };
      const old = entries[movieId];
      // Already on that list: nothing changes, and it keeps the day it went on.
      //
      // If you do this: save it again with today's date
      // Then this happens: pressing "Mark it" on a movie a friend sent, when you'd Marked it
      // weeks ago, tells your friends you Marked it just now and restarts "Did you watch it?".
      if (s && old?.s === s) return canChange();
      if (!s) delete entries[movieId];
      else entries[movieId] = { s, r: s === "watched" ? old?.r ?? null : null, at: Date.now() };
      if (s === "watched" && (old?.s === "want" || old?.l)) entries[movieId].l = true;
      const diary = s === "watched" ? state.me.diary : forget(state.me.diary, movieId); // no longer watched: no rewatches either
      if (!changeMe(diary === state.me.diary ? { entries } : { entries, diary })) return false;
      // No longer watched: your review goes too, as the "Confirm remove" box says it will.
      //
      // If you do this: only take the movie off the list (it used to)
      // Then this happens: the review stays saved with nothing on the site showing it, and
      // pops back up if you ever mark the movie Watched again. Offline it can't be deleted
      // (reviews need the internet), so there it is left alone.
      if (old?.s === "watched" && s !== "watched" && state.myReviews[movieId] && state.mode !== "offline") saveMyReview(movieId, "");
      return true;
    },

    setRating(movieId, r) {
      if (!isSafeId(movieId) || (r !== null && !validRating(r))) return false;
      const entries = { ...state.me.entries };
      const old = entries[movieId];
      entries[movieId] = { s: "watched", r, at: old?.s === "watched" ? old.at : Date.now() };
      if (old?.s === "want" || old?.l) entries[movieId].l = true;
      // A rewatched movie: the new rating is your newest watch's stars (logic/diary.js).
      const diary = rerate(state.me.diary, entries[movieId], movieId, r);
      return changeMe(diary === state.me.diary ? { entries } : { entries, diary });
    },

    // The diary (logic/diary.js): change a watch's day or stars, log or remove a rewatch.
    // Returns "" when it's done, or what went wrong in plain words for the form to show.
    //
    // If you do this: allow diary changes in offline mode
    // Then this happens: they look saved, but the offline copy only keeps marks (store/offline.js),
    // so the rewatch is gone when the internet comes back.
    diaryEdit(kind, args) {
      if (state.mode === "offline") return "You're offline. Diary changes need the internet.";
      if (!canChange()) return state.mode === "loading" ? "Still loading your movies. Try again in a moment." : "Changes can't be saved right now.";
      const edit = DIARY_EDITS[kind];
      const out = edit?.(state.me, args || {}, { today: dayOf(Date.now()), newId: newRewatchId() });
      if (!out) return "That didn't work. Try again.";
      if (out.error) return out.error;
      changeMe({ entries: out.entries, diary: out.diary });
      return "";
    },

    setReview: (movieId, text) => saveMyReview(movieId, text),

    setSeen(recId, value) { return changeMe({ seen: { ...state.me.seen, [recId]: value } }); },
    patchMe(patch) {
      // A Taste tagline or bio with a blocked word (NOD-497) is never kept: the database would
      // refuse every save of your record after it, marks included.
      const pr = patch?.profile;
      if (pr && (wordProblem(pr.tagline, true) || wordProblem(pr.bio))) return false;
      return changeMe(patch);
    },

    ...socialMethods(core),
    ...listMethods(core),
    ...movieInfoMethods(core),
    ...accountMethods(core),

    loadPosters: (builtIn) => posters.load(builtIn),
    askPosters: (asks) => posters.ask(asks),

    // Back online after a save failed: try it again now instead of waiting for the next tap.
    retrySave() { if (dirty) scheduleSave(); },
    clearNote() { state.note = ""; emit(); },
  };
}
