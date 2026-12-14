// What arrives live from the database after start-up, apart from people and reviews
// (store/store.js): movie notes, added movies, lists, reactions, movie nights, and the
// people you blocked. Each one only where the adapter can do it (the website's can).
import { validateRec, validateReply, validateMovie, validateNight } from "../logic/validate.js";
import { validateList } from "../logic/lists.js";
import { validateReaction } from "../logic/reactions.js";

export function watchLive(core) {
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
    }, () => { state.listsReady = true; emit(); });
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
  try { state.blocked = await adapter.blockedList(); emit(); } catch { state.blocked = []; }
}
