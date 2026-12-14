// Adapter: Supabase (v2, MovieMarkey's own website).
// Same functions as claude-db.js; tables are in supabase/migrations/.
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
import { publicLink } from "../../logic/public-profile.js";
import { splitPrivate, joinPrivate } from "../../logic/private-prefs.js";
const toRows = (data, idKey, map) => (data || []).map((r) => ({ id: r[idKey], data: map(r) }));

// Supabase errors -> the codes the store understands.
function fail(error) {
  if (!error) return;
  // A word from the block list (migration 0032, NOD-497): "try other words", not "sign out".
  if (error.code === "MM001") throw { code: "words", message: error.message };
  if (error.code === "42501" || error.code === "23514" || error.code === "23503" || /row-level security/i.test(error.message || "")) {
    throw { code: "invalid_argument", message: error.message };
  }
  throw { code: "unavailable", message: error.message };
}

// "That table doesn't exist" (a migration that isn't applied to this database yet).
const noTable = (error) => Boolean(error) && (error.code === "42P01" || error.code === "PGRST205");
// Same for a database function (patch_me before migration 0029).
const noFunction = (error) => Boolean(error) && (error.code === "PGRST202" || error.code === "42883");

// Tables that are NOT in live updates (migration 0028). Supabase sends a deleted row's
// key to every listener without checking the database rules (the row is already gone),
// and these tables' keys say who did what: who unfriended whom, whose review went, who
// left a movie night. So the page re-reads them instead: when the tab comes back into
// view, and every 60 seconds while it's open.
//
// If you do this: put one of these tables back in live updates (supabase_realtime)
// Then this happens: anyone signed in can watch other people's unfriends and deletions.
export const QUIET_TABLES = ["friendships", "reviews", "reactions", "movie_night_invites", "list_movies", "challenges", "challenge_members"];
export const QUIET_EVERY_MS = 60_000;
export const FULL_EVERY_MS = 10 * 60_000; // everyone's records, read again at most this often unless links change
export const ECHO_MS = 5_000; // a live update of your record this soon after you saved is your own save coming back
export const QUIET_GAP_MS = 15_000; // tab switches closer together than this don't re-read again
const quietReads = new Set();
let quietTimer = null;
let quietAt = 0;
function rereadQuiet() {
  if (globalThis.document?.visibilityState === "hidden") return; // nobody's looking: skip
  // Flicking between tabs fires focus and visibilitychange over and over. One re-read per
  // 15 seconds is plenty; the 60-second tick still runs on time.
  //
  // If you do this: drop the gap
  // Then this happens: every flick re-downloads friends, reviews and lists (cold review M4).
  if (Date.now() - quietAt < QUIET_GAP_MS) return;
  quietAt = Date.now();
  for (const refresh of quietReads) refresh();
}
function startQuiet() {
  if (quietTimer) return;
  quietTimer = setInterval(rereadQuiet, QUIET_EVERY_MS);
  quietTimer.unref?.(); // in tests (Node), don't keep the process alive
  globalThis.document?.addEventListener?.("visibilitychange", rereadQuiet);
  globalThis.addEventListener?.("focus", rereadQuiet);
}

// Re-reads a query whenever one of its tables changes (realtime), and once now.
// Quiet tables get no live listener; they're re-read on focus and every 60 s instead.
function live(supabase, name, tables, filter, read) {
  let timer = null;
  const refresh = () => { clearTimeout(timer); timer = setTimeout(read, 150); };
  read();
  for (const table of [].concat(tables)) {
    if (QUIET_TABLES.includes(table)) { quietReads.add(refresh); startQuiet(); continue; }
    const opts = { event: "*", schema: "public", table, ...(filter ? { filter } : {}) };
    supabase.channel(`${name}:${table}`).on("postgres_changes", opts, refresh).subscribe();
  }
  return refresh;
}

// Supabase's web API sends at most 1,000 rows per request. Reading a whole table with one
// request silently stops there (the posters table passed 1,000 with the 1,212-movie catalog),
// so whole-table reads go through here, a page at a time, in a fixed order.
//
// If you do this: read a table that can grow past 1,000 rows without allRows
// Then this happens: everything after row 1,000 is quietly missing, with no error.
export const PAGE = 1000;
export async function allRows(makeQuery, orderBy) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await makeQuery().order(orderBy).range(from, from + PAGE - 1);
    if (error) return { data: out, error };
    out.push(...(data || []));
    if (!data || data.length < PAGE) return { data: out, error: null };
  }
}

// Like allRows, but asks for several pages at once instead of one after another. For big
// shared tables (posters: ~10 pages), where waiting for each page in turn took ~10 round trips
// before the first screen had its posters; on a phone on 4G that's well over a second.
export async function allRowsAtOnce(makeQuery, orderBy, width = 6) {
  const out = [];
  for (let from = 0; ; from += PAGE * width) {
    const pages = await Promise.all(Array.from({ length: width }, (_, k) =>
      makeQuery().order(orderBy).range(from + k * PAGE, from + (k + 1) * PAGE - 1)));
    for (const { data, error } of pages) {
      if (error) return { data: out, error };
      out.push(...(data || []));
      if (!data || data.length < PAGE) return { data: out, error: null };
    }
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const otherOf = (link, me) => (link.requester === me ? link.addressee : link.requester);

// Who counts as "added" on each side, from my friendship rows. Same meaning as v1:
// friends when both have added each other; one side only is a request.
export function friendLists(links, me) {
  const iAdded = new Set();
  const addedMe = new Set();
  for (const l of links) {
    const other = otherOf(l, me);
    if (l.requester === me || l.status === "accepted") iAdded.add(other);
    if (l.addressee === me || l.status === "accepted") addedMe.add(other);
  }
  return { iAdded, addedMe };
}

// What to send to the friendships table so it matches my new `friends` list.
export function friendChanges(links, me, wanted) {
  const want = new Set(wanted);
  const out = { send: [], accept: [], remove: [] };
  const linked = new Map(links.map((l) => [otherOf(l, me), l]));
  for (const id of want) {
    if (id === me || !UUID.test(id)) continue;
    const l = linked.get(id);
    if (!l) out.send.push(id);
    else if (l.addressee === me && l.status === "pending") out.accept.push(id);
  }
  for (const [id, l] of linked) {
    if (want.has(id)) continue;
    // A request someone sent me stays (Ignore hides it); anything else I've stopped wanting goes.
    if (l.requester === me || l.status === "accepted") out.remove.push(l);
  }
  return out;
}

// Custom lists (migration 0011): every list the database lets me see, each joined with
// its movies, oldest first. With { owner }, only that person's lists.
// Kept apart from the adapter so another page (a public profile, say) can reuse it.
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
  let meId = null;
  let links = [];
  let refreshPeople = () => {};
  let visibility = null; // last "who can see my profile" sent to the profiles table
  let findable = null;   // last "let people find me by name" sent to the profiles table
  let refreshNights = () => {};
  let tidied = false; // my old movie nights are erased once per visit
  let refreshLists = () => {};
  // Private settings (migration 0027, logic/private-prefs.js). prefsTable: null = not read
  // yet, false = the table isn't there (before 0027: everything stays in your record, like
  // before), true = it is. prefsSent: the private half as last read or saved, so a save
  // that didn't change it doesn't send it again.
  //
  // If you do this: save the private half before it has been read once
  // Then this happens: the empty defaults overwrite your real settings.
  // prefsLast: the private half from the last good read, used if a later read fails.
  let prefsTable = null;
  // false once patch_me turned out to be missing (migration 0029 not applied yet).
  let patchOn = true;
  let prefsSent = null;
  let lastSaved = 0; // when this device last saved your record: its live update is just our own echo
  let prefsLast = null;
  async function readPrefs() {
    const { data, error } = await supabase.from("private_prefs").select("doc").eq("owner_id", meId).maybeSingle();
    if (noTable(error)) { prefsTable = false; return { priv: null }; }
    // A failed read: carry on with the last good copy. With none, stop (see onError below).
    if (error) return prefsLast ? { priv: prefsLast } : { error };
    prefsTable = true;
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

  return {
    kind: "shared",
    platform: "web",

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
      quietReads.add(check);
      startQuiet();
    },

    watchReviews(personId, cb) {
      live(supabase, `reviews:${personId}`, "reviews", `person_id=eq.${personId}`, async () => {
        const { data, error } = await supabase.from("reviews").select("movie_id, text, at").eq("person_id", personId);
        if (!error) cb(toRows(data, "movie_id", (r) => ({ text: r.text, at: r.at })));
      });
    },

    watchSentTo(personId, toId, cb) {
      live(supabase, `recs:${personId}`, "recs", `to_id=eq.${toId}`, async () => {
        const { data, error } = await supabase.from("recs").select("id, to_id, movie_id, note, at").eq("from_id", personId).eq("to_id", toId);
        if (!error) cb(toRows(data, "id", (r) => ({ to: r.to_id, movieId: r.movie_id, note: r.note, at: r.at })));
      });
    },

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
    async react(id, r) {
      const { error } = await supabase.from("reactions").upsert(
        { from_id: id, to_id: r.to, movie_id: r.movieId, target: r.target, kind: r.kind, at: r.at },
        { onConflict: "from_id,to_id,movie_id,target" });
      fail(error);
    },
    async unreact(id, r) {
      const { error } = await supabase.from("reactions").delete()
        .eq("from_id", id).eq("to_id", r.to).eq("movie_id", r.movieId).eq("target", r.target);
      fail(error);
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
      if (prefsTable === null) await readPrefs(); // learn whether private_prefs is there yet
      // Your record goes to people (friends read it); the private half to private_prefs
      // (only you can read it). Before 0027 there's no private_prefs, so it all goes to people.
      lastSaved = Date.now();
      const { pub, priv } = prefsTable === false ? { pub: rest, priv: null } : splitPrivate(rest);
      const privChanged = Boolean(priv && prefsTable) && JSON.stringify(priv) !== prefsSent;
      let sent = false;
      if (changes && patchOn) {
        const patch = publicPart(changes, pub);
        // Nothing public changed: skip it, unless the private half did (touching your row
        // is what tells your other devices to re-read it).
        if (!patch && !privChanged) sent = true;
        else {
          const { error } = await supabase.rpc("patch_me", { p: patch || {} });
          if (noFunction(error)) patchOn = false; // before 0029: the whole record, like before
          else { fail(error); sent = true; }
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
      // Before migration 0018 the column doesn't exist; that error is ignored.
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

    async sendRec(id, rec, { title = "" } = {}) {
      const { error } = await supabase.from("recs").insert({ from_id: id, to_id: rec.to, movie_id: rec.movieId, note: rec.note, at: rec.at });
      fail(error);
      ping({ kind: "sent", to: rec.to, movieId: rec.movieId, title });
    },

    // ---- movie nights (migration 0009) ----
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
          const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
          const old = (nights.data || []).filter((n) => n.host_id === meId && Date.parse(n.starts_at) < dayAgo).map((n) => n.id);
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

    // ---- custom lists (migration 0011) ----
    // Mine and my friends'. The list's id is made in the page, so a new list and its
    // first movie can be saved without reading anything back.
    watchLists(cb, onError) {
      refreshLists = live(supabase, "lists", ["lists", "list_movies"], null, async () => {
        const { data, error } = await readLists(supabase);
        if (error) { onError?.(error); return; }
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
    // Nobody signed in can write to the shared movie list (migration 0035): a movie is
    // added by the movies server function, and only one it finds on TMDB (addFromTmdb).
    //
    // If you do this: insert into movies from the page again
    // Then this happens: "permission denied", and the movie isn't added.
    async saveMovie() {
      throw { code: "unavailable", message: "Find the movie on TMDB to add it." };
    },
    // "Find it on TMDB": up to 10 matches, [{ tmdbId, title, year, posterPath }].
    async findMovies(query) {
      const { data, error } = await supabase.functions.invoke("movies", { body: { search: String(query).slice(0, 100) } });
      if (error) throw { code: "unavailable" };
      return Array.isArray(data?.results) ? data.results : [];
    },
    // Adds one TMDB movie to everyone's list (the server checks it and saves it).
    // Returns { movie, posterPath, tmdbId }.
    async addFromTmdb(tmdbId) {
      const { data, error } = await supabase.functions.invoke("movies", { body: { tmdbId } });
      if (error) {
        let message = "";
        try { message = (await error.context?.json?.())?.error ?? ""; } catch { /* no answer body */ }
        throw { code: "unavailable", message: typeof message === "string" ? message.slice(0, 120) : "" };
      }
      return data;
    },

    async getDetails(movieId) {
      const { data, error } = await supabase.from("details").select("doc").eq("movie_id", movieId).maybeSingle();
      fail(error);
      return data?.doc ?? null;
    },

    // ---- Certified Original (migration 0017) ----
    // Your place among the first 100 people to join (1..100), or null. Only your own place.
    async originalNumber() {
      const { data, error } = await supabase.rpc("my_original_number");
      fail(error);
      return Number.isInteger(data) ? data : null;
    },

    // ---- public profile link (migration 0014, NOD-443) ----
    // Your own row only (the database shows nobody else theirs). null = the link is off.
    async readPublic(id) {
      const { data, error } = await supabase.from("public_profiles").select("handle, favs, genres, badges, accent, watched").eq("owner_id", id).maybeSingle();
      fail(error);
      return data ?? null;
    },
    // Turn it on, or update the copy strangers see. A handle someone else has is "taken".
    async savePublic(id, row) {
      const { error } = await supabase.from("public_profiles")
        .upsert({ owner_id: id, handle: row.handle, favs: row.favs, genres: row.genres, badges: row.badges, accent: row.accent, watched: row.watched }, { onConflict: "owner_id" });
      if (error?.code === "23505") throw { code: "taken" };
      fail(error);
    },
    // Turn it off: the row is deleted, so the link stops working at once.
    async deletePublic(id) {
      fail((await supabase.from("public_profiles").delete().eq("owner_id", id)).error);
    },

    // ---- feedback (migration 0016) ----
    // Goes to the MovieMarkey team. The database allows 5 a day; past that it says
    // "feedback_limit", which comes back as { code: "limit" }.
    // ---- phone pop-ups (migration 0019, supabase/functions/push) ----
    // The server's public key, so this device can sign up with its push service.
    // null = pop-ups aren't set up on the server (no function or no key yet).
    async pushKey() {
      try {
        const { data, error } = await supabase.functions.invoke("push", { body: { key: true } });
        return !error && typeof data?.key === "string" ? data.key : null;
      } catch { return null; }
    },
    async savePushDevice(id, { endpoint, p256dh, auth }) {
      fail((await supabase.from("push_subs").upsert({ endpoint, person_id: id, p256dh, auth }, { onConflict: "endpoint", ignoreDuplicates: true })).error);
    },
    async forgetPushDevice(id, endpoint) {
      const { error } = await supabase.from("push_subs").delete().eq("person_id", id).eq("endpoint", endpoint);
      if (!noTable(error)) fail(error);
    },

    async sendFeedback(id, { stars, text }) {
      const { error } = await supabase.from("feedback").insert({ person_id: id, stars, text, app_version: "web" });
      if (error && /feedback_limit/.test(error.message || "")) throw { code: "limit" };
      fail(error);
    },

    // Contact us (migration 0021): same table, kind says what it is, no stars.
    async sendContact(id, { kind, text }) {
      const { error } = await supabase.from("feedback").insert({ person_id: id, kind, text, app_version: "web" });
      if (error && /feedback_limit/.test(error.message || "")) throw { code: "limit" };
      fail(error);
    },

    // Your sign-in account itself is deleted separately (Supabase auth), which also
    // cascades to everything here.
    async deleteAllMine(id) {
      fail((await supabase.from("reviews").delete().eq("person_id", id)).error);
      // Replies you wrote, then the movies you sent (which takes the replies under them too).
      fail((await supabase.from("rec_replies").delete().eq("from_id", id)).error);
      fail((await supabase.from("recs").delete().eq("from_id", id)).error);
      // Movie nights: the ones I host go (with their guest lists and chats), I leave the
      // ones I was invited to, and what I said in any of them is erased.
      fail((await supabase.from("movie_night_comments").delete().eq("person_id", id)).error);
      fail((await supabase.from("movie_night_invites").delete().eq("person_id", id)).error);
      fail((await supabase.from("movie_nights").delete().eq("host_id", id)).error);
      // My lists (their movies go with them).
      fail((await supabase.from("lists").delete().eq("owner_id", id)).error);
      // Reactions I left, and the ones friends left on my updates.
      fail((await supabase.from("reactions").delete().eq("from_id", id)).error);
      fail((await supabase.from("reactions").delete().eq("to_id", id)).error);
      // Challenges (removed from the site in Dec 2026; old ones stay until the tables are dropped):
      // the ones I host go (with everyone's place in them), and I leave the rest.
      // Where the challenges tables don't exist yet (before 0013 is applied) there's nothing to erase.
      for (const [table, col] of [["challenge_members", "person_id"], ["challenges", "host_id"]]) {
        const { error } = await supabase.from(table).delete().eq(col, id);
        if (!noTable(error)) fail(error);
      }
      fail((await supabase.from("public_profiles").delete().eq("owner_id", id)).error); // the public link stops working
      // Devices you turned phone pop-ups on for. Before 0019 is applied there are none.
      { const { error } = await supabase.from("push_subs").delete().eq("person_id", id); if (!noTable(error)) fail(error); }
      // Feedback you sent the team. Before 0016 is applied there's none to erase.
      { const { error } = await supabase.from("feedback").delete().eq("person_id", id); if (!noTable(error)) fail(error); }
      // People I blocked. Before 0018 is applied there's no list to erase.
      { const { error } = await supabase.from("blocks").delete().eq("blocker", id); if (!noTable(error)) fail(error); }
      // Private settings (0027). Before it's applied there's no table, and nothing in it.
      { const { error } = await supabase.from("private_prefs").delete().eq("owner_id", id); if (!noTable(error)) fail(error); }
      prefsSent = null;
      prefsLast = null;
      fail((await supabase.from("people").update({ doc: {} }).eq("id", id)).error);
      for (const l of links) await supabase.from("friendships").delete().eq("requester", l.requester).eq("addressee", l.addressee);
      links = [];
    },

    // "Copy my data": everything saved about you that isn't already in your record or
    // your reviews. Each part is read on its own, so one that can't be read is named in
    // couldNotRead and the others still come through.
    //
    // If you do this: add a table that holds something about a person
    // Then this must happen too: read it here, or "Copy my data" stops matching the
    // privacy policy ("See everything we hold about you").
    async exportExtras(id) {
      const out = { couldNotRead: [] };
      const part = async (name, read) => {
        try { out[name] = await read(); } catch { out.couldNotRead.push(name); }
      };
      // allRows reads page after page, so nothing past the first 1,000 rows is left out.
      const rows = async (makeQuery, orderBy) => { const { data, error } = await allRows(makeQuery, orderBy); if (error) throw error; return data || []; };

      await Promise.all([
        part("account", async () => {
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
        }),
        part("friendLinks", async () => {
          const [sent, got] = await Promise.all([
            rows(() => supabase.from("friendships").select("addressee, status, created_at").eq("requester", id), "addressee"),
            rows(() => supabase.from("friendships").select("requester, status, created_at").eq("addressee", id), "requester"),
          ]);
          return [
            ...sent.map((l) => ({ person: l.addressee, startedBy: "me", status: l.status, at: l.created_at ?? null })),
            ...got.map((l) => ({ person: l.requester, startedBy: "them", status: l.status, at: l.created_at ?? null })),
          ];
        }),
        part("recommendationsSent", async () =>
          (await rows(() => supabase.from("recs").select("id, to_id, movie_id, note, at").eq("from_id", id), "id"))
            .map((r) => ({ id: r.id, to: r.to_id, movieId: r.movie_id, note: r.note || "", at: r.at }))),
        // Sent TO you: a friend wrote these, but they're rows about you, so they're in your copy.
        part("recommendationsReceived", async () =>
          (await rows(() => supabase.from("recs").select("id, from_id, movie_id, note, at").eq("to_id", id), "id"))
            .map((r) => ({ id: r.id, from: r.from_id, movieId: r.movie_id, note: r.note || "", at: r.at }))),
        // Movie notes: every reply under a movie you sent or were sent, yours and your friend's.
        part("movieNoteReplies", async () =>
          (await rows(() => supabase.from("rec_replies").select("id, rec_id, from_id, text, at"), "id"))
            .map((r) => ({ onSentMovie: r.rec_id, from: r.from_id, text: r.text, at: r.at }))),
        // Reactions: the ones you left on friends' updates, and the ones friends left on yours.
        part("reactions", async () => {
          const all = await rows(() => supabase.from("reactions").select("from_id, to_id, movie_id, target, kind, at"), "at");
          const row = (r, who) => ({ [who]: who === "to" ? r.to_id : r.from_id, movieId: r.movie_id, on: r.target === "review" ? "review" : "watched or marked", reaction: r.kind, at: r.at });
          return {
            iLeft: all.filter((r) => r.from_id === id).map((r) => row(r, "to")),
            onMyUpdates: all.filter((r) => r.to_id === id).map((r) => row(r, "from")),
          };
        }),
        // Movie nights I host (with who I invited and their answers), nights I'm invited
        // to (with my answer), and everything I wrote in a night's chat.
        part("movieNights", async () => {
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
        }),
        // My lists: each name, when it was made, and its movies with when each was added.
        // Only mine: friends' lists are theirs.
        part("lists", async () => {
          const { data, error } = await readLists(supabase, { owner: id });
          if (error) throw error;
          return data.map(({ id: listId, data: l }) => ({
            id: listId, name: l.name, madeAt: l.at ? new Date(l.at).toISOString() : null,
            movies: l.movies.slice().sort((a, b) => a.at - b.at).map((m) => ({ movieId: m.id, addedAt: m.at ? new Date(m.at).toISOString() : null })),
          }));
        }),
        // Challenges I host (with who's in them), and my place in every challenge I'm in:
        // my answer, my count and when I finished.
        part("challenges", async () => {
          let hosted, mine;
          try {
            [hosted, mine] = await Promise.all([
              rows(() => supabase.from("challenges").select("id, name, kind, target, goal, starts_on, ends_on, created_at").eq("host_id", id), "id"),
              rows(() => supabase.from("challenge_members").select("challenge_id, status, progress, finished_at").eq("person_id", id), "challenge_id"),
            ]);
          } catch (e) {
            if (noTable(e)) return { hosting: [], myPlaces: [] }; // no challenges here yet, so none are held
            throw e;
          }
          const ids = hosted.map((c) => c.id);
          const people = ids.length ? await rows(() => supabase.from("challenge_members").select("challenge_id, person_id, status").in("challenge_id", ids), "challenge_id") : [];
          return {
            hosting: hosted.map((c) => ({
              id: c.id, name: c.name || "", kind: c.kind, target: c.target || "", goal: c.goal, firstDay: c.starts_on, lastDay: c.ends_on, madeAt: c.created_at ?? null,
              people: people.filter((p) => p.challenge_id === c.id && p.person_id !== id).map((p) => ({ person: p.person_id, status: p.status })),
            })),
            myPlaces: mine.map((m) => ({ challenge: m.challenge_id, status: m.status, count: m.progress, finishedAt: m.finished_at ?? null })),
          };
        }),
        // The public profile link, if it's on: the handle and the copy strangers see.
        part("publicProfile", async () => {
          const { data, error } = await supabase.from("public_profiles").select("handle, favs, genres, badges, accent, watched, updated_at").eq("owner_id", id).maybeSingle();
          if (error) throw error;
          return data ? { on: true, link: publicLink(data.handle), ...data } : { on: false };
        }),
        // Feedback and Contact us messages you sent the MovieMarkey team: the kind, stars (feedback only), what you wrote, and when.
        part("feedbackSent", async () => {
          try {
            return (await rows(() => supabase.from("feedback").select("*").eq("person_id", id), "id")) // * so it works before 0021 adds "kind"
              .map((f) => ({ kind: f.kind || "feedback", stars: f.stars ?? null, text: f.text || "", at: f.created_at }));
          } catch (e) {
            if (noTable(e)) return []; // no feedback table here yet, so none is held
            throw e;
          }
        }),
        part("moviesAdded", async () =>
          (await rows(() => supabase.from("movies").select("id, doc").eq("added_by", id), "id")).map((r) => r.doc ?? { id: r.id })),
        part("blocked", async () => {
          const { data, error } = await supabase.from("blocks").select("blocked, at").eq("blocker", id);
          if (noTable(error)) return [];
          if (error) throw error;
          return (data || []).map((b) => ({ person: b.blocked, at: b.at ?? null }));
        }),
        part("popUpDevices", async () => {
          try { return (await rows(() => supabase.from("push_subs").select("endpoint, created_at").eq("person_id", id), "endpoint")); }
          catch (e) { if (noTable(e)) return []; throw e; }
        }),
        part("markeyUsage", async () => rows(() => supabase.from("markey_usage").select("*").eq("user_id", id), "user_id")),
        // Only the tv server function can read the TV table, so it's asked. An older copy
        // of that function answers with just the count; the newer one adds the dates.
        part("linkedTvs", async () => {
          const { data, error } = await supabase.functions.invoke("tv", { body: { action: "devices" } });
          if (error) throw error;
          const tvs = Array.isArray(data?.tvs) ? data.tvs.map((t) => ({ linkedAt: t.linkedAt ?? null, lastOpened: t.lastOpened ?? null })) : null;
          return { count: tvs ? tvs.length : Number(data?.count) || 0, ...(tvs ? { tvs } : {}) };
        }),
      ]);
      if (!out.couldNotRead.length) delete out.couldNotRead;
      return out;
    },

    // Posters: a shared table filled in by the movies server function.
    // Both return { posters: { movieId: path or null }, tmdbIds: { movieId: TMDB number } }.
    // Only the movies asked for (the ones people added): the built-in movies' posters come
    // inside the movie file (NOD-501).
    //
    // If you do this: read the whole posters table again
    // Then this happens: every open downloads ~1 MB from Supabase (cold review H2).
    async getPosters(ids = []) {
      const want = ids.filter((id) => typeof id === "string").slice(0, 2000);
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
    // An older server that doesn't know this ask answers with an error: treated as "none".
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
        try { message = (await error.context?.json?.())?.error ?? ""; } catch { /* no answer body */ }
        throw { code: "unavailable", message: typeof message === "string" ? message.slice(0, 120) : "" };
      }
      return data;
    },

    // In v2 the server writes details (supabase/functions/movies), so this does nothing.
    async saveDetails() {},

    // Your name and picture, the only columns of profiles you may change besides who
    // can see you (migration 0001 grants exactly those).
    async saveProfile(id, { name, avatarUrl }) {
      const { error } = await supabase.from("profiles").update({ display_name: name, avatar_url: avatarUrl || null }).eq("id", id);
      fail(error);
    },
    async signInPhoto() {
      const { data } = await supabase.auth.getUser();
      const meta = data?.user?.user_metadata || {};
      const url = meta.avatar_url || meta.picture || "";
      return typeof url === "string" && url.startsWith("https://") ? url : "";
    },

    // Find people by name (NOD-465): the database answers with up to 10 people who turned
    // "Let people find me by name" on, never anyone blocked either way.
    async findPeople(q) {
      const { data, error } = await supabase.rpc("find_people", { q });
      if (error) throw { code: noTable(error) || error.code === "PGRST202" ? "not_ready" : "unavailable" };
      return (data || []).map((p) => ({ id: p.id, name: p.display_name || "", avatarUrl: p.avatar_url || "" }));
    },

    // Blocking (NOD-465). Only you can read your own list; the database does the rest
    // (supabase/migrations/0018_block_and_find.sql): the friendship ends, and they can't
    // see you, find you or send you a request.
    async blockedList() {
      const { data, error } = await supabase.from("blocks").select("blocked, at").eq("blocker", meId);
      if (error) throw { code: noTable(error) ? "not_ready" : "unavailable" };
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
        let { data, error } = await supabase.rpc("profile_cards", { ids: part });
        // Before migration 0022 the function doesn't exist yet: read the table the old way.
        if (error) ({ data, error } = await supabase.from("profiles").select("id, display_name, avatar_url").in("id", part));
        if (error) return {};
        rows.push(...(data || []));
      }
      return Object.fromEntries(rows.map((p) => [p.id, { id: p.id, name: p.display_name || "", avatarUrl: p.avatar_url || "" }]));
    },
  };
}
