// The store: holds your data and everyone else's, and saves your changes.
// It doesn't know WHERE data is saved. That's the adapter's job (store/adapters/supabase.js
// on the website; tests hand in a pretend one). Here: saving your own record, and taking in
// everyone's. The rest is in method groups beside it: marks.js, reviews.js, social.js,
// list-saves.js, movie-info.js, account.js, posters.js, and live.js for start-up.
//
// Every piece of data that comes back from an adapter goes through logic/validate.js.
import { validatePerson, isSafeId, MAX_ENTRIES } from "../logic/validate.js";
import { mergePending, diaryAfterPending } from "./offline.js";
import { changesBetween } from "./changes.js";
import { WORDS_MSG } from "../logic/words.js";
import { fullSays } from "../logic/limits.js";
import { socialMethods } from "./social.js";
import { listMethods } from "./list-saves.js";
import { movieInfoMethods } from "./movie-info.js";
import { accountMethods } from "./account.js";
import { createPosters } from "./posters.js";
import { connectAndWatch } from "./live.js";
import { markMethods } from "./marks.js";
import { createReviews, emptyMe } from "./reviews.js";

const SAVE_DELAY = 500; // ms to wait so a burst of taps becomes one save

// Everything the store holds, as it is before anything has loaded.
function newState() {
  return {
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
  linkAfterBlock: null, // after a block: your public link's new name, null (link off) or false (NOD-539)
  originalNo: null,   // my place among the first 100 members, 1..100 (v2 only; Certified Original)
  };
}

// A save that failed because the internet blinked is tried once more, a moment later.
async function retryOnce(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e?.code !== "unavailable") throw e;
    await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
    return fn();
  }
}

// What the note at the top says after a change couldn't be saved.
function noteFor(state, e) {
  if (e?.code === "words") {
    state.note = WORDS_MSG; // the database refused a blocked word (NOD-497); everything else still saves
  } else if (e?.code === "full") {
    state.note = fullSays(e.table); // a table's most per person (migration 0023); everything else still saves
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
}

// ---- offline copy (v2 website, store/offline.js) ---------------------------
// A second after things settle, your movies are copied to this device so the app can
// open with no internet. Only the website's adapter has keepCopy; v1 never copies.
function copier(state, adapterNow) {
  let copyTimer = null;
  return function copySoon() {
    const adapter = adapterNow();
    if (!adapter?.keepCopy || state.mode !== "shared") return;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => adapter.keepCopy(state), 1000);
  };
}

// Someone not in a confirmed read any more is emptied out (see onPeople in createStore).
function emptyGone(state, rows) {
  const here = new Set(rows.map((r) => r.id));
  for (const [id, p] of state.people) if (!here.has(id) && p.doc.joinedAt) p.doc = emptyMe();
}

// The first read after loading: the page now knows where data is saved. Answers true when
// your record changed and needs saving.
function firstLoad(state, adapter, iExist) {
  let changed = false;
  state.mode = adapter.kind;
  // Marks made while offline go on top of the record that just loaded, then save.
  const pending = adapter.pendingFor?.(state.meId) || {};
  if (iExist && Object.keys(pending).length) {
    // The diary follows along: offline only keeps marks, so a rating changed offline on
    // a rewatched movie would otherwise disagree with the diary's newest watch.
    state.me = { ...state.me, entries: mergePending(state.me.entries, pending), diary: diaryAfterPending(state.me.diary, state.me.entries, pending) };
    changed = true;
  }
  if (!iExist && state.canWrite && adapter.kind === "shared") {
    state.me = { ...state.me, joinedAt: Date.now() }; // join, so friends can see you
    changed = true;
  }
  return changed;
}

export function createStore(chooseAdapter) {
  const state = newState();
  const listeners = new Set();
  // rev goes up with every change, so the screens can skip re-working-out things that
  // didn't change (ui/derive.js). Typing in Search changes no data, so it costs almost nothing.
  //
  // If you do this: change state somewhere without calling emit()
  // Then this happens: the screens keep showing the old data until something else changes.
  state.rev = 0;
  const emit = () => {
    state.rev += 1;
    listeners.forEach((fn) => fn(state));
    copySoon();
  };
  // Posters arriving change only pictures, not your taste or picks: the screens redraw but
  // keep everything they worked out (rev stays). posterRev counts these instead.
  //
  // If you do this: call emit() when posters arrive
  // Then this happens: every 20 posters looked up while scrolling re-ran the For You maths
  // over ~10,000 movies; on an iPhone 8 that froze the page for about a second each time.
  state.posterRev = 0;
  const emitPosters = () => {
    state.posterRev += 1;
    listeners.forEach((fn) => fn(state));
    copySoon();
  };
  let adapter = null;
  // A movie's name for phone pop-ups ("Sam sent you Heat"). The page sets it (setTitles);
  // the store itself doesn't hold the catalog.
  let titleOf = () => "";

  const copySoon = copier(state, () => adapter);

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
  function problem(e) {
    noteFor(state, e);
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

  // What the method groups in the other files share. adapter is read each time it's used,
  // because start() only sets it once the page knows where data is saved.
  //
  // If you do this: write `adapter: adapter` here instead of the getter
  // Then this happens: every group keeps the null from before start(), and nothing saves.
  const core = {
    state, emit, emitPosters, problem, retryOnce, canChange, changeMe,
    get adapter() { return adapter; },
    titleOf: (id) => titleOf(id),
  };
  const posters = createPosters(core);
  const reviews = createReviews(core);
  const { person, watchPerson } = reviews;
  Object.assign(core, { takePosters: posters.take, pendingReviews: reviews.pending, saveMyReview: reviews.save });

  // Everyone's records arrived (store/live.js): yours, your friends' and anyone linked to you.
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
        if (!dirty && !saving) {
          state.me = validatePerson(data);
          serverMe = state.me;
        }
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
    if (confirmed) emptyGone(state, rows);
    if (state.mode === "loading" && firstLoad(state, adapter, iExist)) scheduleSave();
    if (confirmed && state.note.startsWith("Can't reach")) state.note = "";
    emit();
  }

  return {
    state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async start() {
      adapter = await chooseAdapter();
      await connectAndWatch(core, onPeople); // store/live.js
    },

    names: (ids) => (adapter ? adapter.names(ids) : Promise.resolve({})),
    setTitles(fn) { if (typeof fn === "function") titleOf = (id) => String(fn(id) || ""); },


    ...markMethods(core),
    ...socialMethods(core),
    ...listMethods(core),
    ...movieInfoMethods(core),
    ...accountMethods(core),

    loadPosters: (builtIn) => posters.load(builtIn),
    askPosters: (asks) => posters.ask(asks),

    // Back online after a save failed: try it again now instead of waiting for the next tap.
    retrySave() { if (dirty) scheduleSave(); },
    clearNote() {
      state.note = "";
      emit();
    },
  };
}
