// How the app gets going (ui/app/app.js uses these): the built-in movies, friends' names, and
// what happens once the store has its first answer (signed in, signed out, or a 2FA step).
import { loadCatalog } from "../../data/movies.js";
import { auth } from "../../store/auth.js";

const $ = (s) => document.querySelector(s);

// The built-in movies. On the website they download next to the page (data/movies-file.js);
// nothing after sign-in is drawn until they're here, so no screen ever shows an empty catalog.
// If you do this: draw the tabs before the movies arrive
// Then this happens: Home flashes empty rows, and anything worked out from them is wrong.
//   ready   they're here         asked   load() has run   failed   the download failed
export function createCatalog(render) {
  const c = { ready: false, failed: false, asked: false };
  c.load = () => {
    c.asked = true;
    if (c.failed) $("#note").hidden = true; // trying again: the old "couldn't load" note goes
    c.failed = false;
    // Only a failed download counts as failed: a drawing problem afterwards is not the movies' fault.
    loadCatalog().then(() => {
      c.ready = true;
    }, () => {
      c.failed = true;
      // Try again when the internet comes back (app.js's "online" handler reloads offline copies).
      window.addEventListener("online", c.load, { once: true });
    }).then(render);
  };
  // The tabs aren't drawn yet, so the note is put up here directly.
  c.note = () => {
    $("#note-text").textContent = "MovieMarkey couldn't load its movies. Check your connection, then reload the page to try again.";
    $("#note-reload").hidden = false;
    $("#note").hidden = false;
  };
  // Asked for right away when someone is signed in (the page's head already started it);
  // a new visitor on the sign-in screen only downloads them after signing in (app.js draw).
  if (window.mmMovies) c.load();
  return c;
}

// Friends' names: looked up from sign-in each time, never saved.
export function createNameLookup(store, render) {
  const profiles = new Map();
  const asking = new Set();
  function lookUpNames(ids) {
    const missing = ids.filter((id) => !profiles.has(id) && !asking.has(id));
    if (!missing.length) return;
    missing.forEach((id) => asking.add(id));
    store.names(missing)
      .then((ps) => {
        for (const id of missing) profiles.set(id, ps?.[id] || {});
        render();
      })
      .catch(() => {})
      .finally(() => missing.forEach((id) => asking.delete(id)));
  }
  return { profiles, lookUpNames };
}

// The store's first answer: signed in (maybe back to finish deleting your account), signed
// out, or a 2FA code or new password still to come.
export function startStore({ store, ui, render }) {
  store.start().then(() => {
    // Signed in again to delete your account (ui/settings/settings-events.js "delete-sign-in", NOD-487):
    // open Settings at "Delete your account?" so the next tap finishes it.
    try {
      if (!auth.takeDeleteAgain()) return;
      Object.assign(ui, { settings: true, setSection: "account", confirmDelete: true, deleteAgain: "back" });
      render();
      // Scroll down to the delete box.
      requestAnimationFrame(() => document.querySelector("#settings-panel .set-danger")?.scrollIntoView({ block: "center" }));
    } catch (e) { console.error(e); } // the app is already running: a hiccup here mustn't stop it
  }, (e) => {
    if (e?.code === "not_signed_in") {
      ui.signIn = true;
      render();
      return;
    }
    // Signed in, but 2FA's code or a new password (after a reset link) comes first (ui/sign-in/signin-events.js).
    if (e?.code === "needs_code" || e?.code === "new_password") {
      ui.signIn = true;
      ui.authStep = e.code === "needs_code" ? "code" : "new-password";
      render();
      return;
    }
    console.error(e);
    store.state.note = "MovieMarkey couldn't start. Reload the page to try again.";
    render();
  });
}
