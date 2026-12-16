// Every tap, form and keypress. Buttons say what they do with data-* attributes
// (data-open, data-status, data-action, ...); this file reads them and acts.
import { lightUp } from "./snappy.js";
import { refused } from "./refused.js";
import { watchPosters } from "./dom.js";
import { loadLook } from "./movie-page/look.js";
import { onAwards } from "./movie-page/awards.js";
import { bindSheetEvents } from "./movie-page/sheet-events.js";
import { play } from "./sound.js";
import { motionOff } from "./settings/prefs.js";
import { bindSettingsEvents } from "./settings/settings-events.js";
import { hop } from "./effects.js";
import { shortcutKey } from "./shortcuts.js";
import { bindBack, bindSwipeClose, panelOpen } from "./closing.js";
import { makeActions } from "./actions.js";
import { bindTyping } from "./typing-events.js";
import { makeTaps, tapSelector } from "./tap-events.js";

// A key pressed anywhere on the page (Escape, "/" and "M").
function onShortcut(ev, { store, ui, render, toast, close, cancelClose, reallyClose, setStatus }) {
  const panel = ui.privacy || ui.starter || ui.settings || ui.profileEdit || ui.badgeCase;
  if (ev.key === "Escape" && (ui.sheet || panel)) {
    close();
    return;
  }
  const key = shortcutKey(ev);
  // "/" jumps to the search box. An open movie closes first; a panel like Settings
  // stays put, so choices you haven't saved in it aren't thrown away.
  if (key === "/" && !panel && !ui.signIn) {
    ev.preventDefault(); // without this, the "/" itself lands in the search box
    if (ui.sheet) {
      cancelClose();
      reallyClose();
    }
    ui.focusSearch = true; // app.js puts the cursor in the box once Search is drawn
    if (ui.tab === "search") render();
    else location.hash = "#search";
  }
  // "M" Marks the open movie; M again unmarks it. A movie you've watched is left
  // alone, because moving it back to Marked would wipe its rating.
  if (key === "m" && ui.sheet) {
    const now = store.state.me.entries[ui.sheet]?.s;
    if (now === "watched") toast("You've already watched this one");
    else setStatus(ui.sheet, now === "want" ? "" : "want", now === "want" ? "Unmarked" : undefined);
  }
}

export function bindEvents({ store, ui, render, toast, getCtx }) {
  // Store changes return false when they can't happen yet.
  const did = (ok, message) => {
    if (ok === false) toast(refused(store.state));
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
    Object.assign(ui, { sheet: id, privacy: false, starter: null, settings: false, exportText: "", justOpened: true, triggers: null, profileEdit: null, badgeCase: null });
    // Overview and cast are already saved for every catalog movie, so just read them.
    store.getDetails(id).then((d) => {
      if (d) render();
    });
    loadLook(id, store.state.posters.get(id), render); // colour the card from its poster
    store.getWatch?.(id).then((w) => {
      // where to watch, shown on the page
      if (w && ui.sheet === id) render();
    });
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
    if (!panel || motionOff()) {
      reallyClose();
      return;
    }
    if (closeTimer) return;
    document.querySelector("#sheet").classList.add("out");
    closeTimer = setTimeout(() => {
      closeTimer = null;
      document.querySelector("#sheet").classList.remove("out");
      reallyClose();
    }, 170);
  };
  bindBack({ isOpen: () => panelOpen(ui), close }); // the phone's Back button closes it too
  bindSwipeClose({ close });                         // and so does dragging a movie down
  // Putting a movie on a list: "watched", "want" (Marked) or "" (neither).
  const setStatus = (id, status, msg = status === "want" ? "Marked it!" : status === "watched" ? "Nice. Now rate it." : "", tapped = null) => {
    if (!did(store.setStatus(id, status || null), msg)) return;
    if (status) lightUp(tapped); // the button lights up before the page redraws (ui/snappy.js)
    if (status === "want") {
      ui.flip = id;
      play("mark");
      hop();
    } else play(status === "watched" ? "star" : "click");
  };

  const actions = makeActions({ store, ui, render, toast, getCtx, did, open, close, cancelClose });
  const taps = makeTaps({ store, ui, render, toast, getCtx, did, open, setStatus });
  const TAPS = tapSelector(taps);

  // Actions that make their own sound; every other tap gets a soft click.
  const OWN_SOUND = new Set(["friend-add", "friend-accept-all", "inbox-add", "close", "settings-open"]);

  watchPosters(document);

  document.addEventListener("click", (ev) => {
    if (ev.target.closest(".side")) return; // the settings sidebar has its own handler
    const t = ev.target.closest(TAPS);
    if (!t) return;
    const d = t.dataset;
    for (const [word, tap] of Object.entries(taps)) {
      if (d[word] !== undefined && tap(d, t, ev) !== false) return;
    }
    if (Object.hasOwn(actions, d.action)) {
      if (!OWN_SOUND.has(d.action)) play("click");
      actions[d.action](d, t);
      return;
    }
    play("click");
  });

  bindTyping({ store, ui, render, toast, getCtx });
  // Keyboard shortcuts. ui/shortcuts.js decides which key presses count (none while typing).
  document.addEventListener("keydown", (ev) => onShortcut(ev, { store, ui, render, toast, close, cancelClose, reallyClose, setStatus }));
  // Closing from inside the sidebar (the ✕ and the backdrop) goes through the same close.
  document.addEventListener("click", (ev) => {
    if (ev.target.closest(".side [data-action='close']")) close();
    if (ev.target.closest(".side [data-action='export'], .side [data-action='privacy']")) {
      actions[ev.target.closest("[data-action]").dataset.action]();
    }
  });
  bindSettingsEvents({ store, ui, render, toast, getCtx, did });
  bindSheetEvents({ ui, render, getCtx, toast, open, store, closeNow: () => {
    cancelClose();
    reallyClose();
  } });
  // Cast awards arrived from Wikidata: redraw if that movie's page is still open.
  onAwards((tmdbId) => {
    if (ui.sheet && store.state.tmdbIds?.get(ui.sheet) === tmdbId) render();
  });
}
