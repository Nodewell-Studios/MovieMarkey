// A movie's extra facts, each read when asked: adding one from TMDB, its details, where to
// watch it, and trigger warnings.
import { validateTriggers } from "../v2/triggers.js";
import { cleanWatch } from "../v2/tmdb.js";
import { validateMovie, validateDetails, TITLE_CHARS } from "../logic/validate.js";

const MATCHES = 10; // "Find it on TMDB" shows this many

export function movieInfoMethods(core) {
  const { state, emit, emitPosters, problem, canChange } = core;
  return {
    // v2: "Find it on TMDB". The server looks the movie up and adds it for everyone.
    async findMovies(query) {
      if (!core.adapter?.findMovies) throw { code: "unavailable" };
      const list = await core.adapter.findMovies(query);
      return (Array.isArray(list) ? list : [])
        .filter((r) => Number.isInteger(r?.tmdbId) && r.tmdbId > 0 && typeof r.title === "string")
        .slice(0, MATCHES)
        .map((r) => ({ tmdbId: r.tmdbId, title: r.title.slice(0, TITLE_CHARS), year: Number.isInteger(r.year) ? r.year : null,
          posterPath: typeof r.posterPath === "string" ? r.posterPath : null }));
    },
    // The added movie, or null (problem() has said why).
    async addFromTmdb(tmdbId) {
      if (!canChange() || !Number.isInteger(tmdbId) || !core.adapter?.addFromTmdb) return null;
      try {
        const out = await core.adapter.addFromTmdb(tmdbId);
        const movie = validateMovie(out?.movie);
        if (!movie) throw { code: "unavailable" };
        state.added.set(movie.id, movie);
        core.takePosters({ posters: { [movie.id]: out.posterPath ?? null }, tmdbIds: out.tmdbId ? { [movie.id]: out.tmdbId } : {} });
        emitPosters();
        emit();
        return movie;
      } catch (e) {
        if (e?.message) {
          state.note = e.message;
          emit();
        } else problem(e); // e.g. "Too many new movies were added today"
        return null;
      }
    },

    // Movie details are read once per movie, not watched live.
    async getDetails(movieId) {
      if (state.details.has(movieId)) return state.details.get(movieId);
      let found = null;
      try {
        found = validateDetails(await core.adapter.getDetails(movieId));
      } catch { /* treat as missing */ }
      if (found && (found.overview || found.cast.length)) state.details.set(movieId, found);
      return state.details.get(movieId) || null;
    },
    // v2: where to watch, asked once per movie per visit and kept only in this tab's memory.
    // Resolves to the list, or null when there's nothing to show (or it couldn't be had).
    async getWatch(movieId) {
      if (state.watch.has(movieId)) return state.watch.get(movieId);
      if (!core.adapter?.getWatch) return null;
      let found = null;
      try {
        found = cleanWatch(await core.adapter.getWatch(movieId));
      } catch {
        // not remembered: the next open tries again
        return null;
      }
      state.watch.set(movieId, found);
      return found;
    },
    // v2: trigger warnings, looked up only when someone asks (each lookup counts against
    // DoesTheDogDie's monthly limit). Throws { code, message } when they can't be had.
    async getTriggers(movieId) {
      if (state.triggers.has(movieId)) return state.triggers.get(movieId);
      if (!core.adapter.getTriggers) throw { code: "unavailable" };
      const found = validateTriggers(await core.adapter.getTriggers(movieId));
      if (!found) throw { code: "unavailable" };
      state.triggers.set(movieId, found);
      return found;
    },
  };
}
