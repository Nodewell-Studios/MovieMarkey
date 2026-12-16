// The parts of the page every tab shares: the browser tab's title, the "you're offline"
// strip, Reload buttons, tapping the tab you're already on, the header that slides away
// on phones, and "Skip to content" for keyboards.
import { motionOff, getPrefs, setPrefs } from "../settings/prefs.js";
import { setAttr } from "../dom.js";
import { isTyping } from "../shortcuts.js";
import { panelOpen } from "../closing.js";
import { bindPanelFocus } from "../settings/panel-focus.js";

const TAB_NAMES = { home: "Home", search: "Search", library: "Library", friends: "Friends", taste: "Taste", series: "Series", stats: "Stats",
  share: "Share card", marathon: "Plan a marathon", diary: "Diary" };

// What the browser tab says: "Search · MovieMarkey". With several tabs open, or in your
// history, you can tell which MovieMarkey page is which.
//   waiting  how many things are waiting for you (inbox + friend requests): "(2) Home · MovieMarkey",
//            so a tab left open in the background shows there's something new
//   friend   the friend whose page is open: "Sam · Friends · MovieMarkey"
//   person   the actor or director whose page is open: "Christopher Nolan · MovieMarkey"
export function pageTitle(ui, { waiting = 0, friend = "", person = "" } = {}) {
  if (ui.signIn) return "Sign in · MovieMarkey";
  if (ui.tab === "person") return `${waiting > 0 ? `(${waiting}) ` : ""}${person ? `${person} · ` : ""}MovieMarkey`;
  const base = TAB_NAMES[ui.tab] ? `${TAB_NAMES[ui.tab]} · MovieMarkey` : "MovieMarkey";
  return `${waiting > 0 ? `(${waiting}) ` : ""}${friend && ui.tab === "friends" ? `${friend} · ` : ""}${base}`;
}

// Which tab a number key opens: 1 is Home ... 5 is Taste, the order they sit in the bar.
export const TAB_KEYS = { 1: "home", 2: "search", 3: "library", 4: "friends", 5: "taste" };

// How long a pop-up message stays (ms): longer messages get longer to be read.
export const toastTime = (text) => Math.min(6000, Math.max(2200, 1200 + String(text || "").length * 55));

// Back to the top of the page. Smooth, unless animations are turned down.
export function toTop(smooth = false) {
  const el = document.documentElement;
  if (smooth && !motionOff() && typeof el.scrollTo === "function") el.scrollTo({ top: 0, behavior: "smooth" });
  else {
    el.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
  }
}

// How far down (px) before the "Back to top" button shows.
const TOP_AFTER = 1400;

// How far you scroll (px) before the header leaves or comes back, so a wobbling thumb
// doesn't make it flicker.
const NUDGE = 8;

export function bindChrome({ ui, toast }) {
  const $ = (s) => document.querySelector(s);

  // ---- no pinch zoom on iPhones ---------------------------------------------
  // iPhones ignore "user-scalable=no" in the page's viewport tag. Safari sends its own
  // "gesture" events for a pinch, and cancelling them stops the zoom (base.css stops the rest).
  // If you do this: remove these lines. Then this happens: a pinch zooms on older iPhones.
  for (const type of ["gesturestart", "gesturechange"]) document.addEventListener(type, (ev) => ev.preventDefault(), { passive: false });

  // ---- offline ------------------------------------------------------------
  // The browser tells the page when the internet drops and when it's back.
  const showOffline = () => {
    const strip = $("#offline");
    if (!strip) return;
    strip.hidden = navigator.onLine !== false;
    if (!strip.hidden) document.body.classList.remove("top-away"); // keep the strip in view
  };
  window.addEventListener("offline", showOffline);
  window.addEventListener("online", () => {
    showOffline();
    toast("Back online");
  });
  showOffline();

  // ---- computers: the top tabs are an open glass pill you can fold into a bubble -----------------
  // Starts open. The little button at the pill's end folds it; tapping the bubble opens it again.
  // Remembered on this device only (prefs.navOpen). While folded, the tabs you're NOT on are
  // `inert` (not reachable by Tab or a screen reader) and the fold button says "Show the menu".
  const tabsNav = document.querySelector("nav.tabs");
  const fold = document.getElementById("tabs-toggle");
  const paintNav = () => {
    if (!tabsNav || !fold) return;
    const open = getPrefs().navOpen !== false;
    tabsNav.classList.toggle("is-shut", !open);
    setAttr(fold, "aria-expanded", String(open));
    setAttr(fold, "aria-label", open ? "Fold the menu into a bubble" : "Show the menu");
    setAttr(fold, "title", open ? "Fold the menu" : "Show the menu");
    for (const a of tabsNav.querySelectorAll("[data-tab]")) {
      const shut = !open && a.getAttribute("aria-current") !== "page";
      if (a.inert !== shut) a.inert = shut;
    }
  };
  if (tabsNav && fold) {
    paintNav();
    new MutationObserver(paintNav).observe(tabsNav, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
    fold.addEventListener("click", () => {
      setPrefs({ navOpen: getPrefs().navOpen === false });
      paintNav();
    });
    // Folded: tapping the bubble (the tab you're on) opens the menu instead of going anywhere.
    tabsNav.addEventListener("click", (ev) => {
      if (getPrefs().navOpen !== false || !ev.target.closest("[data-tab]")) return;
      ev.preventDefault();
      ev.stopPropagation();
      setPrefs({ navOpen: true });
      paintNav();
    }, true);
  }

  document.addEventListener("click", (ev) => {
    // Any button marked data-reload loads the page again (the error screens use it).
    if (ev.target.closest?.("[data-reload]")) {
      window.location.reload();
      return;
    }
    // "Skip to content": the cursor jumps past the header into the page.
    if (ev.target.closest?.("[data-skip]")) {
      ev.preventDefault(); // the link's own #view would otherwise count as a tab change
      $("#view")?.focus();
      return;
    }
    // Tapping the tab you're already on (or the name, on Home) goes back to the top,
    // the way phone apps do. A real tab change is handled by the address changing.
    const link = ev.target.closest?.("nav.tabs [data-tab], .brand");
    if (link && !ui.signIn && (link.dataset.tab || "home") === ui.tab) toTop(true);
  });

  // ---- phones: the header makes room ---------------------------------------
  // Scroll down and the header slides away; scroll up a little and it's back.
  //
  // If you do this: take out the "panel open" and "offline" checks
  // Then this happens: scrolling inside an open movie can hide the header behind it, and
  // the offline strip (which lives in the header) slides away with it.
  let lastY = 0;
  window.addEventListener("scroll", () => {
    const y = Math.max(0, window.scrollY || 0);
    const body = document.body;
    const up = $("#totop");
    if (up) up.hidden = y < TOP_AFTER; // "Back to top" shows once you're a few screens down
    if (body.classList.contains("no-scroll")) {
      lastY = y;
      return;
    }
    if (y < 80 || y < lastY - NUDGE || navigator.onLine === false) body.classList.remove("top-away");
    else if (y > lastY + NUDGE) body.classList.add("top-away");
    if (Math.abs(y - lastY) > NUDGE || y < 80) lastY = y;
  }, { passive: true });

  // ---- Back to top ----------------------------------------------------------
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest?.("#totop")) return;
    toTop(true);
    $("#view")?.focus({ preventScroll: true }); // the keyboard's cursor goes back up with you
  });

  // ---- the pop-up message: tap it to put it away ------------------------------
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest?.("#toast");
    if (t) t.hidden = true;
  });

  // ---- keyboard: 1 to 5 change tab, comma opens Settings ----------------------
  //
  // If you do this: take out the isTyping check
  // Then this happens: typing "2001" into Search throws you from tab to tab.
  document.addEventListener("keydown", (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat || ev.isComposing || isTyping(ev.target)) return;
    if (ui.signIn || panelOpen(ui) || !getPrefs().shortcuts) return; // shortcuts can be turned off in Settings
    if (TAB_KEYS[ev.key]) {
      ev.preventDefault();
      window.location.hash = `#${TAB_KEYS[ev.key]}`;
    }
    else if (ev.key === ",") {
      ev.preventDefault();
      $(".gear")?.click();
    }
  });

  // ---- the browser tab's name: what's waiting, and whose page is open ---------
  // Right after each draw this names the browser tab: the tab you're on, the bell's number
  // (ui/bell.js) and the open friend's name. With a movie open the movie's own name is left
  // alone (ui/movie-page/sheet-events.js), and app.js names only the sign-in page.
  //
  // If you do this: name the browser tab in app.js's draw() too, without the bell's number
  // Then this happens: the name blinks on every redraw, "(3) Friends" to "Friends" and back
  // (tests/app/app-idle.test.js "a tap inside a tab").
  const view = $("#view");
  const nameTab = () => {
    if (ui.sheet || ui.signIn) return;
    const bell = $("#bell-badge");
    const waiting = bell && !bell.hidden && !$("#bell-wrap")?.hidden ? Number(bell.dataset.n) || 0 : 0;
    const friend = ui.friend ? $("#view .fhead h2")?.textContent || "" : "";
    const person = ui.tab === "person" ? $("#pp-name")?.textContent || "" : ""; // an actor's or director's page is named after them
    const title = pageTitle(ui, { waiting, friend, person });
    if (document.title !== title) document.title = title;
  };
  try {
    if (view) new MutationObserver(nameTab).observe(view, { childList: true });
  } catch { /* very old browser: plain names */ }
  document.addEventListener("bell-count", nameTab); // the bell's number changed
  document.addEventListener("mm-drawn", nameTab); // a redraw that left #view as it was (app.js)

  bindPanelFocus({ ui });
}
