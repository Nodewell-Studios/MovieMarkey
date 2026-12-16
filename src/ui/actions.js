// The taps that carry data-action="..." (buttons all over the site), one function each:
// opening Settings, friends and blocking, Triggers, Find it on TMDB, your friend link, your
// data, and the rest (the quick start, your taste page and the badge case are in
// ui/taste-actions.js). ui/events.js finds the button that was tapped and calls the function
// its data-action names.
//
// If you do this: give a new button a data-action that has no function here
// Then this happens: the tap only makes the soft click sound, and nothing else happens.
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { hop, center } from "./effects.js";
import { auth } from "../store/auth.js";
import { wordProblem } from "../logic/words.js";
import { EMPTY_FILTERS } from "../logic/filter.js";
import { friendLinkFor } from "../shared/friend-link.js";
import { addFriends } from "../logic/friends/friends.js";
import { libKey } from "./views/library.js";
import { resultsKey, PAGE } from "./views/search.js";
import { startActions, profileActions } from "./taste-actions.js";

// Find it on TMDB starts over from this (Search's typing in ui/typing-events.js uses it too).
export const RESET_ADD = () => ({ loading: false, error: "", found: null });

// What ui/events.js shares with the actions: the store and screen state, did() (a toast when
// the store says no), and opening and closing a movie or panel. The actions come in five
// groups, one function each, so no function grows past the code checker's 120 lines. The
// first-steps and taste page groups are in ui/taste-actions.js.
export function makeActions(deps) {
  return { ...panelActions(deps), ...startActions(deps), ...profileActions(deps), ...friendActions(deps), ...listActions(deps) };
}

// Opening and closing panels, a movie's review and Triggers, friends' picks, Find it on TMDB.
function panelActions({ store, ui, render, toast, did, open, close, cancelClose }) {
  return {
    close,
    privacy: () => {
      Object.assign(ui, { privacy: true, sheet: null, starter: null, settings: false, justOpened: true });
      render();
    },
    "settings-open": () => {
      cancelClose();
      Object.assign(ui, { settings: true, setSection: "", sheet: null, privacy: false, starter: null, justOpened: true });
      play("whoosh");
      render(); },
    "dismiss-note": () => store.clearNote(),
    "save-review": async (d) => {
      const text = ui.drafts[d.id] ?? document.getElementById(`review-${d.id}`)?.value ?? "";
      const bad = wordProblem(text); // the block list (NOD-497): the draft stays so it can be changed
      if (bad) {
        toast(bad);
        return;
      }
      if (await store.setReview(d.id, text)) {
        delete ui.drafts[d.id];
        toast("Review saved");
      }
      else did(false);
    },
    // Triggers: a view inside the sheet. A spoiler warning first, then the votes.
    "triggers-open": (d) => {
      ui.triggers = { id: d.id, step: "warn" };
      render();
    },
    "triggers-close": () => {
      ui.triggers = null;
      render();
    },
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
    "inbox-add": (d) => {
      if (did(store.setStatus(d.id, "want"), "Marked it!")) {
        store.setSeen(d.rec, "added");
        play("mark");
        hop();
      }
    },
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
      if (movie) {
        ui.add = RESET_ADD();
        open(movie.id);
      }
    },
    "add-cancel": () => {
      ui.add = RESET_ADD();
      render();
    },
  };
}

// Friends: requests, removing, blocking, the feed.
function friendActions({ store, ui, render, toast, did, getCtx }) {
  return {
    // Friend requests: adding someone who added you = accepting.
    "friend-add": (d, el) => {
      const { patch, error } = addFriends(store.state.me, [d.id]);
      if (error) toast(error);
      else if (did(store.patchMe(patch))) {
        const nowFriends = getCtx().rel.friends.includes(d.id);
        toast(nowFriends ? "You're friends now!" : "Friend request sent");
        if (nowFriends) popcorn(center(el));
        else play("click");
      }
    },
    // Every request at once: adding them all accepts them all.
    "friend-accept-all": (d, el) => {
      const ids = getCtx().rel.incoming;
      const { patch, error } = addFriends(store.state.me, ids);
      if (error) toast(error);
      else if (ids.length && did(store.patchMe(patch))) {
        toast(`You're friends with ${ids.length} more people!`);
        popcorn(center(el));
      }
    },
    "invite-hide": () => {
      ui.inviteHidden = true;
      render();
    },
    "people-all": () => {
      ui.peopleAll = true;
      render();
    },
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
    "block-ask": (d) => {
      ui.blockAsk = d.id;
      render();
    },
    "block-cancel": () => {
      ui.blockAsk = null;
      render();
    },
    block: async (d) => {
      const name = getCtx().nameOf(d.id);
      ui.blockAsk = null;
      const done = await store.block(d.id);
      if (done === true) {
        if (ui.friend === d.id) ui.friend = null;
        const link = store.state.linkAfterBlock; // NOD-539: the new public link name, null or false
        if (link && ui.pub?.row) ui.pub.row = { ...ui.pub.row, handle: link };
        if (link === false) toast(`${name} is blocked. Your public link couldn't get a new name: change it in Settings.`);
        else toast(link ? `${name} is blocked. Your public link has a new name.` : `${name} is blocked`);
      } else if (!done) toast("Couldn't block right now. Try again."); // "full": the note at the top says why
      render();
    },
    unblock: async (d) => {
      if (await store.unblock(d.id)) toast("Unblocked");
      else toast("Couldn't unblock right now. Try again.");
      render();
    },
    "feed-more": () => {
      ui.feedAll = true;
      render();
    },
    "feed-less": () => {
      ui.feedAll = false;
      render();
    },
    // A friend's page: "Remove as a friend" asks once before it removes.
    "unfriend-ask": (d) => {
      ui.unfriend = d.id;
      render();
    },
    "unfriend-cancel": () => {
      ui.unfriend = null;
      render();
    },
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
    tonight: () => {
      ui.tonight = ui.tonight ? null : { time: "any", skip: 0 };
      render();
    },
    "tonight-time": (d) => {
      ui.tonight = { time: d.time, skip: 0 };
      render();
    },
    "tonight-next": () => {
      if (ui.tonight) {
        ui.tonight = { ...ui.tonight, skip: ui.tonight.skip + 1 };
        render();
      }
    },
    "tonight-close": () => {
      ui.tonight = null;
      render();
    },
    // ---- website only ----
    "sign-in": async () => {
      ui.signingIn = "google";
      ui.signInError = "";
      render();
      try {
        // the page leaves for Google here
        await auth.signIn("google");
      }
      catch {
        ui.signingIn = false;
        ui.signInError = "Couldn't open Google sign-in. Try again.";
        render();
      }
    },
    "copy-friend-link": async () => {
      const link = friendLinkFor(store.state.meId, location.href);
      if (!link) return;
      // Phones: the share sheet (Messages, Snapchat, ...). Elsewhere: copy it.
      if (navigator.share) {
        try {
          await navigator.share({ title: "MovieMarkey", text: "Add me on MovieMarkey", url: link });
          return;
        }
        catch (e) { if (e?.name === "AbortError") return; } // closed the sheet: nothing to do
      }
      try {
        await navigator.clipboard.writeText(link);
        toast("Friend link copied");
      }
      catch {
        ui.friendLink = link;
        render();
      }
    },
    // Friends: show or hide your friend link as a QR code, under the button you pressed.
    "friend-qr": (d) => {
      const at = d.at || "top";
      const link = friendLinkFor(store.state.meId, location.href);
      ui.friendQr = !link || ui.friendQr?.at === at ? null : { link, at };
      render();
    },
    "filters-toggle": () => {
      ui.filtersOpen = !ui.filtersOpen;
      render();
    },
    "filters-clear": () => {
      ui.filters = { ...EMPTY_FILTERS };
      render();
    },
    // Search: the "All" genre chip, "More genres" and "Show more"
    "genres-clear": () => {
      ui.filters = { ...ui.filters, genres: [] };
      render();
    },
    "browse-all": () => {
      ui.browseAll = true;
      render();
    },
    "search-more": () => {
      const key = resultsKey(ui);
      ui.searchMore = { key, shown: (ui.searchMore?.key === key ? ui.searchMore.shown : PAGE) + PAGE };
      render();
    },
    export: async () => {
      const json = JSON.stringify(await store.exportMine(), null, 2);
      try {
        await navigator.clipboard.writeText(json);
        toast("Your data is copied");
      }
      catch {
        // show it so it can be copied by hand
        ui.exportText = json;
        render();
      }
    },
  };
}
