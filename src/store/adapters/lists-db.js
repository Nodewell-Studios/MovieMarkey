// Custom lists in the database (migration 0011): reading them with their movies, and the
// adapter's list saves.
import { allRows, fail } from "./db-rows.js";
import { live } from "./quiet-reads.js";

// Custom lists (migration 0011): every list the database lets me see, each joined with
// its movies, oldest first. With { owner }, only that person's lists.
// Kept apart from the methods so "Copy my data" (export-extras.js) can reuse it.
//
// If you do this: read list_movies with one plain request
// Then this happens: past 1,000 rows (a few big lists between friends) the rest are
// quietly missing, so allRows reads it a page at a time.
export async function readLists(supabase, { owner = null } = {}) {
  const lists = await allRows(() => {
    const q = supabase.from("lists").select("id, owner_id, name, created_at");
    return owner ? q.eq("owner_id", owner) : q;
  }, "id");
  if (lists.error) return { data: [], error: lists.error };
  const ids = (lists.data || []).map((l) => l.id);
  const movies = ids.length ? await allRows(() => {
    const q = supabase.from("list_movies").select("list_id, movie_id, added_at");
    // Paged reads need an order that never ties: a list and a movie together are unique.
    return (owner ? q.in("list_id", ids) : q).order("movie_id");
  }, "list_id") : { data: [], error: null };
  if (movies.error) return { data: [], error: movies.error };
  const by = new Map(ids.map((id) => [id, []]));
  for (const r of movies.data || []) by.get(r.list_id)?.push({ id: r.movie_id, at: Date.parse(r.added_at) || 0 });
  return {
    data: (lists.data || []).map((l) => ({ id: l.id, data: { owner: l.owner_id, name: l.name, at: Date.parse(l.created_at) || 0, movies: by.get(l.id) } })),
    error: null,
  };
}

// A list name someone already used for another of their lists (the database's unique rule).
function failList(error) {
  if (error?.code === "23505") throw { code: "duplicate", message: error.message };
  fail(error);
}

export function listMethods({ supabase }) {
  let refreshLists = () => {};
  return {
    // Mine and my friends'. The list's id is made in the page, so a new list and its
    // first movie can be saved without reading anything back.
    watchLists(cb, onError) {
      refreshLists = live(supabase, "lists", ["lists", "list_movies"], null, async () => {
        const { data, error } = await readLists(supabase);
        if (error) {
          onError?.(error);
          return;
        }
        cb(data);
      });
    },
    // list: { id, name, movies: [movie ids] (optional) }
    async makeList(id, list) {
      failList((await supabase.from("lists").insert({ id: list.id, owner_id: id, name: list.name })).error);
      if (list.movies?.length) fail((await supabase.from("list_movies").insert(list.movies.map((movieId) => ({ list_id: list.id, movie_id: movieId })))).error);
      refreshLists();
    },
    async renameList(id, listId, name) {
      failList((await supabase.from("lists").update({ name }).eq("id", listId).eq("owner_id", id)).error);
      refreshLists();
    },
    async deleteList(id, listId) {
      // Its movies go with it (the database's "on delete cascade").
      fail((await supabase.from("lists").delete().eq("id", listId).eq("owner_id", id)).error);
      refreshLists();
    },
    async addToList(id, listId, movieId) {
      const { error } = await supabase.from("list_movies").insert({ list_id: listId, movie_id: movieId });
      if (error?.code !== "23505") fail(error); // already on it: nothing to do
      refreshLists();
    },
    async removeFromList(id, listId, movieId) {
      fail((await supabase.from("list_movies").delete().eq("list_id", listId).eq("movie_id", movieId)).error);
      refreshLists();
    },
  };
}
