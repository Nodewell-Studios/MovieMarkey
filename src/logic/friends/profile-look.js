// Your display name and picture (NOD-461): checked here before they're saved to the
// profiles table, so every friend's screen gets something sensible.
//
// If you do this: raise NAME_MAX past 60
// Then this happens: the database refuses the save (profiles.display_name is at most 60).

import { LIMITS } from "../limits.js";

export const NAME_MAX = LIMITS.displayName.max;

// Spaces squashed, invisible control characters dropped.
const cleanDisplayName = (v) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();

// The only places a profile picture may come from: MovieMarkey's own drawn pictures and
// Google's photo server (the photo from a Google sign-in). The database holds the same
// rule (supabase/migrations/0022_lock_names.sql, private.avatar_ok).
//
// If you do this: show any https picture address someone saved
// Then this happens: a stranger sets theirs to a picture on their own server and sends you
// a friend request. Your browser loads it, and their server learns your IP address and
// when you were online: a tracking picture.
const PHOTO_HOSTS = /^https:\/\/(moviemarkey\.com\/av\/[a-z0-9-]+|lh[0-9]\.googleusercontent\.com\/[A-Za-z0-9_=/.-]+)$/;
export const safePhoto = (url) => (typeof url === "string" && url.length <= 500 && PHOTO_HOSTS.test(url) ? url : "");

// { name, avatarUrl } -> the same, cleaned, or null if the name is empty or too long.
// avatarUrl is "" (your initial), a drawn picture's address, or your sign-in photo;
// anything else becomes "" (the database refuses it too).
export function validProfileLook({ name, avatarUrl } = {}) {
  const n = cleanDisplayName(name);
  if (!n || n.length > NAME_MAX) return null;
  return { name: n, avatarUrl: safePhoto(avatarUrl) };
}
