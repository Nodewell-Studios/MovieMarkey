// v2: friend links. A friend link is the site address with ?friend=<your account id>.
// Whoever opens it sees you with an Add friend button once they're signed in.
//
// If you do this: rely on ?friend= surviving the Google sign-in trip
// Then this happens: Supabase only sends people back to addresses on its allow list, and
// may drop the ?friend= part, so a new friend lands on the site with no idea who invited them.
// So the link is remembered in this tab before sign-in, and picked up again after.

const KEY = "mm.friendLink";
// Supabase account ids are UUIDs. Anything else in ?friend= is ignored.
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isAccountId = (v) => typeof v === "string" && ACCOUNT_ID.test(v);

// Your friend link, built from the page you're on.
export function friendLinkFor(meId, href) {
  if (!isAccountId(meId)) return null;
  const u = new URL(href);
  u.search = `?friend=${meId}`;
  u.hash = "friends";
  return u.toString();
}

// Before leaving for sign-in: remember who invited you.
export function rememberFriend(href, storage) {
  const id = new URL(href).searchParams.get("friend");
  if (!isAccountId(id)) return;
  try {
    storage?.setItem(KEY, id);
  } catch { /* storage blocked: the link may still survive */ }
}

// After sign-in: who invited you, from the address or from before sign-in. Read once.
// Also remembered for this visit, so the Friends tab can show "<name> invited you".
let invited = null;
export function takeFriend(href, storage) {
  const fromUrl = new URL(href).searchParams.get("friend");
  let saved = null;
  try {
    saved = storage?.getItem(KEY) ?? null;
    storage?.removeItem(KEY);
  } catch { /* ignore */ }
  invited = isAccountId(fromUrl) ? fromUrl : isAccountId(saved) ? saved : null;
  return invited;
}

// Whose friend link you opened this visit, or null.
export const invitedBy = () => invited;
