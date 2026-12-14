// Every tap, form and keypress. Buttons say what they do with data-* attributes
// (data-open, data-status, data-action, ...); this file reads them and acts.
import { lightUp } from "./snappy.js";
import { watchPosters } from "./dom.js";
import { loadLook } from "./look.js";
import { onAwards } from "./awards.js";
import { auth } from "../store/auth.js";
import { checkMovie, findDuplicate } from "../logic/movie-check.js";
import { wordProblem } from "../logic/words.js";
import { isCatalogMovie } from "./derive.js";
import { EMPTY_FILTERS, peopleIndex } from "../logic/filter.js";
import { bindSheetEvents } from "./sheet-events.js";
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { motionOff } from "./prefs.js";
import { bindSettingsEvents } from "./settings-events.js";
import { hop, celebrated, center } from "./effects.js";
import { shortcutKey } from "./shortcuts.js";
import { libKey } from "./views/library.js";
import { friendLinkFor } from "../v2/friend-link.js";
import { resultsKey, PAGE } from "./views/search.js";
import { scrollRail } from "./rails.js";
import { QUICK_RATINGS, QUICK_START_GOAL } from "../data/movies.js";
import { showPick } from "./billboard.js";
import { bindBack, bindSwipeClose, panelOpen } from "./closing.js";

const RESET_ADD = () => ({ loading: false, preview: null, manual: false, error: "", errors: [], dupe: null, genres: [], draft: null, found: null });
const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function bindEvents({ store, ui, render, toast, markey, getCtx }) {
  const $ = (s) => document.querySelector(s);

  // Store changes return false when they can't happen yet.
  const did = (ok, message) => {
    if (ok === false) toast(store.state.mode === "loading" ? "Still loading, try again in a second" : "This page is read-only for you");
    else if (message) toast(message);
    return ok !== false;
  };
  // Opening a movie: the sheet grows out of the poster you tapped.
  const open = (id, from) => {
    cancelClose();
    // The poster at the top of an open movie is that same movie: tapping it does nothing.
    //
    // If you do this: leave this out
    // Then this happens: tapping it plays the opening whoosh and zoom again, on the movie
    // you're already looking at.
    if (ui.sheet === id && document.querySelector("#sheet .sheet")) return;
    // Opening a movie from inside another one (More like this): the new one starts at the top.
    //
    // If you do this: leave this out
    // Then this happens: a redraw keeps scroll spots, so the new movie opens scrolled down
    // to where the row was, and you never see its title.
    const openNow = document.querySelector("#sheet .sheet");
    if (openNow && ui.sheet && ui.sheet !== id) {
      openNow.scrollTop = 0;
      for (const row of openNow.querySelectorAll(".row")) row.scrollLeft = 0;
    }
    const r = from?.getBoundingClientRect?.();
    ui.sheetOrigin = r ? { x: Math.round(((r.left + r.width / 2) / window.innerWidth) * 100), y: Math.round(((r.top + r.height / 2) / window.innerHeight) * 100) } : null;
    Object.assign(ui, { sheet: id, privacy: false, starter: null, settings: false, detailsError: "", exportText: "", justOpened: true, triggers: null, profileEdit: null, badgeCase: null });
    // v2: overview and cast are already saved for every catalog movie, so just read them.
    if (store.state.platform === "web") {
      store.getDetails(id).then((d) => { if (d) render(); });
      loadLook(id, store.state.posters.get(id), render); // colour the card from its poster
      store.getWatch?.(id).then((w) => { if (w && ui.sheet === id) render(); }); // where to watch, shown on the page
    }
    play("whoosh");
    render();
  };
  const reallyClose = () => {
    Object.assign(ui, { sheet: null, privacy: false, starter: null, settings: false, exportText: "", confirmDelete: false, excludeMiss: "", profileEdit: null, badgeCase: null });
    render();
  };
  // Closing plays a short slide-out first, unless animations are off.
  // Opening something else during that slide-out cancels the close.
  let closeTimer = null;
  const cancelClose = () => {
    if (!closeTimer) return;
    clearTimeout(closeTimer);
    closeTimer = null;
    document.querySelector("#sheet").classList.remove("out");
  };
  const close = () => {
    const panel = document.querySelector("#sheet .sheet, #sheet .side");
    if (!panel || motionOff()) { reallyClose(); return; }
    if (closeTimer) return;
    document.querySelector("#sheet").classList.add("out");
    closeTimer = setTimeout(() => { closeTimer = null; document.querySelector("#sheet").classList.remove("out"); reallyClose(); }, 170);
  };
  bindBack({ isOpen: () => panelOpen(ui), close }); // the phone's Back button closes it too
  bindSwipeClose({ close });                         // and so does dragging a movie down
  const ratedCount = () => Object.values(store.state.me.entries).filter((e) => e.s === "watched" && e.r).length;
  // Putting a movie on a list: "watched", "want" (Marked) or "" (neither).
  const setStatus = (id, status, msg = status === "want" ? "Marked it!" : status === "watched" ? "Nice. Now rate it." : "", tapped = null) => {
    if (!did(store.setStatus(id, status || null), msg)) return;
    if (status) lightUp(tapped); // the button lights up before the page redraws (ui/snappy.js)
    if (status === "want") { ui.flip = id; play("mark"); hop(); } else play(status === "watched" ? "star" : "click");
  };

  const actions = {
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
    "get-details": (d) => { const m = getCtx().byId.get(d.id); if (m) markey.getDetails(m); },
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
    "ask-markey": () => markey.askPicks(getCtx()),
    "write-summary": () => markey.writeSummary(getCtx()),
    "pick-add": (d) => {
      const m = getCtx().byId.get(d.id);
      if (m && !isCatalogMovie(m.id) && !store.state.added.has(m.id)) store.addMovie(m);
      if (did(store.setStatus(d.id, "want"), "Marked it!")) { play("mark"); hop(); }
    },
    "inbox-add": (d) => { if (did(store.setStatus(d.id, "want"), "Marked it!")) { store.setSeen(d.rec, "added"); play("mark"); hop(); } },
    "inbox-dismiss": (d) => did(store.setSeen(d.rec, "dismissed")),
    "reply-delete": async (d) => { if (await store.deleteReply(d.id)) toast("Reply deleted"); },
    "add-lookup": () => markey.lookUp(ui.q.trim()),
    "add-manual": () => { ui.add = { ...RESET_ADD(), manual: true }; render(); },
    // v2: "Find it on TMDB" (the shared movie list only takes movies the server finds there).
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
    "add-save": async () => {
      const m = ui.add.preview;
      if (m && findDuplicate(m, getCtx().allMovies)) { toast("That movie is already here"); return; }
      const bad = m && wordProblem([m.title, m.director, ...(m.cast || [])].join(" "));
      if (bad) { toast(bad); return; }
      if (m && did(await store.addMovie(m))) { ui.add = RESET_ADD(); open(m.id); }
    },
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
      const open = new Set(ui.achOpen);
      if (open.has(d.id)) open.delete(d.id); else open.add(d.id);
      ui.achOpen = open;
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
    "sign-in": async (d) => {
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

  // Actions that make their own sound; every other tap gets a soft click.
  const OWN_SOUND = new Set(["friend-add", "friend-accept-all", "pick-add", "inbox-add", "close", "settings-open"]);

  watchPosters(document);

  document.addEventListener("click", (ev) => {
    if (ev.target.closest(".side")) return; // the settings sidebar has its own handler
    const t = ev.target.closest("[data-scroll],[data-bb],[data-addgenre],[data-quick],[data-open],[data-status],[data-rate],[data-action],[data-lib],[data-friend],[data-ftab],[data-sgenre],[data-era],[data-fgenre],[data-fperson],[data-gmode],[data-fdecade],[data-fstatus],[data-fremove]");
    if (!t) return;
    const d = t.dataset;

    if (d.scroll !== undefined) { scrollRail(d.row, Number(d.scroll) || 1); return; }
    if (d.bb !== undefined) { showPick(Number(d.bb)); return; } // a dot on Home's billboard
    if (d.addgenre !== undefined) {
      const g = ui.add.genres;
      ui.add = { ...ui.add, genres: g.includes(d.addgenre) ? g.filter((x) => x !== d.addgenre) : g.length < 3 ? [...g, d.addgenre] : g };
      // keep what's typed so far
      ui.add.draft = { ...(ui.add.draft || {}), title: $("#add-title")?.value, year: $("#add-year")?.value, runtime: $("#add-runtime")?.value, director: $("#add-director")?.value,
        cast: [0, 1, 2].map((i) => $(`#add-cast-${i}`)?.value || "") };
      render();
      return;
    }
    if (d.open !== undefined) { ev.preventDefault(); open(d.open, t); return; }
    if (d.status !== undefined) {
      // Tapping a lit button un-does it: Marked unmarks at once; Watched asks first, because
      // it also wipes the rating and review (the box is in ui/sheet.js).
      const now = store.state.me.entries[d.id]?.s;
      if (d.status && d.status === now) {
        if (d.status === "watched") { ui.removeAsk = d.id; render(); } else setStatus(d.id, "");
        return;
      }
      setStatus(d.id, d.status, undefined, t); return;
    }
    // One tap on the quick start: Loved it / Liked it / Not for me, saved as 5, 4 or 2 stars.
    // Tapping the lit button again takes the movie back off your Watched list.
    if (d.quick !== undefined) {
      const r = QUICK_RATINGS[d.quick];
      if (!r) return;
      const before = ratedCount();
      const cur = store.state.me.entries[d.id];
      const undo = cur?.s === "watched" && cur.r === r;
      if (did(undo ? store.setStatus(d.id, null) : store.setRating(d.id, r))) {
        if (!undo) lightUp(t);
        ui.quick = true;
        const now = ratedCount();
        if (before === 2 && now === 3) { play("chime"); popcorn(center(t)); toast("Your picks are ready! Keep going to sharpen them."); }
        else if (before < QUICK_START_GOAL && now === QUICK_START_GOAL) { play("chime"); popcorn(center(t)); toast("Markey's got your taste!"); window.scrollTo(0, 0); }
        else play(undo ? "whoosh" : "star");
      }
      return;
    }
    if (d.rate !== undefined) {
      const r = Number(d.rate);
      const before = ratedCount();
      const next = store.state.me.entries[d.id]?.r === r ? null : r;
      if (did(store.setRating(d.id, next))) {
        if (next) lightUp(t);
        ui.pop = next ? { id: d.id, r: next } : null;
        // Big moments get popcorn: a 5-star rating, and your 3rd rating (onboarding done).
        if (next === 5) { play("chime"); popcorn(center(t)); }
        else if (before === 2 && ratedCount() === 3) { play("chime"); popcorn(center(t)); toast("Your picks are ready!"); }
        else play("star");
      }
      return;
    }
    if (d.lib !== undefined) { ui.lib = d.lib === "want" ? "want" : "watched"; if (ui.tab !== "library") location.hash = "#library"; render(); return; }
    // Search filters
    const f = ui.filters;
    if (d.fgenre !== undefined) {
      ui.filters = { ...f, genres: toggle(f.genres, d.fgenre) };
      if (t.classList.contains("more")) window.scrollTo(0, 0); // "See all" under a browse row
      render();
      return;
    }
    // "See all" on a person's row in Search: swap the typed name for that person as a filter.
    if (d.fperson !== undefined) {
      ui.q = "";
      if (!f.people.includes(d.fperson)) ui.filters = { ...f, people: [...f.people, d.fperson] };
      window.scrollTo(0, 0);
      render();
      return;
    }
    if (d.gmode !== undefined) { ui.filters = { ...f, genreMode: d.gmode === "all" ? "all" : "any" }; render(); return; }
    if (d.fdecade !== undefined) { ui.filters = { ...f, decades: toggle(f.decades, d.fdecade) }; render(); return; }
    if (d.fstatus !== undefined) { ui.filters = { ...f, status: d.fstatus }; render(); return; }
    if (d.fremove !== undefined) {
      const key = { genre: "genres", person: "people", decade: "decades" }[d.fremove];
      ui.filters = key ? { ...f, [key]: f[key].filter((x) => x !== d.v) } : { ...f, status: "all" };
      render();
      return;
    }
    if (d.friend !== undefined) {
      ui.friend = d.friend || null;
      ui.friendTab = "all";
      ui.unfriend = null;
      // The address follows, so Back returns to the list and the link can be reopened.
      // pushState/replaceState change it without a hashchange, so app.js's route() doesn't run twice.
      try {
        if (ui.friend) history.pushState(null, "", `#friends/${encodeURIComponent(ui.friend)}`);
        else if (location.hash.startsWith("#friends/")) history.replaceState(null, "", "#friends");
      } catch { /* the address can't change here (some previews): the page still works */ }
      render();
      window.scrollTo(0, 0);
      play("click");
      // A 90%+ taste match gets popcorn, once per friend.
      const f = ui.friend && getCtx().friends.find((x) => x.id === ui.friend);
      if (f && f.match.score >= 90 && !celebrated(`match:${f.id}`)) setTimeout(() => popcorn(), 250);
      return;
    }
    if (d.ftab !== undefined) { ui.friendTab = d.ftab; render(); return; }
    if (d.sgenre !== undefined && ui.starter) {
      // Tap cycles: nothing -> love -> skip -> nothing
      const g = d.sgenre;
      const { love, skip } = ui.starter;
      if (love.includes(g)) ui.starter = { ...ui.starter, love: love.filter((x) => x !== g), skip: [...skip, g] };
      else if (skip.includes(g)) ui.starter = { ...ui.starter, skip: skip.filter((x) => x !== g) };
      else ui.starter = { ...ui.starter, love: [...love, g] };
      render();
      return;
    }
    if (d.era !== undefined && ui.starter) { ui.starter = { ...ui.starter, era: d.era }; render(); return; }
    if (Object.hasOwn(actions, d.action)) {
      if (!OWN_SOUND.has(d.action)) play("click");
      actions[d.action](d, t);
      return;
    }
    play("click");
  });

  document.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    if (form.dataset.form === "add-manual") {
      // The same checker the wave files use (logic/movie-check.js), at "form" level.
      const num = (id) => ($(id).value === "" ? null : Number($(id).value));
      const draft = {
        title: $("#add-title").value,
        year: num("#add-year"),
        runtime: num("#add-runtime"),
        genres: ui.add.genres,
        director: $("#add-director").value,
        cast: [0, 1, 2].map((i) => $(`#add-cast-${i}`).value.trim()).filter(Boolean),
      };
      const { movie, errors } = checkMovie(draft, { level: "form" });
      const dupe = movie && findDuplicate(movie, getCtx().allMovies);
      if (errors.length || dupe) { ui.add = { ...ui.add, errors, dupe: dupe?.id || null, draft }; render(); return; }
      if (did(await store.addMovie(movie))) { ui.add = RESET_ADD(); open(movie.id); }
    }
    // Movie notes: reply under a sent movie.
    if (form.dataset.form === "reply") {
      const rec = form.dataset.rec;
      const box = form.querySelector("input");
      const words = (box?.value || "").trim();
      if (!words || form.dataset.busy) return;
      const bad = wordProblem(words);
      if (bad) { toast(bad); return; }
      form.dataset.busy = "1";
      const ok = await store.sendReply(rec, words);
      delete form.dataset.busy;
      if (ok) { delete ui.drafts[`reply:${rec}`]; if (box) box.value = ""; }
      else toast("That didn't send. Try again.");
      render();
    }
    if (form.dataset.form === "send") {
      // One friend's Recommend box in a movie's Friends section (sheet.js friendsBlock).
      const { id, to } = form.dataset;
      if (!getCtx().rel.friends.includes(to)) { toast("You can only send to friends"); return; }
      if (ui.recTo?.sending) return;
      const note = $("#send-note")?.value || "";
      const badNote = wordProblem(note);
      if (badNote) { toast(badNote); return; }
      ui.recTo = { id, to, sending: true };
      render();
      const ok = await store.sendRec(to, id, note);
      if (ok) {
        ui.recSent = { ...ui.recSent, [id]: [...(ui.recSent?.[id] || []), to] };
        ui.recTo = null;
      } else ui.recTo = { id, to, sending: false };
      toast(ok ? `Recommended to ${getCtx().nameOf(to)}` : "That didn't send. Try again.");
      render();
    }
  });

  // Find by name (NOD-465): asks the database once you stop typing for a moment, and only
  // keeps the answer if the box still says the same thing when it comes back.
  //
  // If you do this: ask on every letter with no pause
  // Then this happens: typing "samantha" sends 8 questions, and a slow early answer
  // ("sam") can land last and replace the right one.
  let findTimer = null;
  const findSoon = (value) => {
    clearTimeout(findTimer);
    const q = value.trim();
    if (q.length < 3 || !store.canBlock?.()) { ui.peopleFound = null; return; }
    findTimer = setTimeout(async () => {
      const r = await store.findPeople(q);
      if (ui.peopleQ.trim() !== q) return;
      ui.peopleFound = { q, people: r.people };
      render();
    }, 300);
  };

  let qTimer = null;
  document.addEventListener("input", (ev) => {
    const t = ev.target;
    // Search redraws once you pause (about a tenth of a second), not on every letter:
    // fast typing stays smooth, and the box itself always shows what you typed.
    if (t.id === "q") { ui.q = t.value; ui.add = RESET_ADD(); clearTimeout(qTimer); qTimer = setTimeout(render, ui.q ? 90 : 0); }
    if (t.id === "people-q") { ui.peopleQ = t.value; render(); findSoon(t.value); }
    if (t.dataset.draft) ui.drafts[t.dataset.draft] = t.value;
    // Customize: typing updates the draft without redrawing (so the cursor stays put).
    if (ui.profileEdit && t.id === "pe-tagline") {
      ui.profileEdit.tagline = t.value;
      const n = document.getElementById("pe-tagline-count");
      if (n) n.textContent = String(t.value.length);
    }
    if (ui.profileEdit && t.id === "pe-bio") {
      ui.profileEdit.bio = t.value;
      const n = document.getElementById("pe-bio-count");
      if (n) n.textContent = String(t.value.length);
    }
    if (ui.profileEdit && t.id === "pe-favq") { ui.profileEdit.favQuery = t.value; render(); }
  });
  document.addEventListener("change", (ev) => {
    if (ev.target.id === "search-sort") { ui.searchSort = ev.target.value; render(); }
    if (ev.target.id === "person-input") {
      // Only names that exist in the movie list can be added.
      const typed = ev.target.value.trim().toLowerCase();
      const hit = peopleIndex(getCtx().movies).find((p) => p.name.toLowerCase() === typed);
      if (hit && !ui.filters.people.includes(hit.name)) ui.filters = { ...ui.filters, people: [...ui.filters.people, hit.name] };
      if (hit) { ev.target.value = ""; render(); }
    }
  });
  // Keyboard shortcuts. ui/shortcuts.js decides which key presses count (none while typing).
  document.addEventListener("keydown", (ev) => {
    const panel = ui.privacy || ui.starter || ui.settings || ui.profileEdit || ui.badgeCase;
    if (ev.key === "Escape" && (ui.sheet || panel)) { close(); return; }
    const key = shortcutKey(ev);
    // "/" jumps to the search box. An open movie closes first; a panel like Settings
    // stays put, so choices you haven't saved in it aren't thrown away.
    if (key === "/" && !panel && !ui.signIn) {
      ev.preventDefault(); // without this, the "/" itself lands in the search box
      if (ui.sheet) { cancelClose(); reallyClose(); }
      ui.focusSearch = true; // app.js puts the cursor in the box once Search is drawn
      if (ui.tab === "search") render(); else location.hash = "#search";
    }
    // "M" Marks the open movie; M again unmarks it. A movie you've watched is left
    // alone, because moving it back to Marked would wipe its rating.
    if (key === "m" && ui.sheet) {
      const now = store.state.me.entries[ui.sheet]?.s;
      if (now === "watched") toast("You've already watched this one");
      else setStatus(ui.sheet, now === "want" ? "" : "want", now === "want" ? "Unmarked" : undefined);
    }
  });
  // Closing from inside the sidebar (the ✕ and the backdrop) goes through the same close.
  document.addEventListener("click", (ev) => {
    if (ev.target.closest(".side [data-action='close']")) close();
    if (ev.target.closest(".side [data-action='export'], .side [data-action='privacy']")) {
      actions[ev.target.closest("[data-action]").dataset.action]();
    }
  });
  bindSettingsEvents({ store, ui, render, toast, getCtx, did });
  bindSheetEvents({ ui, render, getCtx, toast, open, store, closeNow: () => { cancelClose(); reallyClose(); } });
  // Cast awards arrived from Wikidata: redraw if that movie's page is still open.
  onAwards((tmdbId) => { if (ui.sheet && store.state.tmdbIds?.get(ui.sheet) === tmdbId) render(); });
}
