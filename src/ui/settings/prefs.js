// Settings kept on THIS device only: sound, motion, the theme (the look you picked), the tab
// MovieMarkey opens on, poster previews, the billboard, keyboard shortcuts, how you sort
// your Library, the text size, and the starter tips (on or off, and which ones you've seen). (Exclude lists and privacy are saved to your account instead, in your
// record's `settings`.)
//
// If you do this: add a new setting to DEFAULTS but not to the cleaning below
// Then this happens: it works until you reload, then quietly goes back to its default,
// because only cleaned values are read back from storage.
import { cleanTheme, themeById, DEFAULT_THEME } from "../../logic/themes.js";

const KEY = "moviemarkey:device";
// Text size: how much bigger the whole page is drawn (styles/base.css does the drawing).
export const TEXT_SIZES = [["normal", "Normal"], ["large", "Large"], ["xl", "Extra large"]];
export const START_TABS = [["home", "Home"], ["search", "Search"], ["library", "Library"], ["friends", "Friends"], ["taste", "Taste"]];
const DEFAULTS = {
  volume: 0.35, muted: false, reduceMotion: false, theme: DEFAULT_THEME,
  startTab: "home",       // the tab MovieMarkey opens on when the link has no #tab in it
  hoverPreview: true,     // pointing at a poster on a computer grows it into a preview card
  billboardAuto: true,    // the big billboard on Home moves to the next pick by itself
  shortcuts: true,        // the keyboard shortcuts (/ , M and 1 to 5)
  rememberSort: true,     // the Library keeps the order you picked after a reload
  sorts: {},              // that order, per list ({ watched: "rating" }); only kept while rememberSort is on
  textSize: "normal",     // Normal, Large or Extra large (TEXT_SIZES)
  tips: true,             // starter tips: one short tip the first time you open each main tab (ui/tips.js)
  tipsSeen: {},           // which tabs' tips you've put away ({ home: true })
  navOpen: true,          // computers: the top tabs start open; the little button at their end folds them into a bubble
};
const on = (v, d) => (typeof v === "boolean" ? v : d);
const cleanSorts = (v) => {
  const out = {};
  if (v && typeof v === "object") for (const k of ["watched", "want"]) if (typeof v[k] === "string" && v[k].length < 20) out[k] = v[k];
  return out;
};
const cleanSeen = (v) => {
  const out = {};
  if (v && typeof v === "object") for (const [k] of START_TABS) if (v[k] === true) out[k] = true;
  return out;
};

let prefs = { ...DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) || "null");
  if (saved && typeof saved === "object") {
    prefs = {
      volume: typeof saved.volume === "number" && saved.volume >= 0 && saved.volume <= 1 ? saved.volume : DEFAULTS.volume,
      muted: saved.muted === true,
      reduceMotion: saved.reduceMotion === true,
      theme: cleanTheme(saved.theme),
      startTab: START_TABS.some(([k]) => k === saved.startTab) ? saved.startTab : DEFAULTS.startTab,
      hoverPreview: on(saved.hoverPreview, DEFAULTS.hoverPreview),
      billboardAuto: on(saved.billboardAuto, DEFAULTS.billboardAuto),
      shortcuts: on(saved.shortcuts, DEFAULTS.shortcuts),
      rememberSort: on(saved.rememberSort, DEFAULTS.rememberSort),
      sorts: saved.rememberSort === false ? {} : cleanSorts(saved.sorts),
      textSize: TEXT_SIZES.some(([k]) => k === saved.textSize) ? saved.textSize : DEFAULTS.textSize,
      tips: on(saved.tips, DEFAULTS.tips),
      tipsSeen: cleanSeen(saved.tipsSeen),
      navOpen: on(saved.navOpen, DEFAULTS.navOpen),
    };
  }
} catch { /* storage blocked: defaults */ }

export const getPrefs = () => prefs;

export function setPrefs(patch) {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch { /* not saved, still applied */ }
  applyMotion();
}

// Animations are off if you chose so here, or if your device asks for less motion.
export function motionOff() {
  if (prefs.reduceMotion) return true;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function applyMotion() {
  document.documentElement.classList.toggle("calm", motionOff());
  // Text size rides along here because setPrefs() already calls this on every change.
  // Normal = no attribute at all, so the page is exactly as before (like the classic theme).
  if (prefs.textSize === "normal") document.documentElement.removeAttribute("data-textsize");
  else document.documentElement.setAttribute("data-textsize", prefs.textSize);
}

// The theme: puts the chosen look's name on the page (styles/themes.css does the rest) and
// tints the phone's status bar to match the header. The classic look removes the name
// instead, so the page is exactly as it was before themes existed.
// (src/index.html does the same thing in one line before the page first draws, so a saved
// theme never flashes the classic colours first.)
let fadeTimer = 0;
export function applyTheme({ fade = false } = {}) {
  const root = document.documentElement;
  const theme = themeById(prefs.theme);
  if (fade && !motionOff()) {
    root.classList.add("skin-fade");
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => root.classList.remove("skin-fade"), 450);
  }
  if (theme.id === DEFAULT_THEME) root.removeAttribute("data-skin");
  else root.setAttribute("data-skin", theme.id);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.bar);
}

export function setTheme(id) {
  setPrefs({ theme: cleanTheme(id) });
  applyTheme({ fade: true });
}
