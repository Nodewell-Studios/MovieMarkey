// Your own record in the database: the public half in people (friends read it) and the
// private half in private_prefs (migration 0027, only you can read it). A save sends only what
// changed, through patch_me (0029).
import { splitPrivate } from "../../logic/private-prefs.js";
import { fail } from "./db-rows.js";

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

export function createMyRecord(core) {
  const { supabase } = core;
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
    const { data, error } = await supabase.from("private_prefs").select("doc").eq("owner_id", core.meId).maybeSingle();
    // A failed read: carry on with the last good copy. With none, stop (see onError below).
    if (error) return prefsLast ? { priv: prefsLast } : { error };
    prefsRead = true;
    prefsLast = data?.doc && typeof data.doc === "object" ? data.doc : {};
    // Only the first read sets what's "already saved". A later read can overlap a save,
    // and then it would hide a change that still needs sending.
    if (prefsSent === null) prefsSent = JSON.stringify(prefsLast);
    return { priv: prefsLast };
  }

  return {
    readPrefs,
    savedAt: () => lastSaved,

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
      await core.syncFriends(friends);
    },
  };
}
