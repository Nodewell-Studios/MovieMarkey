// Start-up and what arrives live from the database after it: connecting, everyone's records
// (handed to the store's onPeople), then movie notes, added movies, lists, reactions, movie
// nights, and the people you blocked. Each one only where the adapter can do it.
import { validateRec, validateReply, validateMovie, validateNight } from "../logic/validate.js";
import { validateList } from "../logic/lists.js";
import { validateReaction } from "../logic/reactions.js";

// Connects, then starts every live read. onPeople is the store's: it takes everyone's records.
export async function connectAndWatch(core, onPeople) {
  const { state, emit, adapter } = core;
  const who = await adapter.connect();
  state.meId = who.meId;
  state.canWrite = who.canWrite;
  if (who.note) state.note = who.note;
  const slow = setTimeout(() => {
    if (state.mode === "loading") {
      state.note = "Can't reach your saved movies yet. Still trying.";
      emit();
    }
  }, 10000);
  // Certified Original: asked once. If it can't be reached, you simply don't have it yet.
  adapter.originalNumber?.().then((n) => {
    if (n && n !== state.originalNo) {
      state.originalNo = n;
      emit();
    }
  }, () => {});
  adapter.watchPeople((rows, meta) => {
    if (meta.confirmed) clearTimeout(slow);
    onPeople(rows, meta);
  }, () => {
    clearTimeout(slow);
    state.note = "Saved movies couldn't load. Reload the page to try again.";
    emit();
  });
  watchLive(core); // everything else that arrives live
}

function watchLive(core) {
  const { state, emit, adapter } = core;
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
    }, () => {
      state.listsReady = true;
      emit();
    });
  }
  // People I blocked (v2 only). Read once; block and unblock keep it up to date.
  if (adapter.blockedList) loadBlocked(core);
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
}

async function loadBlocked({ state, emit, adapter }) {
  try {
    state.blocked = await adapter.blockedList();
    emit();
  } catch {
    state.blocked = [];
  }
}
