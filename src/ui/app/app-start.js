// How the app gets going (ui/app/app.js uses these): the built-in movies, friends' names, and
// what happens once the store has its first answer (signed in, signed out, or a 2FA step).
import { loadCatalog, loadFirst, firstPartMeasures } from "../../data/movies.js";
import { isCatalogId } from "../../data/catalog-index.js";
import { auth } from "../../store/auth.js";

const $ = (s) => document.querySelector(s);

// The built-in movies. On the website they download next to the page in two parts
// (data/movies-file.js): the ~2,000 best-known first, the rest once Home is on screen.
// Home may be drawn from the first part (homeFromFirst below); nothing else is drawn until
// every movie is here, so no other screen ever shows a half-empty catalog.
// If you do this: draw the tabs before the movies arrive
// Then this happens: Home flashes empty rows, and anything worked out from them is wrong.
//   first   the first part is here     ready   every movie is here
//   asked   load() has run             failed  a download failed
//   more()  asks for the rest (once Home is all on the page, or when a screen needs it)
export function createCatalog(render, { whole = () => {} } = {}) {
  const c = { first: false, ready: false, failed: false, asked: false, moreAsked: false };
  const failed = () => {
    c.failed = true;
    // Try again when the internet comes back (app.js's "online" handler reloads offline copies).
    window.addEventListener("online", c.retry, { once: true });
  };
  c.load = () => {
    c.asked = true;
    // Only a failed download counts as failed: a drawing problem afterwards is not the movies' fault.
    loadFirst().then(() => {
      c.first = true;
    }, failed).then(render);
  };
  c.more = () => {
    if (c.moreAsked || c.ready) return;
    c.moreAsked = true;
    loadCatalog().then(() => {
      c.first = c.ready = true;
      whole();
    }, () => {
      c.moreAsked = false;
      failed();
    }).then(render);
  };
  c.retry = () => {
    if (c.failed) $("#note").hidden = true; // trying again: the old "couldn't load" note goes
    c.failed = false;
    if (c.first) c.more();
    else c.load();
  };
  // Can `tab` be drawn now? Every movie is here, or it's Home and it can show from the first part.
  c.drawable = (tab, state) => c.ready || (c.first && tab === "home" && homeFromFirst(state));
  // Home is all on the page (its first screen included): now the rest of the movies.
  // If you do this: ask for them right after Home's first draw
  // Then this happens: Home goes on the page over several frames, and the rest's download and
  // reading take the phone's time while Home's first screen is still filling in.
  document.addEventListener("mm-landed", () => c.first && c.more());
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

// Can Home be drawn from the first part of the movies alone (NOD-527)? Only when it comes out
// the same as with every movie: each of your movies (and Not interested ones) is in the first
// part or one people added, and your Settings exclude nothing (the For You maths measures
// the list you're allowed, and the first part only carries the whole catalog's numbers).
//
// If you do this: draw Home from the first part for everyone
// Then this happens: someone whose movies are less known gets For You worked out from half
// their taste, and Home's picks jump when the rest of the movies land.
export function homeFromFirst(state) {
  if (!firstPartMeasures()) return false;
  const ex = state.me.settings?.exclude;
  if (ex && (ex.people?.length || ex.genres?.length || ex.movies?.length)) return false;
  if (state.me.settings?.maxRating && state.me.settings.maxRating !== "any") return false;
  const known = (id) => isCatalogId(id) || state.added.has(id);
  return Object.keys(state.me.entries || {}).every(known) && Object.keys(state.me.hidden || {}).every(known);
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
