// Private settings (NOD-485, migration 0027_private_prefs.sql).
//
// Your record (people.doc) is what your friends download to see your taste. Some things in
// it are nobody's business but yours: whose friend requests you ignored, your Not interested
// list, your exclude lists and age-rating limit, your taste starter, which sent movies you
// dismissed, and your getting-started notes (welcome card, friends tip, quick start, tutorial;
// NOD-533, migration 0039). On the website those live in their own table,
// private_prefs, which only you can read. This file says which parts move, and splits a
// record in two (to save) and joins it back (after reading).
//
// If you do this: add a new private field to your record
// Then this must happen too: add it here AND to private.pick_private / private.strip_private
// in a new migration, or friends keep getting it (the database strips only what it knows).
//
// If you do this: move entries, profile, badges, diary or tasteSummary here
// Then this happens: friends' Taste pages go blank, because that's what they read.
//
// If you do this: move joinedAt here
// Then this happens: friends' lists can't tell who joined when (Friends logic reads it).
const PRIVATE_KEYS = Object.freeze(["ignored", "hidden", "starter", "seen", "welcomed", "friendTipDone", "blankCanvas", "toured"]);
// Inside settings. profileVisibility and findable stay (they're copied to profiles anyway),
// and so does bellOff (the push server function reads it from your record).
const PRIVATE_SETTINGS = Object.freeze(["exclude", "maxRating", "hideUnrated", "excludeInSearch"]);

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

// One whole record -> { pub, priv }: pub is what friends may see, priv only you.
export function splitPrivate(doc) {
  const pub = { ...(isObj(doc) ? doc : {}) };
  const priv = {};
  for (const k of PRIVATE_KEYS) {
    if (k in pub) {
      priv[k] = pub[k];
      delete pub[k];
    }
  }
  if (isObj(pub.settings)) {
    const settings = { ...pub.settings };
    const mine = {};
    for (const k of PRIVATE_SETTINGS) {
      if (k in settings) {
        mine[k] = settings[k];
        delete settings[k];
      }
    }
    pub.settings = settings;
    if (Object.keys(mine).length) priv.settings = mine;
  }
  return { pub, priv };
}

// The two halves -> one record again. The private half wins where both have a field.
export function joinPrivate(pub, priv) {
  const out = { ...(isObj(pub) ? pub : {}) };
  if (!isObj(priv)) return out;
  for (const k of PRIVATE_KEYS) if (k in priv) out[k] = priv[k];
  if (isObj(priv.settings)) out.settings = { ...(isObj(out.settings) ? out.settings : {}), ...priv.settings };
  return out;
}
