// Your marks, ratings and diary: the changes to your own record. Each returns false (or,
// for the diary, what went wrong in plain words) when it can't be made.
import { isSafeId, validRating } from "../logic/validate.js";
import { wordProblem } from "../logic/words.js";
import { rerate, forget, dayOf, setWatchDay, addRewatch, setWatchStars, removeRewatch, newRewatchId } from "../logic/diary.js";

// The diary's changes (logic/diary.js), by name, for store.diaryEdit().
const DIARY_EDITS = { day: setWatchDay, again: addRewatch, stars: setWatchStars, remove: removeRewatch };

export function markMethods(core) {
  const { state, canChange, changeMe, saveMyReview } = core;
  return {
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
  };
}
