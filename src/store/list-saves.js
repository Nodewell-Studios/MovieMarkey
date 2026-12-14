// Custom lists (v2): make, rename, delete, and put a movie on or off one of yours.
import { isSafeId } from "../logic/validate.js";
import { checkName, cleanName, listsOf, MAX_LISTS, MAX_MOVIES } from "../logic/lists.js";

export function listMethods(core) {
  const { state, emit, problem, retryOnce, canChange } = core;
  return {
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
        await retryOnce(() => core.adapter.makeList(state.meId, { id: list.id, name: list.name, movies }));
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
      try {
        await retryOnce(() => core.adapter.renameList(state.meId, listId, clean));
        return "";
      }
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
      try {
        await retryOnce(() => core.adapter.deleteList(state.meId, listId));
        return true;
      }
      catch (e) {
        state.lists = before;
        problem(e);
        return false;
      }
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
        await retryOnce(() => (on ? core.adapter.addToList(state.meId, listId, movieId) : core.adapter.removeFromList(state.meId, listId, movieId)));
        return true;
      } catch (e) {
        state.lists = before;
        problem(e);
        return false;
      }
    },
  };
}
