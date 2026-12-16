// Adapter: Supabase (MovieMarkey's own website).
// The functions the store calls to read and save; tables are in supabase/migrations/.
// `supabase` is a client from @supabase/supabase-js, passed in so tests can use a fake.
//
// Data handed to callbacks is RAW: store/store.js validates it, same as v1.
//
// Friends: v1 kept them in each person's record (`friends`: who I added). The website keeps them
// in the friendships table, which the database uses to decide who can see what. This
// adapter translates both ways, so logic/friends/friends.js and the Friends tab don't change:
//   reading: `friends` in every record is rebuilt from friendships
//   saving:  changes to my `friends` list become requests, accepts and removals
//
// If you do this: trust the `friends` list saved inside a person's record
// Then this happens: a friend who removed you still looks like a friend, because only
// the friendships table is real.
//
// The adapter's other jobs are in files beside it, sharing one `core` object: people-db.js
// (everyone's records), my-record.js (saving yours), social-db.js, nights-db.js, lists-db.js,
// movies-db.js and account-db.js.
import { reviewBook, recInbox } from "./batch-reads.js";
import { toRows, fail, allRows } from "./db-rows.js";
import { live, rereadOften } from "./quiet-reads.js";
import { friendChanges } from "./friend-links.js";
import { createMyRecord } from "./my-record.js";
import { watchPeople } from "./people-db.js";
import { socialMethods } from "./social-db.js";
import { nightMethods } from "./nights-db.js";
import { listMethods } from "./lists-db.js";
import { movieMethods } from "./movies-db.js";
import { accountMethods } from "./account-db.js";

// `extraIds`: people to show even though we're not linked yet (someone's friend link).
export function createSupabaseAdapter(supabase, { extraIds = [] } = {}) {
  let book = null; // everyone's reviews (batch-reads.js)
  const inboxes = {}; // movies sent to you, by who they're to
  let meId = null;
  let links = [];
  let refreshPeople = () => {};
  // Phone pop-ups (NOD-467): after something a friend should hear about has saved, ask the
  // push server function to tell their devices. It checks the database itself, so a ping
  // can't make anything up. Never waits and never fails anything: a missed pop-up is fine,
  // the bell still has it.
  function ping(ask) {
    try {
      supabase.functions.invoke("push", { body: ask }).catch(() => {});
    } catch { /* no functions here */ }
  }

  async function readLinks() {
    const [out, inc] = await Promise.all([
      supabase.from("friendships").select("requester, addressee, status").eq("requester", meId),
      supabase.from("friendships").select("requester, addressee, status").eq("addressee", meId),
    ]);
    if (!out.error && !inc.error) links = [...(out.data || []), ...(inc.data || [])];
  }

  async function syncFriends(wanted) {
    const c = friendChanges(links, meId, wanted);
    const jobs = [
      ...c.send.map((id) => supabase.from("friendships").insert({ requester: meId, addressee: id })),
      ...c.accept.map((id) => supabase.from("friendships").update({ status: "accepted" }).eq("requester", id).eq("addressee", meId)),
      ...c.remove.map((l) => supabase.from("friendships").delete().eq("requester", l.requester).eq("addressee", l.addressee)),
    ];
    if (!jobs.length) return;
    // A failed request (say, that person deleted their account) must not stop your movies
    // saving, so it's logged, not thrown.
    const done = await Promise.all(jobs);
    for (const r of done) if (r?.error) console.warn("Friend change not saved:", r.error.message);
    // Phone pop-ups for the people asked or said yes to (only the ones that saved).
    c.send.forEach((id, i) => {
      if (!done[i]?.error) ping({ kind: "request", to: id });
    });
    c.accept.forEach((id, i) => {
      if (!done[c.send.length + i]?.error) ping({ kind: "accepted", to: id });
    });
    refreshPeople();
  }

  // What the method groups share. meId and links are read each time: connect() and
  // readLinks() change them.
  const core = {
    supabase, ping, extraIds, readLinks, syncFriends,
    get meId() { return meId; },
    get links() { return links; },
    setRefreshPeople: (fn) => { refreshPeople = fn; },
  };
  const record = createMyRecord(core);
  Object.assign(core, { readPrefs: record.readPrefs, savedAt: record.savedAt });

  return {
    kind: "shared",
    ...socialMethods(core),
    ...nightMethods(core),
    ...listMethods(core),
    ...movieMethods(core),
    ...accountMethods(core),

    async connect() {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data?.user) throw { code: "not_signed_in" };
      meId = data.user.id;
      return { meId, canWrite: true };
    },

    watchPeople: (cb, onError) => watchPeople(core, cb, onError), // people-db.js

    // One shared reader for everyone's reviews, and one for movies sent to you
    // (batch-reads.js, NOD-511), instead of a reader per friend.
    watchReviews(personId, cb) {
      if (!book) {
        book = reviewBook({ supabase, allRows });
        rereadOften(book.check); // reviews aren't live (0028): checked on focus and every minute
      }
      book.watch(personId, cb);
    },

    watchSentTo(personId, toId, cb) {
      (inboxes[toId] ??= recInbox({ supabase, allRows, live, toId })).watch(personId, cb);
    },

    watchMovies(cb) {
      live(supabase, "movies", "movies", null, async () => {
        const { data, error } = await allRows(() => supabase.from("movies").select("id, doc"), "id");
        if (!error) cb(toRows(data, "id", (r) => r.doc));
      });
    },

    saveMe: (id, doc, changes) => record.saveMe(id, doc, changes), // my-record.js

    async saveReview(id, movieId, review) {
      const { error } = review
        ? await supabase.from("reviews").upsert({ person_id: id, movie_id: movieId, text: review.text, at: review.at })
        : await supabase.from("reviews").delete().eq("person_id", id).eq("movie_id", movieId);
      fail(error);
    },

    // Blocking (NOD-465). Only you can read your own list; the database does the rest
    // (supabase/migrations/0018_block_and_find.sql): the friendship ends, and they can't
    // see you, find you or send you a request.
    async blockedList() {
      const { data, error } = await supabase.from("blocks").select("blocked, at").eq("blocker", meId);
      if (error) throw { code: "unavailable" };
      return (data || []).map((b) => ({ id: b.blocked, at: Date.parse(b.at) || 0 }));
    },
    async block(id) {
      fail((await supabase.from("blocks").insert({ blocker: meId, blocked: id })).error);
      links = links.filter((l) => l.requester !== id && l.addressee !== id);
      refreshPeople();
    },
    async unblock(id) {
      fail((await supabase.from("blocks").delete().eq("blocker", meId).eq("blocked", id)).error);
      refreshPeople();
    },

    // Names and pictures for ids you already hold (friends, requests, a friend link).
    // They come from the database's profile_cards function (migration 0022), 200 ids at a
    // time: the profiles table itself only shows you your own row, so nobody can list everyone.
    //
    // If you do this: go back to reading the profiles table here
    // Then this happens: after migration 0022 every name but your own shows as "Someone".
    async names(ids) {
      if (!ids.length) return {};
      const rows = [];
      for (let i = 0; i < ids.length; i += 200) {
        const part = ids.slice(i, i + 200);
        const { data, error } = await supabase.rpc("profile_cards", { ids: part });
        if (error) return {};
        rows.push(...(data || []));
      }
      return Object.fromEntries(rows.map((p) => [p.id, { id: p.id, name: p.display_name || "", avatarUrl: p.avatar_url || "" }]));
    },
  };
}
