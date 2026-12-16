// Movie nights in the database (migration 0009): the nights I host or am invited to, with
// their guest lists and chat, and the adapter's night saves.
import { NIGHT_KEPT } from "../../logic/friends/nights.js";
import { fail } from "./db-rows.js";
import { live } from "./quiet-reads.js";

export function nightMethods(core) {
  const { supabase, ping } = core;
  let refreshNights = () => {};
  let tidied = false; // my old movie nights are erased once per visit
  return {
    // The database only hands over nights I host or am invited to, so there's no filter
    // here: whatever comes back is mine to see. Each night is joined with its guest list
    // and chat before it goes to the store.
    watchNights(cb) {
      refreshNights = live(supabase, "nights", ["movie_nights", "movie_night_invites", "movie_night_comments"], null, async () => {
        const [nights, invites, comments] = await Promise.all([
          supabase.from("movie_nights").select("id, host_id, movie_id, starts_at, note"),
          supabase.from("movie_night_invites").select("night_id, person_id, reply"),
          supabase.from("movie_night_comments").select("id, night_id, person_id, text, created_at"),
        ]);
        if (nights.error) return;
        const of = (list, id) => (list.data || []).filter((r) => r.night_id === id);
        cb((nights.data || []).map((n) => ({
          id: n.id,
          data: {
            host: n.host_id,
            movieId: n.movie_id,
            at: Date.parse(n.starts_at),
            note: n.note,
            invites: of(invites, n.id).map((i) => ({ person: i.person_id, reply: i.reply })),
            comments: of(comments, n.id).map((c) => ({ id: c.id, person: c.person_id, text: c.text, at: Date.parse(c.created_at) })),
          },
        })));
        // Nights I hosted that are more than a day old are erased (guest list and chat go
        // with them), so old plans don't pile up. Once per visit is plenty.
        if (!tidied) {
          tidied = true;
          const dayAgo = Date.now() - NIGHT_KEPT;
          const old = (nights.data || []).filter((n) => n.host_id === core.meId && Date.parse(n.starts_at) < dayAgo).map((n) => n.id);
          if (old.length) await supabase.from("movie_nights").delete().in("id", old);
        }
      });
    },

    // night: { id, movieId, at (ms), note, invite: [friend ids] }. The id is made in the
    // page, so the night and its invites can be saved without reading anything back.
    //
    // If you do this: save the invites before the night
    // Then this happens: the database refuses them, because only a night's host may invite
    // and the night doesn't exist yet.
    async planNight(id, night, { title = "" } = {}) {
      const made = await supabase.from("movie_nights").insert({ id: night.id, host_id: id, movie_id: night.movieId, starts_at: new Date(night.at).toISOString(), note: night.note || "" });
      fail(made.error);
      const { error } = await supabase.from("movie_night_invites").insert(night.invite.map((person) => ({ night_id: night.id, person_id: person })));
      if (error) {
        // A night nobody is invited to is no use: take it back so it doesn't sit there half made.
        await supabase.from("movie_nights").delete().eq("id", night.id);
        fail(error);
      }
      ping({ kind: "invite", nightId: night.id, title });
      refreshNights();
    },
    async replyNight(id, nightId, reply) {
      fail((await supabase.from("movie_night_invites").update({ reply }).eq("night_id", nightId).eq("person_id", id)).error);
      refreshNights();
    },
    async cancelNight(id, nightId) {
      fail((await supabase.from("movie_nights").delete().eq("id", nightId).eq("host_id", id)).error);
      refreshNights();
    },
    async sayInNight(id, nightId, text) {
      fail((await supabase.from("movie_night_comments").insert({ night_id: nightId, person_id: id, text })).error);
      refreshNights();
    },
    async unsayInNight(id, commentId) {
      fail((await supabase.from("movie_night_comments").delete().eq("id", commentId).eq("person_id", id)).error);
      refreshNights();
    },
  };
}
