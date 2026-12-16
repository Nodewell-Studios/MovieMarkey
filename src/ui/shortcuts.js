// Keyboard shortcuts, for people on a computer:
//   /    jump to the search box
//   M    Mark the open movie (press it again to unmark)
//   Esc  close what's open
// This file only decides WHICH shortcut a key press is. ui/events.js acts on it.
//
// If you do this: take the isTyping check out of shortcutKey
// Then this happens: writing a review with the letter "m" in it Marks the movie, and
// typing "/" in any box throws you over to Search.

import { getPrefs } from "./settings/prefs.js";

// True while the cursor is in something you type or pick in.
export function isTyping(el) {
  return Boolean(el?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=\"false\"])"));
}

// "/" or "m" when this key press is a shortcut, "" when it isn't.
// Ctrl, Cmd and Alt combos belong to the browser (Cmd+M minimizes the window on a Mac),
// and a key that's held down only counts once.
export function shortcutKey(ev) {
  if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.repeat || ev.isComposing || isTyping(ev.target)) return "";
  if (!getPrefs().shortcuts) return ""; // turned off in Settings → Browsing
  const key = String(ev.key || "").toLowerCase();
  return key === "/" || key === "m" ? key : "";
}
