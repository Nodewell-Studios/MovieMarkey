// You and your friends in the database: movies you sent, movie notes, reactions, and
// Find by name. (Friend links and Block are in supabase.js: they change the friend list.)
import { toRows, fail, allRows } from "./db-rows.js";
import { live } from "./quiet-reads.js";

export function socialMethods({ supabase, ping }) {
  return {
    // Movie notes: the movies I sent (so I can see replies to them), and every reply
    // under a sent movie I'm on. The database only hands over rows I'm allowed to read.
    watchMySent(id, cb) {
      live(supabase, "mysent", "recs", `from_id=eq.${id}`, async () => {
        const { data, error } = await supabase.from("recs").select("id, to_id, movie_id, note, at").eq("from_id", id);
        if (!error) cb(toRows(data, "id", (r) => ({ to: r.to_id, movieId: r.movie_id, note: r.note, at: r.at })));
      });
    },
    watchReplies(cb) {
      live(supabase, "replies", "rec_replies", null, async () => {
        const { data, error } = await allRows(() => supabase.from("rec_replies").select("id, rec_id, from_id, text, at"), "id");
        if (!error) cb(toRows(data, "id", (r) => ({ recId: r.rec_id, from: r.from_id, text: r.text, at: r.at })));
      });
    },
    async sendReply(id, reply) {
      const { error } = await supabase.from("rec_replies").insert({ rec_id: reply.recId, from_id: id, text: reply.text, at: reply.at });
      fail(error);
    },
    async deleteReply(id, replyId) {
      const { error } = await supabase.from("rec_replies").delete().eq("id", replyId).eq("from_id", id);
      fail(error);
    },

    // ---- reactions (migration 0012) ----
    // The database only hands over reactions I made or that were made on my updates.
    watchReactions(cb) {
      live(supabase, "reactions", "reactions", null, async () => {
        const { data, error } = await allRows(() => supabase.from("reactions").select("from_id, to_id, movie_id, target, kind, at"), "at");
        if (!error) cb((data || []).map((r) => ({ from: r.from_id, to: r.to_id, movieId: r.movie_id, target: r.target, kind: r.kind, at: r.at })));
      });
    },
    // One reaction per update: a new emoji replaces the old one (same row, new kind).
    // If you do this: save it with .upsert()
    // Then this happens: every reaction is refused ("permission denied", NOD-552). An upsert
    // needs leave to change every column, and 0012 only lets you change kind and at.
    // So: a plain save, and if one is already there (23505), change just its emoji and time.
    async react(id, r) {
      const { error } = await supabase.from("reactions").insert(
        { from_id: id, to_id: r.to, movie_id: r.movieId, target: r.target, kind: r.kind, at: r.at });
      if (error?.code !== "23505") return fail(error);
      fail((await supabase.from("reactions").update({ kind: r.kind, at: r.at })
        .eq("from_id", id).eq("to_id", r.to).eq("movie_id", r.movieId).eq("target", r.target)).error);
    },
    async unreact(id, r) {
      const { error } = await supabase.from("reactions").delete()
        .eq("from_id", id).eq("to_id", r.to).eq("movie_id", r.movieId).eq("target", r.target);
      fail(error);
    },

    async sendRec(id, rec, { title = "" } = {}) {
      const { error } = await supabase.from("recs").insert({ from_id: id, to_id: rec.to, movie_id: rec.movieId, note: rec.note, at: rec.at });
      fail(error);
      ping({ kind: "sent", to: rec.to, movieId: rec.movieId, title });
    },

    // Find people by name (NOD-465): the database answers with up to 10 people who turned
    // "Let people find me by name" on, never anyone blocked either way.
    async findPeople(q) {
      const { data, error } = await supabase.rpc("find_people", { q });
      if (error) throw { code: "unavailable" };
      return (data || []).map((p) => ({ id: p.id, name: p.display_name || "", avatarUrl: p.avatar_url || "" }));
    },
  };
}
