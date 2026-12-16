// Where data is saved: MovieMarkey's Supabase database. Not signed in? Throws
// { code: "not_signed_in" } and the app shows the sign-in screen.
//
// Tests run this real page in a pretend browser (tests/test-site.js) and hand it a pretend
// database through window.mmTestDb, because tests can't sign in to Supabase. Nothing on the
// real site sets it, and only a script already running inside the page could.
// If you do this: delete the mmTestDb line
// Then this happens: every test that opens the page lands on the sign-in screen and fails.
import { supabase, tabStorage, auth } from "./auth.js";
import { takeFriend } from "../shared/friend-link.js";
import { createSupabaseAdapter } from "./adapters/supabase.js";
import { readCopy, createOfflineAdapter, keepCopy, pendingFor, clearPending } from "./offline.js";

export async function chooseAdapter() {
  if (typeof window.mmTestDb === "function") return window.mmTestDb();
  // No internet, and this device has a copy of your movies? Open from the copy
  // (store/offline.js). Without a copy you get the sign-in screen, which says you're offline.
  const copy = readCopy();
  if (copy && navigator.onLine === false) return createOfflineAdapter(copy);
  const { data } = await supabase.auth.getSession(); // also finishes a sign-in that just came back
  const url = new URL(location.href);
  // Came back from a password reset email? Remember it in this tab: if 2FA is on, the
  // code step comes first and reloads the page, which would lose ?reset=1.
  const store = tabStorage();
  if (url.searchParams.has("reset")) {
    try {
      store?.setItem("moviemarkey:reset", "1");
    } catch { /* blocked */ }
  }
  if (url.searchParams.has("code") || url.searchParams.has("reset")) {
    url.searchParams.delete("code");
    url.searchParams.delete("reset");
    history.replaceState(null, "", url.toString());
  }
  if (!data?.session) throw { code: "not_signed_in" };
  // 2FA on and the code not typed yet: the database would refuse everything (migration 0015).
  if (await auth.email.needsCode()) throw { code: "needs_code" };
  let resetting = false;
  try {
    resetting = store?.getItem("moviemarkey:reset") === "1";
    store?.removeItem("moviemarkey:reset");
  } catch { /* blocked */ }
  if (resetting) throw { code: "new_password" };
  // Opened a friend link (?friend=<their id>)? Show that person so you can add them.
  const friend = takeFriend(url.toString(), tabStorage());
  const adapter = createSupabaseAdapter(supabase, { extraIds: friend ? [friend] : [] });
  return Object.assign(adapter, { keepCopy, pendingFor, clearPending });
}
