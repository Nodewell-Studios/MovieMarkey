// "Copy my data": everything saved about you that isn't already in your record or your
// reviews, read from the database one part at a time.
import { publicLink } from "../../logic/public-profile.js";
import { allRows } from "./db-rows.js";
import { readLists } from "./lists-db.js";

// Each part reads one thing about you. A part that throws is named in couldNotRead, and
// the others still come through.
const PARTS = {
  account: async ({ supabase, id }) => {
    const [{ data, error }, profile] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("profiles").select("*").eq("id", id).maybeSingle(),
    ]);
    if (error || !data?.user || profile.error) throw error || profile.error || new Error("no account");
    const u = data.user;
    return {
      id,
      name: profile.data?.display_name || "",
      email: u.email || "",
      photo: profile.data?.avatar_url || "",
      signedInWith: (u.identities || []).map((i) => ({ service: i.provider, id: i.id })),
      whoCanSeeMyProfile: profile.data?.profile_visibility || "friends",
      findMeByName: profile.data?.findable === true,
      createdAt: profile.data?.created_at || u.created_at || null,
    };
  },
  friendLinks: async ({ supabase, id, rows }) => {
    const [sent, got] = await Promise.all([
      rows(() => supabase.from("friendships").select("addressee, status, created_at").eq("requester", id), "addressee"),
      rows(() => supabase.from("friendships").select("requester, status, created_at").eq("addressee", id), "requester"),
    ]);
    return [
      ...sent.map((l) => ({ person: l.addressee, startedBy: "me", status: l.status, at: l.created_at ?? null })),
      ...got.map((l) => ({ person: l.requester, startedBy: "them", status: l.status, at: l.created_at ?? null })),
    ];
  },
  recommendationsSent: async ({ supabase, id, rows }) =>
    (await rows(() => supabase.from("recs").select("id, to_id, movie_id, note, at").eq("from_id", id), "id"))
      .map((r) => ({ id: r.id, to: r.to_id, movieId: r.movie_id, note: r.note || "", at: r.at })),
  // Sent TO you: a friend wrote these, but they're rows about you, so they're in your copy.
  recommendationsReceived: async ({ supabase, id, rows }) =>
    (await rows(() => supabase.from("recs").select("id, from_id, movie_id, note, at").eq("to_id", id), "id"))
      .map((r) => ({ id: r.id, from: r.from_id, movieId: r.movie_id, note: r.note || "", at: r.at })),
  // Movie notes: every reply under a movie you sent or were sent, yours and your friend's.
  movieNoteReplies: async ({ supabase, rows }) =>
    (await rows(() => supabase.from("rec_replies").select("id, rec_id, from_id, text, at"), "id"))
      .map((r) => ({ onSentMovie: r.rec_id, from: r.from_id, text: r.text, at: r.at })),
  // Reactions: the ones you left on friends' updates, and the ones friends left on yours.
  reactions: async ({ supabase, id, rows }) => {
    const all = await rows(() => supabase.from("reactions").select("from_id, to_id, movie_id, target, kind, at"), "at");
    const row = (r, who) => ({ [who]: who === "to" ? r.to_id : r.from_id, movieId: r.movie_id, on: r.target === "review" ? "review" : "watched or marked", reaction: r.kind, at: r.at });
    return {
      iLeft: all.filter((r) => r.from_id === id).map((r) => row(r, "to")),
      onMyUpdates: all.filter((r) => r.to_id === id).map((r) => row(r, "from")),
    };
  },
  // Movie nights I host (with who I invited and their answers), nights I'm invited
  // to (with my answer), and everything I wrote in a night's chat.
  movieNights: async ({ supabase, id, rows }) => {
    const [hosted, invited, said] = await Promise.all([
      rows(() => supabase.from("movie_nights").select("id, movie_id, starts_at, note, created_at").eq("host_id", id), "id"),
      rows(() => supabase.from("movie_night_invites").select("night_id, reply").eq("person_id", id), "night_id"),
      rows(() => supabase.from("movie_night_comments").select("id, night_id, text, created_at").eq("person_id", id), "id"),
    ]);
    const ids = hosted.map((n) => n.id);
    const guests = ids.length ? await rows(() => supabase.from("movie_night_invites").select("night_id, person_id, reply").in("night_id", ids), "night_id") : [];
    return {
      hosting: hosted.map((n) => ({
        id: n.id, movieId: n.movie_id, startsAt: n.starts_at, note: n.note || "", madeAt: n.created_at ?? null,
        invited: guests.filter((g) => g.night_id === n.id).map((g) => ({ person: g.person_id, reply: g.reply })),
      })),
      invitedTo: invited.map((i) => ({ night: i.night_id, myReply: i.reply })),
      chatMessages: said.map((c) => ({ night: c.night_id, text: c.text, at: c.created_at })),
    };
  },
  // My lists: each name, when it was made, and its movies with when each was added.
  // Only mine: friends' lists are theirs.
  lists: async ({ supabase, id }) => {
    const { data, error } = await readLists(supabase, { owner: id });
    if (error) throw error;
    return data.map(({ id: listId, data: l }) => ({
      id: listId, name: l.name, madeAt: l.at ? new Date(l.at).toISOString() : null,
      movies: l.movies.slice().sort((a, b) => a.at - b.at).map((m) => ({ movieId: m.id, addedAt: m.at ? new Date(m.at).toISOString() : null })),
    }));
  },
  // The public profile link, if it's on: the handle and the copy strangers see.
  publicProfile: async ({ supabase, id }) => {
    const { data, error } = await supabase.from("public_profiles").select("handle, favs, genres, badges, accent, watched, updated_at").eq("owner_id", id).maybeSingle();
    if (error) throw error;
    return data ? { on: true, link: publicLink(data.handle), ...data } : { on: false };
  },
  // Feedback and Contact us messages you sent the MovieMarkey team: the kind, stars (feedback only), what you wrote, and when.
  feedbackSent: async ({ supabase, id, rows }) => {
    return (await rows(() => supabase.from("feedback").select("id, kind, stars, text, created_at").eq("person_id", id), "id"))
      .map((f) => ({ kind: f.kind || "feedback", stars: f.stars ?? null, text: f.text || "", at: f.created_at }));
  },
  moviesAdded: async ({ supabase, id, rows }) =>
    (await rows(() => supabase.from("movies").select("id, doc").eq("added_by", id), "id")).map((r) => r.doc ?? { id: r.id }),
  blocked: async ({ supabase, id }) => {
    const { data, error } = await supabase.from("blocks").select("blocked, at").eq("blocker", id);
    if (error) throw error;
    return (data || []).map((b) => ({ person: b.blocked, at: b.at ?? null }));
  },
  popUpDevices: async ({ supabase, id, rows }) => {
    return rows(() => supabase.from("push_subs").select("endpoint, created_at").eq("person_id", id), "endpoint");
  },
  markeyUsage: async ({ supabase, id, rows }) => rows(() => supabase.from("markey_usage").select("*").eq("user_id", id), "user_id"),
  // Only the tv server function can read the TV table, so it's asked. An older copy
  // of that function answers with just the count; the newer one adds the dates.
  linkedTvs: async ({ supabase }) => {
    const { data, error } = await supabase.functions.invoke("tv", { body: { action: "devices" } });
    if (error) throw error;
    const tvs = Array.isArray(data?.tvs) ? data.tvs.map((t) => ({ linkedAt: t.linkedAt ?? null, lastOpened: t.lastOpened ?? null })) : null;
    return { count: tvs ? tvs.length : Number(data?.count) || 0, ...(tvs ? { tvs } : {}) };
  },
};

// "Copy my data": everything saved about you that isn't already in your record or
// your reviews. Each part is read on its own, so one that can't be read is named in
// couldNotRead and the others still come through.
//
// If you do this: add a table that holds something about a person
// Then this must happen too: read it here, or "Copy my data" stops matching the
// privacy policy ("See everything we hold about you").
export async function exportExtras(supabase, id) {
  const out = { couldNotRead: [] };
  // allRows reads page after page, so nothing past the first 1,000 rows is left out.
  const rows = async (makeQuery, orderBy) => {
    const { data, error } = await allRows(makeQuery, orderBy);
    if (error) throw error;
    return data || [];
  };
  await Promise.all(Object.entries(PARTS).map(async ([name, read]) => {
    try {
      out[name] = await read({ supabase, id, rows });
    } catch {
      out.couldNotRead.push(name);
    }
  }));
  if (!out.couldNotRead.length) delete out.couldNotRead;
  return out;
}
