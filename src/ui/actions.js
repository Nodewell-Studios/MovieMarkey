// The taps that carry data-action="..." (buttons all over the site), one function each:
// opening Settings, your taste page and the badge case, the quick start, friends and blocking,
// Triggers, Find it on TMDB, your friend link, your data, and the rest. ui/events.js finds the
// button that was tapped and calls the function its data-action names.
//
// If you do this: give a new button a data-action that has no function here
// Then this happens: the tap only makes the soft click sound, and nothing else happens.
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { hop, center } from "./effects.js";
import { auth } from "../store/auth.js";
import { wordProblem } from "../logic/words.js";
import { EMPTY_FILTERS } from "../logic/filter.js";
import { friendLinkFor } from "../v2/friend-link.js";
import { libKey } from "./views/library.js";
import { resultsKey, PAGE } from "./views/search.js";

// Find it on TMDB starts over from this (Search's typing in ui/typing-events.js uses it too).
export const RESET_ADD = () => ({ loading: false, error: "", found: null });

// What ui/events.js shares with the actions: the store and screen state, did() (a toast when
// the store says no), and opening and closing a movie or panel. The actions come in four
// groups, one function each, so no function grows past the code checker's 120 lines.
export function makeActions(deps) {
  return { ...panelActions(deps), ...tasteActions(deps), ...friendActions(deps), ...listActions(deps) };
}

// Opening and closing panels, a movie's review and Triggers, friends' picks, Find it on TMDB.
function panelActions({ store, ui, render, toast, did, open, close, cancelClose }) {
  return {
    close,
    privacy: () => { Object.assign(ui, { privacy: true, sheet: null, starter: null, settings: false, justOpened: true }); render(); },
    "settings-open": () => {
      cancelClose(); Object.assign(ui, { settings: true, setSection: "", sheet: null, privacy: false, starter: null, justOpened: true }); play("whoosh"); render(); },
    "dismiss-note": () => store.clearNote(),
    "save-review": async (d) => {
      const text = ui.drafts[d.id] ?? document.getElementById(`review-${d.id}`)?.value ?? "";
      const bad = wordProblem(text); // the block list (NOD-497): the draft stays so it can be changed
      if (bad) { toast(bad); return; }
      if (await store.setReview(d.id, text)) { delete ui.drafts[d.id]; toast("Review saved"); }
      else did(false);
    },
    // Triggers: a view inside the sheet. A spoiler warning first, then the votes.
    "triggers-open": (d) => { ui.triggers = { id: d.id, step: "warn" }; render(); },
    "triggers-close": () => { ui.triggers = null; render(); },
    "triggers-show": async (d) => {
      ui.triggers = { id: d.id, step: "loading" };
      render();
      try {
        const data = await store.getTriggers(d.id);
        if (ui.triggers?.id === d.id) ui.triggers = { id: d.id, step: "done", data };
      } catch (e) {
        if (ui.triggers?.id === d.id) ui.triggers = { id: d.id, step: "error", error: e?.message || "" };
      }
      render();
    },
    "inbox-add": (d) => { if (did(store.setStatus(d.id, "want"), "Marked it!")) { store.setSeen(d.rec, "added"); play("mark"); hop(); } },
    "inbox-dismiss": (d) => did(store.setSeen(d.rec, "dismissed")),
    "reply-delete": async (d) => { if (await store.deleteReply(d.id)) toast("Reply deleted"); },
    // "Find it on TMDB" (the shared movie list only takes movies the server finds there).
    "add-find": async () => {
      const q = ui.q.trim();
      if (!q) return;
      ui.add = { ...RESET_ADD(), loading: true };
      render();
      try {
        const found = await store.findMovies(q);
        ui.add = { ...RESET_ADD(), found, error: found.length ? "" : `TMDB has nothing called “${q}”. Check the spelling?` };
      } catch {
        ui.add = { ...RESET_ADD(), error: "TMDB isn't reachable right now. Try again in a minute." };
      }
      render();
    },
    "add-tmdb": async (d) => {
      const movie = await store.addFromTmdb(Number(d.tmdb));
      if (movie) { ui.add = RESET_ADD(); open(movie.id); }
    },
    "add-cancel": () => { ui.add = RESET_ADD(); render(); },
  };
}

// The first visit and the quick start, your taste page and its editor, badges, hiding a movie.
function tasteActions({ store, ui, render, toast, did, close, cancelClose }) {
  return {
    "welcome-done": () => did(store.patchMe({ welcomed: true })),
    // ---- the quick start (one-tap ratings for new people) ----
    "blank-ask": () => { ui.blankAsk = true; render(); },
    "blank-no": () => { ui.blankAsk = false; render(); },
    "blank-yes": () => { ui.blankAsk = false; ui.quick = false; if (did(store.patchMe({ blankCanvas: true, welcomed: true }), "Blank canvas. Your Library starts empty.")) window.scrollTo(0, 0); render(); },
    "quick-more": () => { ui.quickShown += 12; render(); },
    "quick-done": () => { ui.quick = false; window.scrollTo(0, 0); render(); },
    "friend-tip-done": () => did(store.patchMe({ friendTipDone: true })),
    // ---- your taste page ----
    "profile-edit": () => {
      const p = store.state.me.profile;
      cancelClose();
      Object.assign(ui, {
        profileEdit: { tagline: p.tagline, bio: p.bio, favs: [...p.favs], hide: [...p.hide], accent: p.accent, favQuery: "" },
        sheet: null, starter: null, settings: false, privacy: false, badgeCase: null, justOpened: true,
      });
      render();
    },
    "pe-accent": (d) => { if (ui.profileEdit) { ui.profileEdit.accent = d.id; render(); } },
    "pe-fav-add": (d) => {
      const p = ui.profileEdit;
      if (p && p.favs.length < 4 && !p.favs.includes(d.id)) { p.favs = [...p.favs, d.id]; p.favQuery = ""; render(); }
    },
    // Favourite four: move one a place earlier (the order is the order on your page).
    "pe-fav-up": (d) => {
      const p = ui.profileEdit;
      const i = p ? p.favs.indexOf(d.id) : -1;
      if (i > 0) { const favs = [...p.favs]; [favs[i - 1], favs[i]] = [favs[i], favs[i - 1]]; p.favs = favs; render(); }
    },
    "pe-fav-remove": (d) => { if (ui.profileEdit) { ui.profileEdit.favs = ui.profileEdit.favs.filter((x) => x !== d.id); render(); } },
    "pe-section": (d) => {
      const p = ui.profileEdit;
      if (!p) return;
      p.hide = p.hide.includes(d.id) ? p.hide.filter((x) => x !== d.id) : [...p.hide, d.id];
      render();
    },
    "pe-save": () => {
      const p = ui.profileEdit;
      if (!p) return;
      const bad = wordProblem(p.tagline, true) || wordProblem(p.bio); // the tagline is a title, so it's stricter
      if (bad) { toast(bad); return; }
      const profile = { ...store.state.me.profile, tagline: p.tagline, bio: p.bio, favs: p.favs, hide: p.hide, accent: p.accent };
      if (did(store.patchMe({ profile }), "Your taste page is updated")) { ui.profileEdit = null; render(); }
    },
    // Badges: open the badge case (yours, or a friend's when the button carries their id).
    "badge-case": (d) => {
      cancelClose();
      const earnedAny = Object.keys(store.state.me.badges || {}).length > 0;
      Object.assign(ui, {
        badgeCase: { who: d.id || "" }, achFilter: !d.id && earnedAny ? "earned" : "all",
        sheet: null, starter: null, settings: false, privacy: false, profileEdit: null, justOpened: true,
      });
      render();
    },
    // Equip or take off one of your earned badges (up to 3, saved as profile.showcase).
    "badge-equip": (d) => {
      const profile = store.state.me.profile;
      const on = profile.showcase.includes(d.id);
      if (!on && !(d.id in (store.state.me.badges || {}))) return;
      if (!on && profile.showcase.length >= 3) { toast("All 3 slots are full. Take one off first."); return; }
      const showcase = on ? profile.showcase.filter((x) => x !== d.id) : [...profile.showcase, d.id];
      did(store.patchMe({ profile: { ...profile, showcase } }), on ? "Badge taken off" : "Badge equipped");
    },
    "ach-filter": (d) => { ui.achFilter = d.id; render(); },
    "ach-group": (d) => {
      const openNow = new Set(ui.achOpen);
      if (openNow.has(d.id)) openNow.delete(d.id); else openNow.add(d.id);
      ui.achOpen = openNow;
      render();
    },
    "starter-open": () => {
      const cur = store.state.me.starter || {};
      Object.assign(ui, { starter: { love: [...(cur.love || [])], skip: [...(cur.skip || [])], era: cur.era || "any" }, sheet: null, settings: false });
      render();
    },
    "starter-save": () => {
      if (did(store.patchMe({ starter: ui.starter, welcomed: true }), "Markey's got a head start!")) { ui.starter = null; render(); }
    },
    hide: (d) => {
      if (did(store.patchMe({ hidden: { ...store.state.me.hidden, [d.id]: Date.now() } }), "Got it. Fewer like that.")) {
        if (ui.sheet === d.id && !d.stay) close(); // the movie's own thumbs-down keeps it open (lit)
        else if (d.stay) render();
      }
    },
    unhide: (d) => {
      const hidden = { ...store.state.me.hidden };
      delete hidden[d.id];
      did(store.patchMe({ hidden }), "It can show up again");
    },
  };
}

// Friends: requests, removing, blocking, the feed.
function friendActions({ store, ui, render, toast, did, getCtx }) {
  return {
    // Friend requests: adding someone who added you = accepting.
    "friend-add": (d, el) => {
      const me = store.state.me;
      if (did(store.patchMe({ friends: [...new Set([...me.friends, d.id])], ignored: me.ignored.filter((x) => x !== d.id) }))) {
        const nowFriends = getCtx().rel.friends.includes(d.id);
        toast(nowFriends ? "You're friends now!" : "Friend request sent");
        if (nowFriends) popcorn(center(el)); else play("click");
      }
    },
    // Every request at once: adding them all accepts them all.
    "friend-accept-all": (d, el) => {
      const me = store.state.me;
      const ids = getCtx().rel.incoming;
      if (ids.length && did(store.patchMe({ friends: [...new Set([...me.friends, ...ids])], ignored: me.ignored.filter((x) => !ids.includes(x)) }))) {
        toast(`You're friends with ${ids.length} more people!`);
        popcorn(center(el));
      }
    },
    "invite-hide": () => { ui.inviteHidden = true; render(); },
    "people-all": () => { ui.peopleAll = true; render(); },
    "friend-ignore": (d) => did(store.patchMe({ ignored: [...new Set([...store.state.me.ignored, d.id])] }), "Request ignored"),
    "friend-remove": (d) => {
      const me = store.state.me;
      // Also ignored, so their old request doesn't pop straight back up.
      if (did(store.patchMe({ friends: me.friends.filter((x) => x !== d.id), ignored: [...new Set([...me.ignored, d.id])] }), "Removed")) {
        if (ui.friend === d.id) ui.friend = null;
        ui.unfriend = null;
        render();
      }
    },
    // Block (NOD-465): asked once in place ("Block Sam?"), then done by the database.
    "block-ask": (d) => { ui.blockAsk = d.id; render(); },
    "block-cancel": () => { ui.blockAsk = null; render(); },
    block: async (d) => {
      const name = getCtx().nameOf(d.id);
      ui.blockAsk = null;
      if (await store.block(d.id)) {
        if (ui.friend === d.id) ui.friend = null;
        toast(`${name} is blocked`);
      } else toast("Couldn't block right now. Try again.");
      render();
    },
    unblock: async (d) => {
      if (await store.unblock(d.id)) toast("Unblocked"); else toast("Couldn't unblock right now. Try again.");
      render();
    },
    "feed-more": () => { ui.feedAll = true; render(); },
    "feed-less": () => { ui.feedAll = false; render(); },
    // A friend's page: "Remove as a friend" asks once before it removes.
    "unfriend-ask": (d) => { ui.unfriend = d.id; render(); },
    "unfriend-cancel": () => { ui.unfriend = null; render(); },
  };
}

// Library and Search: more cards, Pick for tonight, filters; signing in, your friend link, your data.
function listActions({ store, ui, render, toast }) {
  return {
    // Library: "Show more" adds another page of cards to the list you're looking at
    "lib-more": () => {
      const key = libKey(ui);
      ui.libMore = { key, shown: (ui.libMore?.key === key ? ui.libMore.shown : PAGE) + PAGE };
      render();
    },
    // Library: "Pick for tonight" (ui/tonight.js). Changing the time starts from the best pick again.
    tonight: () => { ui.tonight = ui.tonight ? null : { time: "any", skip: 0 }; render(); },
    "tonight-time": (d) => { ui.tonight = { time: d.time, skip: 0 }; render(); },
    "tonight-next": () => { if (ui.tonight) { ui.tonight = { ...ui.tonight, skip: ui.tonight.skip + 1 }; render(); } },
    "tonight-close": () => { ui.tonight = null; render(); },
    // ---- v2 only ----
    "sign-in": async () => {
      ui.signingIn = "google"; ui.signInError = ""; render();
      try { await auth.signIn("google"); } // the page leaves for Google here
      catch { ui.signingIn = false; ui.signInError = "Couldn't open Google sign-in. Try again."; render(); }
    },
    "copy-friend-link": async () => {
      const link = friendLinkFor(store.state.meId, location.href);
      if (!link) return;
      // Phones: the share sheet (Messages, Snapchat, ...). Elsewhere: copy it.
      if (navigator.share) {
        try { await navigator.share({ title: "MovieMarkey", text: "Add me on MovieMarkey", url: link }); return; }
        catch (e) { if (e?.name === "AbortError") return; } // closed the sheet: nothing to do
      }
      try { await navigator.clipboard.writeText(link); toast("Friend link copied"); }
      catch { ui.friendLink = link; render(); }
    },
    // Friends: show or hide your friend link as a QR code, under the button you pressed.
    "friend-qr": (d) => {
      const at = d.at || "top";
      const link = friendLinkFor(store.state.meId, location.href);
      ui.friendQr = !link || ui.friendQr?.at === at ? null : { link, at };
      render();
    },
    "filters-toggle": () => { ui.filtersOpen = !ui.filtersOpen; render(); },
    "filters-clear": () => { ui.filters = { ...EMPTY_FILTERS }; render(); },
    // Search: the "All" genre chip, "More genres" and "Show more"
    "genres-clear": () => { ui.filters = { ...ui.filters, genres: [] }; render(); },
    "browse-all": () => { ui.browseAll = true; render(); },
    "search-more": () => {
      const key = resultsKey(ui);
      ui.searchMore = { key, shown: (ui.searchMore?.key === key ? ui.searchMore.shown : PAGE) + PAGE };
      render();
    },
    export: async () => {
      const json = JSON.stringify(await store.exportMine(), null, 2);
      try { await navigator.clipboard.writeText(json); toast("Your data is copied"); }
      catch { ui.exportText = json; render(); } // show it so it can be copied by hand
    },
  };
}
