// Adapter: Supabase (v2, MovieMarkey's own website).
// The functions the store calls to read and save; tables are in supabase/migrations/.
// `supabase` is a client from @supabase/supabase-js, passed in so tests can use a fake.
//
// Data handed to callbacks is RAW: store/store.js validates it, same as v1.
//
// Friends: v1 keeps them in each person's record (`friends`: who I added). v2 keeps them
// in the friendships table, which the database uses to decide who can see what. This
// adapter translates both ways, so logic/friends.js and the Friends tab don't change:
//   reading: `friends` in every record is rebuilt from friendships
//   saving:  changes to my `friends` list become requests, accepts and removals
//
// If you do this: trust the `friends` list saved inside a person's record
// Then this happens: a friend who removed you still looks like a friend, because only
// the friendships table is real.
//
// The adapter's other jobs are in method groups beside it, sharing { supabase, ping, meId }:
// social-db.js, nights-db.js, lists-db.js, movies-db.js and account-db.js.
import { splitPrivate, joinPrivate } from "../../logic/private-prefs.js";
import { reviewBook, recInbox } from "./batch-reads.js";
import { toRows, fail, allRows } from "./db-rows.js";
import { live, rereadOften } from "./quiet-reads.js";
import { UUID, friendLists, friendChanges } from "./friend-links.js";
import { socialMethods } from "./social-db.js";
import { nightMethods } from "./nights-db.js";
import { listMethods } from "./lists-db.js";
import { movieMethods } from "./movies-db.js";
import { accountMethods } from "./account-db.js";

const FULL_EVERY_MS = 10 * 60_000; // everyone's records, read again at most this often unless links change
const ECHO_MS = 5_000; // a live update of your record this soon after you saved is your own save coming back

// The part of a patch that goes to people.doc: whole fields only as they are in the public
// half (a private field like `hidden` lives in private_prefs, 0027). null when nothing's left.
export function publicPart(changes, pub) {
  const out = {};
  if (changes.entries) out.entries = changes.entries;
  if (changes.diary) out.diary = changes.diary;
  const set = {};
  for (const key of Object.keys(changes.set || {})) if (key in pub) set[key] = pub[key];
  if (Object.keys(set).length) out.set = set;
  return Object.keys(out).length ? out : null;
}

// `extraIds`: people to show even though we're not linked yet (someone's friend link).
export function createSupabaseAdapter(supabase, { extraIds = [] } = {}) {
  let book = null; // everyone's reviews (batch-reads.js)
  const inboxes = {}; // movies sent to you, by who they're to
  let meId = null;
  let links = [];
  let refreshPeople = () => {};
  let visibility = null; // last "who can see my profile" sent to the profiles table
  let findable = null;   // last "let people find me by name" sent to the profiles table
  // Private settings (migration 0027, logic/private-prefs.js). prefsRead: the private half has
  // been read once. prefsSent: the private half as last read or saved, so a save that didn't
  // change it doesn't send it again.
  //
  // If you do this: save the private half before it has been read once
  // Then this happens: the empty defaults overwrite your real settings.
  // prefsLast: the private half from the last good read, used if a later read fails.
  let prefsRead = false;
  let prefsSent = null;
  let lastSaved = 0; // when this device last saved your record: its live update is just our own echo
  let prefsLast = null;
  async function readPrefs() {
    const { data, error } = await supabase.from("private_prefs").select("doc").eq("owner_id", meId).maybeSingle();
    // A failed read: carry on with the last good copy. With none, stop (see onError below).
    if (error) return prefsLast ? { priv: prefsLast } : { error };
    prefsRead = true;
    prefsLast = data?.doc && typeof data.doc === "object" ? data.doc : {};
    // Only the first read sets what's "already saved". A later read can overlap a save,
    // and then it would hide a change that still needs sending.
    if (prefsSent === null) prefsSent = JSON.stringify(prefsLast);
    return { priv: prefsLast };
  }

  // Phone pop-ups (NOD-467): after something a friend should hear about has saved, ask the
  // push server function to tell their devices. It checks the database itself, so a ping
  // can't make anything up. Never waits and never fails anything: a missed pop-up is fine,
  // the bell still has it.
  function ping(ask) {
    try { supabase.functions.invoke("push", { body: ask }).catch(() => {}); } catch { /* no functions here */ }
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
    c.send.forEach((id, i) => { if (!done[i]?.error) ping({ kind: "request", to: id }); });
    c.accept.forEach((id, i) => { if (!done[c.send.length + i]?.error) ping({ kind: "accepted", to: id }); });
    refreshPeople();
  }

  // What the method groups share. meId is read each time: connect() sets it.
  const core = { supabase, ping, get meId() { return meId; } };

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

    // Everyone I can see (the database decides: me and my friends), plus anyone
    // I'm linked to by a request, plus friend-link visitors. Records I can't read yet
    // become an empty "joined" record so requests still show.
    //
    // Reading every record on every change was the slow part (NOD-488): one friend's tap
    // made every listening page download every record it could see. Now a live update
    // re-reads only the row it names. The whole list is read once at the start, and again
    // only when your friend links change (checked when you come back to the tab and every
    // 60 seconds) or every 10 minutes, in case a live update was missed while asleep.
    //
    // If you do this: re-read everyone when one person's row changes
    // Then this happens: each tap by anyone costs every friend a download of every record,
    // and the free plan's monthly data runs out as people add friends.
    watchPeople(cb, onError) {
      const docs = new Map(); // id -> record as last read (yours without its private half)
      let priv = null;        // your private half (0027), joined into your record
      let lastFull = 0;
      let linksSeen = "";

      const deliver = () => {
        const { iAdded, addedMe } = friendLists(links, meId);
        const all = new Map([...docs].map(([id, d]) => [id, { ...d }]));
        for (const id of [...iAdded, ...addedMe, ...extraIds.filter((x) => UUID.test(x))]) {
          if (id !== meId && !all.has(id)) all.set(id, { joinedAt: 1 });
        }
        const rows = [];
        for (const [id, saved] of all) {
          let doc = saved;
          if (id === meId) {
            if (!doc.joinedAt) continue; // brand new: the store joins you and saves
            if (priv) doc = joinPrivate(doc, priv); // your private settings: only you get these
            doc.friends = [...iAdded];
          } else {
            doc.friends = addedMe.has(id) ? [meId] : [];
          }
          rows.push({ id, data: doc });
        }
        cb(rows, { confirmed: true });
      };
      const keep = (r) => docs.set(r.id, r.doc && typeof r.doc === "object" ? { ...r.doc } : {});

      const readAll = async () => {
        const [{ data, error }, , prefs] = await Promise.all([allRows(() => supabase.from("people").select("id, doc"), "id"), readLinks(), readPrefs()]);
        // Without your private half, your settings would look empty and the next save would
        // wipe the real ones, so the whole read waits for the next try instead.
        if (error || prefs.error) { onError?.(error || prefs.error); return; }
        docs.clear();
        for (const r of data || []) keep(r);
        priv = prefs.priv;
        lastFull = Date.now();
        linksSeen = JSON.stringify(links);
        deliver();
      };

      // Only the rows a live update named. A row that doesn't come back can't be seen any
      // more (they unfriended you, or deleted their account), so it's dropped.
      const readSome = async (ids) => {
        if (!lastFull) return readAll();
        const mine = ids.includes(meId);
        const [{ data, error }, prefs] = await Promise.all([
          supabase.from("people").select("id, doc").in("id", ids),
          mine ? readPrefs() : Promise.resolve(null),
        ]);
        if (error || prefs?.error) return; // the next update or check tries again
        for (const id of ids) docs.delete(id);
        for (const r of data || []) keep(r);
        if (prefs) priv = prefs.priv;
        deliver();
      };

      // Friend links aren't live (0028), so they're checked now and then; only a change
      // to them (or a long gap) costs a full read.
      const check = async () => {
        if (!lastFull) return readAll();
        await readLinks();
        if (JSON.stringify(links) !== linksSeen || Date.now() - lastFull > FULL_EVERY_MS) return readAll();
      };

      let timer = null;
      const named = new Set();
      const soon = (id) => {
        if (typeof id === "string") named.add(id);
        clearTimeout(timer);
        timer = setTimeout(() => { const ids = [...named]; named.clear(); if (ids.length) readSome(ids); }, 150);
      };
      refreshPeople = () => { clearTimeout(timer); timer = setTimeout(readAll, 150); };
      readAll();
      // A live update already carries the changed record (as the database rules allow this
      // person to see it). Use it as it is instead of downloading the same row again (cold
      // review H3: that was ~480 KB per friend per tap for a 5,000-movie library).
      // Only when it can't be used (too big for a live update, so Supabase sends it without
      // the record; or a deleted row) is that one row read again.
      // Your own record: what it carries is the public part; your private half (0027) only
      // needs reading again when the change came from another device.
      const onPerson = (change) => {
        const row = change?.new;
        const id = row?.id ?? change?.old?.id;
        if (typeof id !== "string") return;
        const usable = change?.eventType !== "DELETE" && !(change?.errors?.length) && row?.doc && typeof row.doc === "object";
        if (!usable || !lastFull) { soon(id); return; }
        if (id === meId && Date.now() - lastSaved > ECHO_MS) { soon(id); return; } // another device: its private half may have changed too
        keep(row);
        clearTimeout(drawTimer);
        drawTimer = setTimeout(deliver, 50); // several updates at once draw once
      };
      let drawTimer = null;
      supabase.channel("people:people").on("postgres_changes", { event: "*", schema: "public", table: "people" }, onPerson).subscribe();
      rereadOften(check);
    },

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

    // changes: what changed since the server's copy (store/changes.js), or null to send the
    // whole record (a brand-new one). With changes, only those go, through patch_me (0029).
    async saveMe(id, doc, changes = null) {
      const { friends = [], ...rest } = doc;
      if (!prefsRead) await readPrefs(); // what's already saved, so the defaults don't overwrite it
      // Your record goes to people (friends read it); the private half to private_prefs
      // (only you can read it).
      lastSaved = Date.now();
      const { pub, priv } = splitPrivate(rest);
      const privChanged = prefsRead && JSON.stringify(priv) !== prefsSent;
      let sent = false;
      if (changes) {
        const patch = publicPart(changes, pub);
        // Nothing public changed: skip it, unless the private half did (touching your row
        // is what tells your other devices to re-read it).
        if (!patch && !privChanged) sent = true;
        else {
          fail((await supabase.rpc("patch_me", { p: patch || {} })).error);
          sent = true;
        }
      }
      if (!sent) {
        const { error } = await supabase.from("people").update({ doc: pub, updated_at: new Date().toISOString() }).eq("id", id);
        fail(error);
      }
      lastSaved = Date.now();
      if (privChanged) {
        const json = JSON.stringify(priv);
        const r = await supabase.from("private_prefs").upsert({ owner_id: id, doc: priv, updated_at: new Date().toISOString() });
        fail(r.error);
        prefsSent = json;
      }
      // The database decides who can read your record from profiles.profile_visibility,
      // not from your settings, so a change there is copied across.
      const want = rest.settings?.profileVisibility === "everyone" ? "everyone" : "friends";
      if (want !== visibility) {
        const r = await supabase.from("profiles").update({ profile_visibility: want }).eq("id", id);
        if (!r?.error) visibility = want;
      }
      // "Let people find me by name" (NOD-465) lives in profiles too: find_people reads it.
      const findMe = rest.settings?.findable === true;
      if (findMe !== findable) {
        const r = await supabase.from("profiles").update({ findable: findMe }).eq("id", id);
        if (!r?.error) findable = findMe;
      }
      await syncFriends(friends);
    },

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
