// A movie's extras through the movies server function and shared tables: Find it on TMDB,
// adding one, details, posters, where to watch and trigger warnings.
import { fail } from "./db-rows.js";

const SEARCH_SENT = 100;  // the most of a search sent to the movies function
const SAID_CHARS = 120;   // the most of the server's own words shown
const POSTERS_ASKED = 2000; // posters read in one go (the movies people added)

export function movieMethods({ supabase }) {
  return {
    // Nobody signed in can write to the shared movie list (migration 0035): a movie is
    // added by the movies server function, and only one it finds on TMDB (addFromTmdb).
    //
    // If you do this: insert into movies from the page again
    // Then this happens: "permission denied", and the movie isn't added.
    //
    // "Find it on TMDB": up to 10 matches, [{ tmdbId, title, year, posterPath }].
    async findMovies(query) {
      const { data, error } = await supabase.functions.invoke("movies", { body: { search: String(query).slice(0, SEARCH_SENT) } });
      if (error) throw { code: "unavailable" };
      return Array.isArray(data?.results) ? data.results : [];
    },
    // Adds one TMDB movie to everyone's list (the server checks it and saves it).
    // Returns { movie, posterPath, tmdbId }.
    async addFromTmdb(tmdbId) {
      const { data, error } = await supabase.functions.invoke("movies", { body: { tmdbId } });
      if (error) {
        let message = "";
        try {
          message = (await error.context?.json?.())?.error ?? "";
        } catch { /* no answer body */ }
        throw { code: "unavailable", message: typeof message === "string" ? message.slice(0, SAID_CHARS) : "" };
      }
      return data;
    },

    async getDetails(movieId) {
      const { data, error } = await supabase.from("details").select("doc").eq("movie_id", movieId).maybeSingle();
      fail(error);
      return data?.doc ?? null;
    },

    // Posters: a shared table filled in by the movies server function.
    // Both return { posters: { movieId: path or null }, tmdbIds: { movieId: TMDB number } }.
    // Only the movies asked for (the ones people added): the built-in movies' posters come
    // inside the movie file (NOD-501).
    //
    // If you do this: read the whole posters table again
    // Then this happens: every open downloads ~1 MB from Supabase (cold review H2).
    async getPosters(ids = []) {
      const want = ids.filter((id) => typeof id === "string").slice(0, POSTERS_ASKED);
      const data = [];
      for (let i = 0; i < want.length; i += 150) { // keeps each address well under URL limits
        const r = await supabase.from("posters").select("movie_id, path, tmdb_id").in("movie_id", want.slice(i, i + 150));
        if (r.error) return { posters: {}, tmdbIds: {} };
        data.push(...(r.data || []));
      }
      return {
        posters: Object.fromEntries((data || []).map((r) => [r.movie_id, r.path ?? null])),
        tmdbIds: Object.fromEntries((data || []).filter((r) => r.tmdb_id).map((r) => [r.movie_id, r.tmdb_id])),
      };
    },
    // asks: [{ id, title, year }], up to 20.
    async findPosters(asks) {
      const { data, error } = await supabase.functions.invoke("movies", { body: { posters: asks } });
      if (error) throw { code: "unavailable" };
      const obj = (v) => (v && typeof v === "object" ? v : {});
      return { posters: obj(data?.posters), tmdbIds: obj(data?.tmdbIds) };
    },

    // Where to watch: the movies server function asks TMDB (US). Nothing is saved anywhere.
    // A failed ask shows nothing (store.getWatch), and the next open asks again.
    async getWatch(movieId) {
      const { data, error } = await supabase.functions.invoke("movies", { body: { watch: movieId } });
      if (error) throw { code: "unavailable" };
      return data?.watch ?? null;
    },

    // Trigger warnings: the movies server function asks DoesTheDogDie.com (the key stays there).
    async getTriggers(movieId) {
      const { data, error } = await supabase.functions.invoke("movies", { body: { triggers: movieId } });
      if (error) {
        let message = "";
        try {
          message = (await error.context?.json?.())?.error ?? "";
        } catch { /* no answer body */ }
        throw { code: "unavailable", message: typeof message === "string" ? message.slice(0, SAID_CHARS) : "" };
      }
      return data;
    },
  };
}
