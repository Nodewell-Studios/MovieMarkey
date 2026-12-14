// v2: signing in with Google or email + password (store/auth-email.js), through Supabase.
// The build uses this file in place of auth.js for the website (build.mjs).
//
// If you do this: switch flowType back to "implicit"
// Then this happens: the sign-in answer comes back in the #part of the address, which is
// where MovieMarkey keeps the tab you're on, and the two fight.
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../v2/config.js";
import { rememberFriend } from "../v2/friend-link.js";
import { emailAuth } from "./auth-email.js";
import { PROVIDER } from "../logic/sign-in.js";

// This tab's storage, or null where the browser blocks it.
export function tabStorage() {
  try { return window.sessionStorage; } catch { return null; }
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Where Google or an email link sends you back: this page, keeping ?friend= if
// you came from a friend link. A password reset link adds ?reset=1 (connect-v2.js reads it).
function backHere({ reset = false } = {}) {
  const u = new URL(location.href);
  u.hash = "";
  u.searchParams.delete("code");
  u.searchParams.delete("reset");
  if (reset) u.searchParams.set("reset", "1");
  return u.toString();
}

export const auth = {
  available: true,
  async signIn(provider = "google") {
    rememberFriend(location.href, tabStorage());
    const name = PROVIDER[provider] || "google";
    const { error } = await supabase.auth.signInWithOAuth({ provider: name, options: { redirectTo: backHere() } });
    if (error) throw error;
  },
  // Email + password and 2FA codes.
  email: emailAuth(supabase, { backHere }),
  // Before leaving for an email link: keep ?friend= for after, like signIn does.
  remember() { rememberFriend(location.href, tabStorage()); },
  async signOut() {
    await supabase.auth.signOut();
    location.reload();
  },
  // The TV app (Roku): link a TV by its code, count linked TVs, unlink them all.
  // action: "claim" (with code), "devices" or "unlink". See supabase/functions/tv.
  async tv(action, extra = {}) {
    const { data, error } = await supabase.functions.invoke("tv", { body: { action, ...extra } });
    if (error) {
      // The server's own message ("That code didn't work...") is more useful than "non-2xx".
      let msg = "";
      try { msg = (await error.context?.json?.())?.error || ""; } catch { /* not JSON */ }
      throw new Error(msg || "Couldn't reach MovieMarkey. Try again in a minute.");
    }
    return data;
  },
  // Deletes your sign-in account on the server. The database then deletes everything
  // that belongs to it (every table points at your account with "on delete cascade").
  // The server deletes only within 10 minutes of a real sign-in (NOD-487). Otherwise it
  // answers { again: true }, and this throws { code: "sign_in_again" }.
  async deleteAccount() {
    const { error } = await supabase.functions.invoke("movies", { body: { deleteAccount: true } });
    if (error) {
      let again = false;
      try { again = (await error.context?.json?.())?.again === true; } catch { /* not JSON */ }
      throw again ? Object.assign(new Error("Sign in again first."), { code: "sign_in_again" }) : error;
    }
    await supabase.auth.signOut();
  },
  // "Sign in again" to delete: remember it in this tab (it survives Google's round trip),
  // then sign out. Once you're back in, takeDeleteAgain() says to open the delete box.
  // If you do this: keep the flag in localStorage instead
  // Then this happens: it lingers, and a later sign-in on this device opens "Delete your account".
  deleteAgain() {
    try { tabStorage()?.setItem("moviemarkey:delete-again", String(Date.now())); } catch { /* blocked */ }
  },
  takeDeleteAgain() {
    try {
      const s = tabStorage();
      const at = Number(s?.getItem("moviemarkey:delete-again"));
      s?.removeItem("moviemarkey:delete-again");
      return at > 0 && Date.now() - at < 15 * 60_000; // an old, abandoned try doesn't count
    } catch { return false; }
  },
};
