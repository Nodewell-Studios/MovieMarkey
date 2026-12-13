// The store: holds your data and everyone else's, and saves your changes.
// It doesn't know WHERE data is saved. That's the adapter's job (store/adapters/).
// v1 has two adapters: Claude's database and this browser only. Moving to our own
// website (v2) means writing one more adapter with the same functions.
//
// Every piece of data that comes back from an adapter goes through logic/validate.js.
import { validateTriggers } from "../v2/triggers.js";
import { cleanWatch } from "../v2/tmdb.js";
import { validatePerson, validateMovie, validateReview, validateRec, validateReply, validateDetails, validateNight, isSafeId, validRating, text as cleanText } from "../logic/validate.js";
import { checkNight } from "../logic/nights.js";
import { validateList, checkName, cleanName, listsOf, MAX_LISTS, MAX_MOVIES } from "../logic/lists.js";
import { checkChallenge, validateChallenge, NAME_MAX } from "../logic/challenges.js";
import { mergePending, diaryAfterPending } from "./offline.js";
import { validateReaction, kindOf, tapResult, myReaction } from "../logic/reactions.js";
import { validFeedback, validContact } from "../logic/feedback.js";
import { validProfileLook } from "../logic/profile-look.js";
import { rerate, forget, dayOf, setWatchDay, addRewatch, setWatchStars, removeRewatch, newRewatchId } from "../logic/diary.js";

// The diary's changes (logic/diary.js), by name, for store.diaryEdit().
const DIARY_EDITS = { day: setWatchDay, again: addRewatch, stars: setWatchStars, remove: removeRewatch };

const MAX_PEOPLE = 30;  // each person costs two live subscriptions; a page may hold 64
const SAVE_DELAY = 500; // ms to wait so a burst of taps becomes one save

const emptyMe = () => validatePerson({});

export function createStore(chooseAdapter) {
  const state = {
    mode: "loading", // "loading" | "shared" | "local"
    platform: "claude", // "claude" (v1, a Claude artifact) | "web" (v2, our own website)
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
    challenges: [],     // challenges I'm in or invited to (v2 only, logic/challenges.js)
    challengesOn: false, // can challenges be used here? (only once the database has them, 0013)
  };
  const listeners = new Set();
  // rev goes up with every change, so the screens can skip re-working-out things that
  // didn't change (ui/derive.js). Typing in Search changes no data, so it costs almost nothing.
  //
  // If you do this: change state somewhere without calling emit()
  // Then this happens: the screens keep showing the old data until something else changes.
  state.rev = 0;
  const emit = () => { state.rev += 1; listeners.forEach((fn) => fn(state)); copySoon(); };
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
      await retryOnce(() => adapter.saveMe(state.meId, JSON.parse(JSON.stringify(state.me))));
      adapter.clearPending?.(state.meId); // marks made offline are on the server now
      if (state.note.startsWith("A change didn't save")) state.note = "";
    } catch (e) {
      dirty = e?.code !== "invalid_argument"; // try again with the next change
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
    if (e?.code === "invalid_argument") {
      state.canWrite = false;
      state.note = state.platform === "web"
        ? "MovieMarkey isn't letting you save right now. Sign out and back in, then try again."
        : "This page isn't letting you save. Ask the owner to share it with you as an Editor.";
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
  async function loadBlocked() {
    try { state.blocked = await adapter.blockedList(); emit(); } catch { state.blocked = []; }
  }

  function canChange() {
    return state.mode !== "loading" && state.canWrite;
  }
  function changeMe(patch) {
    if (!canChange()) return false;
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

  // ---- posters (v2) ------------------------------------------------------
  let postersReady = false;   // the shared list has been read
  let posterBusy = false;
  const posterQueue = [];
  const posterAsked = new Set(); // asked this visit, so a redraw doesn't ask twice
  function takePosters({ posters = {}, tmdbIds = {} } = {}) {
    for (const [id, path] of Object.entries(posters)) if (isSafeId(id)) state.posters.set(id, path);
    for (const [id, n] of Object.entries(tmdbIds)) if (isSafeId(id) && Number.isInteger(n) && n > 0) state.tmdbIds.set(id, n);
  }
  async function askPosters(asks) {
    for (const a of asks) {
      if (posterAsked.has(a.id) || state.posters.has(a.id)) continue;
      posterAsked.add(a.id);
      posterQueue.push(a);
    }
    if (posterBusy || !postersReady || !adapter?.findPosters) return;
    posterBusy = true;
    try {
      while (posterQueue.length) {
        const batch = posterQueue.splice(0, 20).filter((a) => !state.posters.has(a.id));
        if (!batch.length) continue;
        let found;
        try { found = await adapter.findPosters(batch); } catch { break; } // try again next visit
        takePosters(found);
        emit();
      }
    } finally { posterBusy = false; }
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
        if (!dirty && !saving) state.me = validatePerson(data);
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

  return {
    state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    async start() {
      adapter = await chooseAdapter();
      state.platform = adapter.platform || "claude";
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
      // Movie notes (v2 only): what I sent, and the replies under sent movies I'm on.
      if (adapter.watchReplies && adapter.watchMySent) {
        state.canReply = true;
        adapter.watchMySent(state.meId, (rows) => {
          state.mySent = rows.map(({ id: recId, data }) => validateRec(data, `${state.meId}:${recId}`, state.meId)).filter(Boolean);
          emit();
        });
        adapter.watchReplies((rows) => {
          const by = new Map();
          for (const { id, data } of rows) {
            const r = validateReply(data, id);
            if (!r) continue;
            if (!by.has(r.recId)) by.set(r.recId, []);
            by.get(r.recId).push(r);
          }
          for (const list of by.values()) list.sort((a, b) => a.at - b.at);
          state.replies = by;
          emit();
        });
      }
      adapter.watchMovies((rows) => {
        for (const { id, data } of rows) {
          const m = validateMovie(data, id);
          if (m) state.added.set(id, m);
        }
        emit();
      });
      if (adapter.watchLists) {
        state.listsOn = true;
        adapter.watchLists((rows) => {
          state.lists = rows.map(({ id, data }) => validateList(data, id)).filter(Boolean);
          state.listsReady = true;
          emit();
        }, () => { state.listsReady = true; emit(); });
      }
      // People I blocked (v2 only). Read once; block and unblock keep it up to date.
      if (adapter.blockedList) loadBlocked();
      // Reactions (v2 only): the database hands over mine and the ones on my updates.
      if (adapter.watchReactions) {
        state.canReact = true;
        adapter.watchReactions((rows) => {
          state.reactions = rows.map(validateReaction).filter(Boolean);
          emit();
        });
      }
      if (adapter.watchNights) {
        state.nightsOn = true;
        adapter.watchNights((rows) => {
          state.nights = rows.map(({ id, data }) => validateNight(data, id)).filter(Boolean);
          emit();
        });
      }
      if (adapter.watchChallenges) {
        adapter.watchChallenges((rows) => {
          state.challengesOn = Boolean(rows);
          state.challenges = (rows || []).map(({ id, data }) => validateChallenge(data, id)).filter(Boolean);
          emit();
        });
      }
    },

    names: (ids) => (adapter ? adapter.names(ids) : Promise.resolve({})),

    // Find by name and Block (NOD-465), website only.
    // findPeople answers { ok, people, code }; code "not_ready" = migration 0018 isn't live yet.
    canBlock: () => Boolean(adapter?.block) && state.mode === "shared",
    async findPeople(q) {
      const text = String(q || "").trim().slice(0, 60);
      if (!adapter?.findPeople || text.length < 3) return { ok: true, people: [] };
      try {
        const blocked = new Set(state.blocked.map((b) => b.id));
        const people = (await adapter.findPeople(text)).filter((p) => p.id !== state.meId && !blocked.has(p.id));
        return { ok: true, people };
      } catch (e) { return { ok: false, people: [], code: e?.code || "unavailable" }; }
    },
    // Blocking also takes them off your friends list, so the next save doesn't ask again.
    async block(id) {
      if (!canChange() || !adapter?.block || !id || id === state.meId) return false;
      try { await adapter.block(id); } catch { return false; }
      state.blocked = [...state.blocked.filter((b) => b.id !== id), { id, at: Date.now() }];
      const me = state.me;
      if (me.friends.includes(id) || me.ignored.includes(id)) changeMe({ friends: me.friends.filter((x) => x !== id), ignored: me.ignored.filter((x) => x !== id) });
      emit();
      return true;
    },
    async unblock(id) {
      if (!canChange() || !adapter?.unblock) return false;
      try { await adapter.unblock(id); } catch { return false; }
      state.blocked = state.blocked.filter((b) => b.id !== id);
      emit();
      return true;
    },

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
    patchMe(patch) { return changeMe(patch); },

    async sendRec(to, movieId, note) {
      if (!canChange() || state.mode !== "shared" || !isSafeId(movieId) || !state.people.has(to)) return false;
      try {
        await retryOnce(() => adapter.sendRec(state.meId, { to, movieId, note: String(note || "").slice(0, 280), at: Date.now() }, { title: titleOf(movieId) }));
        return true;
      } catch (e) { problem(e); return false; }
    },

    // Movie notes: reply under a sent movie. `recKey` is the id the screens use
    // ("<sender>:<its own id>"); the database wants the part after the colon.
    //
    // If you do this: send a reply under a sent movie you're not on
    // Then this happens: the database refuses it, and "That didn't send" shows.
    async sendReply(recKey, words) {
      const recId = String(recKey || "").split(":").pop();
      const t = String(words || "").trim().slice(0, 280);
      if (!canChange() || state.mode !== "shared" || !adapter.sendReply || !recId || !t) return false;
      try {
        await retryOnce(() => adapter.sendReply(state.meId, { recId, text: t, at: Date.now() }));
        return true;
      } catch (e) { problem(e); return false; }
    },
    async deleteReply(replyId) {
      if (!canChange() || !adapter.deleteReply) return false;
      const mine = [...state.replies.values()].flat().find((r) => r.id === replyId && r.from === state.meId);
      if (!mine) return false;
      try {
        await retryOnce(() => adapter.deleteReply(state.meId, replyId));
        // Gone from the screen right away; the live update confirms it.
        state.replies = new Map([...state.replies].map(([k, v]) => [k, v.filter((r) => r.id !== replyId)]));
        emit();
        return true;
      } catch (e) { problem(e); return false; }
    },

    // ---- reactions (v2) ----
    // Tap an emoji on a friend's update: adds it, swaps it for another, or (same emoji
    // again) takes it away. Shown at once; put back as it was if the database says no.
    //
    // If you do this: send a refused reaction through problem()
    // Then this happens: one reaction the database turned down (say the friend just took
    // that movie off) stops the whole site saving. A reaction failing only says so itself.
    async react(owner, movieId, target, kind) {
      if (!canChange() || !state.canReact || !adapter.react || !kindOf(kind) || !["mark", "review"].includes(target)) return false;
      if (!isSafeId(movieId) || !owner || owner === state.meId || !state.people.has(owner)) return false;
      const before = state.reactions;
      const current = myReaction(before, state.meId, owner, movieId, target);
      const what = tapResult(current, kind);
      const r = { from: state.meId, to: owner, movieId, target, kind, at: Date.now() };
      const others = before.filter((x) => x !== current);
      state.reactions = what === "remove" ? others : [...others, r];
      emit();
      try {
        await retryOnce(() => (what === "remove" ? adapter.unreact(state.meId, r) : adapter.react(state.meId, r)));
        return what;
      } catch {
        state.reactions = before;
        emit();
        return false;
      }
    },

    // ---- movie nights (v2) ----
    // Plan one: a movie, a time, a note and the friends to invite. Returns "" when it's
    // saved, or what went wrong in plain words.
    async planNight({ movieId, at, note, invite }) {
      if (!canChange() || !state.nightsOn) return "Movie nights can't be saved right now.";
      if (!isSafeId(movieId)) return "That movie can't be planned.";
      const friends = (state.me.friends || []).filter((id) => state.people.get(id)?.doc.friends?.includes(state.meId));
      const list = [...new Set(invite || [])];
      const wrong = checkNight({ at, invite: list, friends });
      if (wrong) return wrong;
      const night = { id: crypto.randomUUID(), movieId, at, note: cleanText(String(note || ""), 280).trim(), invite: list };
      try {
        await retryOnce(() => adapter.planNight(state.meId, night, { title: titleOf(movieId) }));
        return "";
      } catch (e) {
        if (e?.code === "invalid_argument") return "That night couldn't be saved. Check everyone you picked is still your friend.";
        problem(e);
        return "That night didn't save. Check your connection and try again.";
      }
    },
    // Your answer to an invite: "going", "no" (can't make it) or "invited" (undecided again).
    async replyNight(nightId, reply) {
      if (!canChange() || !["going", "no", "invited"].includes(reply)) return false;
      const before = state.nights;
      // Shown straight away; put back if the save fails.
      state.nights = before.map((n) => (n.id !== nightId ? n : { ...n, invites: n.invites.map((i) => (i.person === state.meId ? { ...i, reply } : i)) }));
      emit();
      try { await retryOnce(() => adapter.replyNight(state.meId, nightId, reply)); return true; }
      catch (e) { state.nights = before; problem(e); return false; }
    },
    async cancelNight(nightId) {
      if (!canChange() || !state.nights.some((n) => n.id === nightId && n.host === state.meId)) return false;
      const before = state.nights;
      state.nights = before.filter((n) => n.id !== nightId);
      emit();
      try { await retryOnce(() => adapter.cancelNight(state.meId, nightId)); return true; }
      catch (e) { state.nights = before; problem(e); return false; }
    },
    // The night's chat: short text only, seen by the host and the people invited.
    async sayInNight(nightId, words) {
      const said = cleanText(String(words || ""), 280).trim();
      if (!canChange() || !said || !state.nights.some((n) => n.id === nightId)) return false;
      try { await retryOnce(() => adapter.sayInNight(state.meId, nightId, said)); return true; }
      catch (e) { problem(e); return false; }
    },
    async unsayInNight(nightId, commentId) {
      const night = state.nights.find((n) => n.id === nightId);
      if (!canChange() || !night?.comments.some((c) => c.id === commentId && c.person === state.meId)) return false;
      const before = state.nights;
      state.nights = before.map((n) => (n.id !== nightId ? n : { ...n, comments: n.comments.filter((c) => c.id !== commentId) }));
      emit();
      try { await retryOnce(() => adapter.unsayInNight(state.meId, commentId)); return true; }
      catch (e) { state.nights = before; problem(e); return false; }
    },

    // ---- custom lists (v2) ----
    // Each returns "" when it's saved, or what went wrong in plain words (setInList and
    // deleteList return true or false). Changes show straight away and are put back if
    // the save fails.
    async createList(name, firstMovie = "") {
      if (!canChange() || !state.listsOn || state.mode !== "shared") return { error: "Lists can't be saved right now." };
      const mine = listsOf(state.lists, state.meId);
      const wrong = checkName(name, mine);
      if (wrong) return { error: wrong };
      if (mine.length >= MAX_LISTS) return { error: `You can have up to ${MAX_LISTS} lists. Delete one to make room.` };
      const movies = isSafeId(firstMovie) ? [firstMovie] : [];
      const list = { id: crypto.randomUUID(), owner: state.meId, name: cleanName(name), at: Date.now(), movies: movies.map((id) => ({ id, at: Date.now() })) };
      const before = state.lists;
      state.lists = [...before, list];
      emit();
      try {
        await retryOnce(() => adapter.makeList(state.meId, { id: list.id, name: list.name, movies }));
        return { id: list.id, error: "" };
      } catch (e) {
        state.lists = before;
        emit();
        if (e?.code === "duplicate") return { error: `You already have a list called “${list.name}”.` };
        problem(e);
        return { error: "That list didn't save. Check your connection and try again." };
      }
    },
    async renameList(listId, name) {
      const list = state.lists.find((l) => l.id === listId && l.owner === state.meId);
      if (!canChange() || !list) return "That list can't be renamed right now.";
      const wrong = checkName(name, listsOf(state.lists, state.meId), listId);
      if (wrong) return wrong;
      const clean = cleanName(name);
      if (clean === list.name) return "";
      const before = state.lists;
      state.lists = before.map((l) => (l.id === listId ? { ...l, name: clean } : l));
      emit();
      try { await retryOnce(() => adapter.renameList(state.meId, listId, clean)); return ""; }
      catch (e) {
        state.lists = before;
        emit();
        if (e?.code === "duplicate") return `You already have a list called “${clean}”.`;
        problem(e);
        return "That name didn't save. Check your connection and try again.";
      }
    },
    async deleteList(listId) {
      if (!canChange() || !state.lists.some((l) => l.id === listId && l.owner === state.meId)) return false;
      const before = state.lists;
      state.lists = before.filter((l) => l.id !== listId);
      emit();
      try { await retryOnce(() => adapter.deleteList(state.meId, listId)); return true; }
      catch (e) { state.lists = before; problem(e); return false; }
    },
    // Put a movie on one of my lists (on = true) or take it off.
    async setInList(listId, movieId, on) {
      const list = state.lists.find((l) => l.id === listId && l.owner === state.meId);
      if (!canChange() || !list || !isSafeId(movieId)) return false;
      const has = list.movies.some((m) => m.id === movieId);
      if (has === Boolean(on)) return true;
      if (on && list.movies.length >= MAX_MOVIES) return false;
      const before = state.lists;
      state.lists = before.map((l) => (l.id !== listId ? l
        : { ...l, movies: on ? [...l.movies, { id: movieId, at: Date.now() }] : l.movies.filter((m) => m.id !== movieId) }));
      emit();
      try {
        await retryOnce(() => (on ? adapter.addToList(state.meId, listId, movieId) : adapter.removeFromList(state.meId, listId, movieId)));
        return true;
      } catch (e) { state.lists = before; problem(e); return false; }
    },
    // ---- challenges (v2) ----
    // Start one: what counts, how many, the first and last day, and which friends to
    // invite. Returns "" when it's saved, or what went wrong in plain words.
    //
    // If you do this: send a refused challenge to problem() like other saves
    // Then this happens: one refused challenge (a friend who just unfriended you) switches
    // off ALL saving for the visit, because problem() reads a refusal as "you can't write".
    async startChallenge({ kind, target, goal, start, end, name, invite }) {
      if (!canChange() || !state.challengesOn) return "Challenges can't be saved right now.";
      const friends = (state.me.friends || []).filter((id) => state.people.get(id)?.doc.friends?.includes(state.meId));
      const list = [...new Set(invite || [])];
      const cleanName = cleanText(String(name || ""), NAME_MAX).trim();
      const wrong = checkChallenge({ kind, target, goal, start, end, invite: list, friends, name: cleanName });
      if (wrong) return wrong;
      const c = { id: crypto.randomUUID(), name: cleanName, kind, target: kind === "any" ? "" : target, goal, start, end, invite: list };
      try {
        await retryOnce(() => adapter.startChallenge(state.meId, c));
        return "";
      } catch (e) {
        if (e?.code === "invalid_argument") return "That challenge couldn't be saved. Check everyone you picked is still your friend, or delete an old challenge first.";
        return "That challenge didn't save. Check your connection and try again.";
      }
    },
    async joinChallenge(challengeId) {
      if (!canChange() || !state.challenges.some((c) => c.id === challengeId)) return false;
      const before = state.challenges;
      // Shown straight away; put back if the save fails.
      state.challenges = before.map((c) => (c.id !== challengeId ? c : { ...c, members: c.members.map((m) => (m.person === state.meId ? { ...m, status: "joined" } : m)) }));
      emit();
      try { await retryOnce(() => adapter.joinChallenge(state.meId, challengeId)); return true; }
      catch { state.challenges = before; emit(); return false; }
    },
    // Saying no to an invite, or leaving one you joined. The host deletes instead.
    async leaveChallenge(challengeId) {
      if (!canChange() || !state.challenges.some((c) => c.id === challengeId && c.host !== state.meId)) return false;
      const before = state.challenges;
      state.challenges = before.filter((c) => c.id !== challengeId);
      emit();
      try { await retryOnce(() => adapter.leaveChallenge(state.meId, challengeId)); return true; }
      catch { state.challenges = before; emit(); return false; }
    },
    async deleteChallenge(challengeId) {
      if (!canChange() || !state.challenges.some((c) => c.id === challengeId && c.host === state.meId)) return false;
      const before = state.challenges;
      state.challenges = before.filter((c) => c.id !== challengeId);
      emit();
      try { await retryOnce(() => adapter.deleteChallenge(state.meId, challengeId)); return true; }
      catch { state.challenges = before; emit(); return false; }
    },
    // My count in a challenge, so people who can't see my movies (a friend's friend in the
    // same challenge) still see where I am. ui/challenges.js calls this when it changes.
    async reportChallenge(challengeId, { progress, finishedAt }) {
      const c = state.challenges.find((x) => x.id === challengeId);
      const mine = c?.members.find((m) => m.person === state.meId);
      if (!canChange() || mine?.status !== "joined" || !Number.isInteger(progress) || progress < 0) return false;
      const p = Math.min(progress, 100);
      const at = typeof finishedAt === "number" && finishedAt > 0 ? finishedAt : null;
      try { await adapter.reportChallenge(state.meId, challengeId, { progress: p, finishedAt: at }); }
      catch { return false; }
      state.challenges = state.challenges.map((x) => (x.id !== challengeId ? x : { ...x, members: x.members.map((m) => (m.person === state.meId ? { ...m, progress: p, finishedAt: at } : m)) }));
      emit();
      return true;
    },

    async addMovie(raw) {
      const movie = validateMovie(raw);
      if (!movie || !canChange()) return false;
      state.added.set(movie.id, movie);
      emit();
      try { await retryOnce(() => adapter.saveMovie(movie)); return true; } catch (e) { problem(e); return false; }
    },

    // Movie details are read once per movie, not watched live.
    async getDetails(movieId) {
      if (state.details.has(movieId)) return state.details.get(movieId);
      let found = null;
      try { found = validateDetails(await adapter.getDetails(movieId)); } catch { /* treat as missing */ }
      if (found && (found.overview || found.cast.length)) state.details.set(movieId, found);
      return state.details.get(movieId) || null;
    },
    // v2: where to watch, asked once per movie per visit and kept only in this tab's memory.
    // Resolves to the list, or null when there's nothing to show (or it couldn't be had).
    async getWatch(movieId) {
      if (state.watch.has(movieId)) return state.watch.get(movieId);
      if (!adapter?.getWatch) return null;
      let found = null;
      try { found = cleanWatch(await adapter.getWatch(movieId)); } catch { return null; } // not remembered: the next open tries again
      state.watch.set(movieId, found);
      return found;
    },
    // v2: trigger warnings, looked up only when someone asks (each lookup counts against
    // DoesTheDogDie's monthly limit). Throws { code, message } when they can't be had.
    async getTriggers(movieId) {
      if (state.triggers.has(movieId)) return state.triggers.get(movieId);
      if (!adapter.getTriggers) throw { code: "unavailable" };
      const found = validateTriggers(await adapter.getTriggers(movieId));
      if (!found) throw { code: "unavailable" };
      state.triggers.set(movieId, found);
      return found;
    },
    async saveDetails(movieId, raw) {
      const d = validateDetails(raw);
      if (!d) return;
      state.details.set(movieId, d);
      emit();
      if (state.canWrite) { try { await adapter.saveDetails(movieId, d); } catch { /* still shown */ } }
    },

    // Erases your record, reviews and sent recommendations. Friends' own records may
    // still list you as a friend; that's their data, and it means nothing once you're gone.
    async deleteMine() {
      if (!canChange()) return false;
      clearTimeout(timer);
      dirty = false;
      try {
        await retryOnce(() => adapter.deleteAllMine(state.meId));
      } catch (e) { problem(e); return false; }
      adapter.forgetCopy?.();
      state.me = emptyMe();
      state.myReviews = {};
      state.nights = [];
      state.lists = state.lists.filter((l) => l.owner !== state.meId);
      state.reactions = [];
      state.challenges = [];
      emit();
      return true;
    },

    // Everything saved about you, for "Copy my data" and the move to v2.
    // `me` and `reviews` are already in memory. The rest (your name, email and photo,
    // recommendations you sent, linked TVs...) is fetched by the adapter when you ask.
    // If that fetch fails you still get me + reviews, with couldNotRead saying what's missing.
    async exportMine() {
      const base = { exportedAt: new Date().toISOString(), me: state.me, reviews: state.myReviews };
      if (!adapter?.exportExtras || !state.meId) return base;
      try {
        return { ...base, ...(await adapter.exportExtras(state.meId)) };
      } catch {
        return { ...base, couldNotRead: ["everything except me and reviews"] };
      }
    },

    // The public profile link (NOD-443), website only. readPublic: your row or null.
    // savePublic / removePublic answer { ok, code }; code "taken" = someone has that handle.
    async readPublic() {
      if (!adapter?.readPublic || !state.meId) return null;
      return adapter.readPublic(state.meId);
    },
    async savePublic(row) {
      if (!canChange() || !adapter?.savePublic) return { ok: false, code: "unavailable" };
      try { await adapter.savePublic(state.meId, row); return { ok: true }; } catch (e) { return { ok: false, code: e?.code || "unavailable" }; }
    },
    async removePublic() {
      if (!canChange() || !adapter?.deletePublic) return { ok: false, code: "unavailable" };
      try { await adapter.deletePublic(state.meId); return { ok: true }; } catch (e) { return { ok: false, code: e?.code || "unavailable" }; }
    },

    // Your display name and picture (NOD-461), website only: the profiles table that
    // friends read your name from. Answers { ok, code }; code "invalid" = an empty name.
    canEditProfile: () => Boolean(adapter?.saveProfile) && state.platform === "web",
    async saveProfile(raw) {
      const p = validProfileLook(raw);
      if (!p) return { ok: false, code: "invalid" };
      if (!canChange() || !adapter?.saveProfile) return { ok: false, code: "unavailable" };
      try { await adapter.saveProfile(state.meId, p); return { ok: true, profile: p }; } catch (e) { return { ok: false, code: e?.code || "unavailable" }; }
    },
    // The photo from the account you signed in with (Google), so you can go back to it.
    async signInPhoto() {
      try { return (await adapter?.signInPhoto?.()) || ""; } catch { return ""; }
    },

    // Feedback for the MovieMarkey team (NOD-458), website only. Answers { ok, code }:
    // code "limit" = 5 already sent today, "invalid" = no stars picked.
    canFeedback: () => Boolean(adapter?.sendFeedback) && state.platform === "web",
    setTitles(fn) { if (typeof fn === "function") titleOf = (id) => String(fn(id) || ""); },

    // ---- phone pop-ups on this device (ui/push.js, migration 0019) ----
    async pushKey() {
      if (state.mode !== "shared" || !adapter?.pushKey) return null;
      return adapter.pushKey();
    },
    async savePushDevice(sub) {
      if (!canChange() || state.mode !== "shared" || !adapter?.savePushDevice) return false;
      try { await adapter.savePushDevice(state.meId, sub); return true; } catch { return false; }
    },
    async forgetPushDevice(endpoint) {
      if (!state.meId || !adapter?.forgetPushDevice) return;
      try { await adapter.forgetPushDevice(state.meId, endpoint); } catch { /* gone already, or offline: the server drops dead devices itself */ }
    },

    async sendFeedback(raw) {
      const fb = validFeedback(raw);
      if (!fb) return { ok: false, code: "invalid" };
      if (!canChange() || !adapter?.sendFeedback || !state.meId) return { ok: false, code: "unavailable" };
      try { await adapter.sendFeedback(state.meId, fb); return { ok: true }; } catch (e) { return { ok: false, code: e?.code === "limit" ? "limit" : "unavailable" }; }
    },

    // Contact us (NOD-468): a bug, suggestion or question for the team. Same answers as sendFeedback.
    canContact: () => Boolean(adapter?.sendContact) && state.platform === "web",
    async sendContact(raw) {
      const c = validContact(raw);
      if (!c) return { ok: false, code: "invalid" };
      if (!canChange() || !adapter?.sendContact || !state.meId) return { ok: false, code: "unavailable" };
      try { await adapter.sendContact(state.meId, c); return { ok: true }; } catch (e) { return { ok: false, code: e?.code === "limit" ? "limit" : "unavailable" }; }
    },

    // Import from Letterboxd (logic/letterboxd.js made the plan; this saves it).
    // The movies are one save. Reviews are saved one at a time, so `onProgress(done, total)`
    // lets the screen show how far along it is. Returns how many reviews were saved and
    // which movies they were for (so Undo can take exactly those back).
    //
    // If you do this: stop at the first review that fails and say nothing
    // Then this happens: the screen says "done" with half the reviews missing. So it stops,
    // and tells the caller how many made it.
    async importReviews(list, onProgress = () => {}) {
      if (!canChange()) return { ok: false, saved: [] };
      const saved = [];
      let ok = true;
      for (const { movieId, review: raw } of list) {
        const review = validateReview(raw);
        if (!isSafeId(movieId) || !review || state.myReviews[movieId] || state.me.entries[movieId]?.s !== "watched") { onProgress(saved.length, list.length); continue; }
        pendingReviews[movieId] = review;
        try { await retryOnce(() => adapter.saveReview(state.meId, movieId, review)); }
        catch (e) { delete pendingReviews[movieId]; problem(e); ok = false; break; }
        state.myReviews = { ...state.myReviews, [movieId]: review };
        delete pendingReviews[movieId];
        saved.push(movieId);
        onProgress(saved.length, list.length);
      }
      emit();
      return { ok, saved };
    },

    // v2: real movie posters, shared by everyone.
    // loadPosters() reads every poster anyone has looked up, once, when the page opens.
    // askPosters() is called with the movies just drawn on screen that have none yet: the
    // server looks those up on TMDB (20 at a time) and saves them, so the first person to
    // see a movie fetches its poster and everyone after gets it straight from the table.
    async loadPosters() {
      if (!adapter?.getPosters) return false;
      try {
        takePosters(await adapter.getPosters());
      } catch { return false; }
      postersReady = true;
      emit();
      if (posterQueue.length) askPosters([]);
      return true;
    },
    askPosters: (asks) => askPosters(asks),

    // Back online after a save failed: try it again now instead of waiting for the next tap.
    retrySave() { if (dirty) scheduleSave(); },
    clearNote() { state.note = ""; emit(); },
  };
}
