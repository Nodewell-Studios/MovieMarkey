// Everyone's records in the database: yours, your friends' and anyone linked to you by a
// request or a friend link, with each person's `friends` rebuilt from the friendships table.
import { joinPrivate } from "../../logic/private-prefs.js";
import { allRows } from "./db-rows.js";
import { rereadOften } from "./quiet-reads.js";
import { UUID, friendLists } from "./friend-links.js";

const FULL_EVERY_MS = 10 * 60_000; // everyone's records, read again at most this often unless links change
const ECHO_MS = 5_000; // a live update of your record this soon after you saved is your own save coming back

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
export function watchPeople(core, cb, onError) {
  const { supabase, extraIds } = core;
  const docs = new Map(); // id -> record as last read (yours without its private half)
  let priv = null;        // your private half (0027), joined into your record
  let lastFull = 0;
  let linksSeen = "";

  const deliver = () => {
    const { iAdded, addedMe } = friendLists(core.links, core.meId);
    const all = new Map([...docs].map(([id, d]) => [id, { ...d }]));
    for (const id of [...iAdded, ...addedMe, ...extraIds.filter((x) => UUID.test(x))]) {
      if (id !== core.meId && !all.has(id)) all.set(id, { joinedAt: 1 });
    }
    const rows = [];
    for (const [id, saved] of all) {
      let doc = saved;
      if (id === core.meId) {
        if (!doc.joinedAt) continue; // brand new: the store joins you and saves
        if (priv) doc = joinPrivate(doc, priv); // your private settings: only you get these
        doc.friends = [...iAdded];
      } else {
        doc.friends = addedMe.has(id) ? [core.meId] : [];
      }
      rows.push({ id, data: doc });
    }
    cb(rows, { confirmed: true });
  };
  const keep = (r) => docs.set(r.id, r.doc && typeof r.doc === "object" ? { ...r.doc } : {});

  const readAll = async () => {
    const [{ data, error }, , prefs] = await Promise.all([allRows(() => supabase.from("people").select("id, doc"), "id"), core.readLinks(), core.readPrefs()]);
    // Without your private half, your settings would look empty and the next save would
    // wipe the real ones, so the whole read waits for the next try instead.
    if (error || prefs.error) {
      onError?.(error || prefs.error);
      return;
    }
    docs.clear();
    for (const r of data || []) keep(r);
    priv = prefs.priv;
    lastFull = Date.now();
    linksSeen = JSON.stringify(core.links);
    deliver();
  };

  // Only the rows a live update named. A row that doesn't come back can't be seen any
  // more (they unfriended you, or deleted their account), so it's dropped.
  const readSome = async (ids) => {
    if (!lastFull) return readAll();
    const mine = ids.includes(core.meId);
    const [{ data, error }, prefs] = await Promise.all([
      supabase.from("people").select("id, doc").in("id", ids),
      mine ? core.readPrefs() : Promise.resolve(null),
    ]);
    if (error || prefs?.error) return; // the next update or check tries again
    for (const id of ids) docs.delete(id);
    for (const r of data || []) keep(r);
    if (prefs) priv = prefs.priv;
    deliver();
  };

  // Friend core.links aren't live (0028), so they're checked now and then; only a change
  // to them (or a long gap) costs a full read.
  const check = async () => {
    if (!lastFull) return readAll();
    await core.readLinks();
    if (JSON.stringify(core.links) !== linksSeen || Date.now() - lastFull > FULL_EVERY_MS) return readAll();
  };

  let timer = null;
  const named = new Set();
  const soon = (id) => {
    if (typeof id === "string") named.add(id);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const ids = [...named];
      named.clear();
      if (ids.length) readSome(ids);
    }, 150);
  };
  core.setRefreshPeople(() => {
    clearTimeout(timer);
    timer = setTimeout(readAll, 150);
  });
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
    if (!usable || !lastFull) {
      soon(id);
      return;
    }
    if (id === core.meId && Date.now() - core.savedAt() > ECHO_MS) {
      // another device: its private half may have changed too
      soon(id);
      return;
    }
    keep(row);
    clearTimeout(drawTimer);
    drawTimer = setTimeout(deliver, 50); // several updates at once draw once
  };
  let drawTimer = null;
  supabase.channel("people:people").on("postgres_changes", { event: "*", schema: "public", table: "people" }, onPerson).subscribe();
  rereadOften(check);
}
