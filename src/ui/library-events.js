// The Library tab's own taps, typing and keys (the shared ones are in ui/events.js):
//   the find box, the quick filters, Sort (each list remembers its own),
//   "Not yet" on a check-in, "Back to top", arrow keys on Watched / Marked,
//   Esc to close "Pick for tonight", and where the cursor lands after "Show more".
// Nothing here is saved anywhere, except the Sort you pick (on this device, if Settings
// says to remember it). The rest lives in `ui` until you close the page.
import { getPrefs, setPrefs } from "./settings/prefs.js";

// Runs after the next redraw (a redraw waits for the next frame, so this waits for two).
const afterDraw = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

export function bindLibrary({ ui, render }) {
  const onLibrary = () => ui.tab === "library";
  // A movie page or a panel like Settings is open on top of the tab.
  const covered = () => Boolean(ui.sheet || ui.privacy || ui.starter || ui.settings || ui.profileEdit || ui.signIn);

  let timer = null;
  document.addEventListener("input", (ev) => {
    if (ev.target.id !== "lib-q") return;
    // Like Search: redraw once you pause, so fast typing stays smooth.
    ui.libQ = ev.target.value;
    clearTimeout(timer);
    timer = setTimeout(render, ui.libQ ? 90 : 0);
  });

  document.addEventListener("change", (ev) => {
    if (ev.target.id === "lib-genre") {
      ui.libGenre = ev.target.value;
      render();
      return;
    }
    if (ev.target.id !== "lib-sort") return;
    ui.sorts = { ...ui.sorts, [ui.lib]: ev.target.value };
    // Settings → Browsing → "Remember how I sort my Library": kept on this device.
    if (getPrefs().rememberSort) setPrefs({ sorts: { watched: ui.sorts.watched, want: ui.sorts.want } });
    render();
  });

  // Shortcuts into the Library from your Taste page: a genre, a director or actor, a
  // filter or an order. They always open Watched, with everything else cleared, so what
  // you see is exactly what you tapped.
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-libgo]");
    if (!t) return;
    const d = t.dataset;
    ui.lib = "watched";
    ui.libGenre = d.genre || "";
    ui.libQ = d.q || "";
    ui.libFilter = d.filter || "all";
    if (d.sort) ui.sorts = { ...ui.sorts, watched: d.sort };
    if (location.hash !== "#library") location.hash = "#library";
    else render();
    window.scrollTo(0, 0);
  });

  document.addEventListener("click", (ev) => {
    if (!onLibrary()) return;
    const t = ev.target.closest("[data-libf],[data-ci-skip],[data-lib-reset],[data-lib-top],#lib-more");
    if (!t) return;
    if (t.dataset.libf !== undefined) {
      ui.libFilter = t.dataset.libf;
      render();
      return;
    }
    if (t.dataset.ciSkip !== undefined) {
      ui.ciSkip = { ...ui.ciSkip, [t.dataset.ciSkip]: true };
      render();
      return;
    }
    if (t.dataset.libReset !== undefined) {
      ui.libQ = "";
      ui.libFilter = "all";
      ui.libGenre = "";
      render();
      afterDraw(() => document.getElementById("lib-q")?.focus());
      return;
    }
    if (t.dataset.libTop !== undefined) {
      window.scrollTo(0, 0);
      document.querySelector('#view [role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
      return;
    }
    // "Show more" (events.js adds the cards): put the cursor on the first new poster.
    //
    // If you do this: leave the cursor on the button
    // Then this happens: the button jumps to the bottom of the longer list and takes a
    // keyboard or screen reader user with it, past all 48 movies they asked to see.
    if (t.id === "lib-more") {
      const before = document.querySelectorAll("#lib-panel .grid.cards .card").length;
      afterDraw(() => document.querySelectorAll("#lib-panel .grid.cards .card .poster")[before]?.focus({ preventScroll: true }));
    }
  });

  document.addEventListener("keydown", (ev) => {
    if (!onLibrary() || covered()) return;
    // Left and Right move between Watched and Marked, the way tabs work everywhere else.
    const tab = ev.target.closest?.('.lbar [role="tab"]');
    if (tab && (ev.key === "ArrowLeft" || ev.key === "ArrowRight" || ev.key === "Home" || ev.key === "End")) {
      ev.preventDefault();
      ui.lib = ev.key === "Home" ? "watched" : ev.key === "End" ? "want" : ui.lib === "watched" ? "want" : "watched";
      render();
      afterDraw(() => document.getElementById(`lib-tab-${ui.lib}`)?.focus());
      return;
    }
    if (ev.key !== "Escape") return;
    // Esc empties the find box first, then closes "Pick for tonight".
    if (ev.target.id === "lib-q" && ui.libQ) {
      ev.preventDefault();
      ui.libQ = "";
      ev.target.value = "";
      render();
      return;
    }
    if (ui.tonight) {
      ui.tonight = null;
      render();
      afterDraw(() => document.getElementById("tn-open")?.focus());
    }
  });
}
