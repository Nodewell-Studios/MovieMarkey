// Recent searches: your last 5, shown under the Search box while it's empty. Tap one to
// search it again, the ✕ beside one to forget it, or "Clear" to forget them all.
//
// They are kept in THIS browser only (like the sound settings in prefs.js) and are never
// sent to the database. So they don't follow you to another device, nobody else can see
// them, and signing out forgets them.
//
// If you do this: save them to your account instead
// Then this happens: what you search becomes stored data about you, and the Privacy Policy
// and "What we store" would both be wrong until they list it.
import { esc } from "./dom.js";
import { play } from "./sound.js";
import { addRecent, cleanRecent } from "../logic/recent.js";

const KEY = "moviemarkey:recent-searches";
// Search shows results as you type, so there's no "Search" button to count a search by.
// Resting this long on what you typed counts as one.
const PAUSE = 1500;

let list = [];
try {
  list = cleanRecent(JSON.parse(localStorage.getItem(KEY) || "[]"));
} catch { /* storage blocked: start empty */ }

function save() {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch { /* not saved: they still show until the page closes */ }
}

export const getRecent = () => list;
export function clearRecent() {
  list = [];
  save();
}

// The row under the search box (drawn by views/search.js while the box is empty).
export function recentRow() {
  if (!list.length) return "";
  return `<div class="recent" role="group" aria-label="Recent searches">
    <span class="recent-h" aria-hidden="true">Recent</span>
    <div class="recent-list">${list.map((q) => `<span class="rchip"><button class="rchip-q" data-recent="${esc(q)}"
      title="${esc(q)}">${esc(q)}</button><button class="rx" data-recent-remove="${esc(q)}" aria-label="Forget ${esc(q)}" title="Forget this search">✕</button></span>`).join("")}</div>
    <button class="link" data-recent-clear aria-label="Clear recent searches">Clear</button>
  </div>`;
}

export function bindRecentSearches({ ui, render }) {
  let timer = null;
  // What this run of typing has saved so far. A run ends when the box is emptied, or
  // when you press Enter or open a movie (those lock the search in).
  let typed = null;

  const remember = (lock) => {
    clearTimeout(timer);
    const next = addRecent(list, ui.q, typed);
    if (next === list) return; // under 2 letters: not a search
    list = next;
    save();
    typed = lock ? null : list[0];
  };

  // If you do this: save on every letter
  // Then this happens: typing "alien" fills all 5 spots with "al", "ali", "alie"...
  // So one run of typing is one search: the newer text replaces the half-typed one.
  document.addEventListener("input", (ev) => {
    if (ev.target.id !== "q") return;
    clearTimeout(timer);
    if (!ev.target.value.trim()) {
      typed = null;
      return;
    }
    timer = setTimeout(() => remember(false), PAUSE);
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && ev.target.id === "q" && ui.q.trim()) remember(true);
  });
  document.addEventListener("click", (ev) => {
    const chip = ev.target.closest("[data-recent]");
    if (chip) {
      clearTimeout(timer);
      ui.q = chip.dataset.recent;
      list = addRecent(list, ui.q); // tapped again, so it moves to the front
      typed = null;
      save();
      play("click");
      render();
      return;
    }
    // The ✕ on one search forgets just that one.
    const x = ev.target.closest("[data-recent-remove]");
    if (x) {
      list = list.filter((q) => q !== x.dataset.recentRemove);
      if (typed === x.dataset.recentRemove) typed = null;
      save();
      play("click");
      render();
      return;
    }
    if (ev.target.closest("[data-recent-clear]")) {
      clearTimeout(timer);
      typed = null;
      clearRecent();
      play("click");
      render();
      return;
    }
    // Opening a movie from your results means the search found what you wanted.
    if (ui.tab === "search" && ui.q.trim() && ev.target.closest("#view [data-open]")) remember(true);
  });
}
