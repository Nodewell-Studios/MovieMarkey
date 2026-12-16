// Cast awards: asks Wikidata (straight from this browser) which major acting awards
// the cast won for a movie, and keeps the answer on this device so a movie opened
// again shows them at once, even offline. Only the movie's TMDB number is sent.
// A failed or slow lookup shows nothing and is tried again next time.
import { awardsUrl, parseAwards, AWARDS } from "../../logic/awards.js";

const KEY = "moviemarkey:awards";
const MAX_MOVIES = 150; // newest kept, the rest forgotten
const KEEP_MS = 30 * 24 * 60 * 60 * 1000; // 30 days, then asked again
const WAIT_MS = 8000;

const memory = new Map(); // tmdbId -> list (this visit)
const asking = new Map(); // tmdbId -> promise, so two opens don't ask twice
const failed = new Set(); // couldn't be had this visit: not asked again until the page reloads
const listeners = new Set();

// Called when a movie's awards arrive (only when there is at least one to show).
export function onAwards(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// For the page while it draws: the list if known, else starts the lookup (once) and
// gives undefined; onAwards listeners hear when it lands. Never asks twice.
export function wantAwards(tmdbId, fetchImpl) {
  const known = awardsFor(tmdbId);
  if (known || !tmdbId || failed.has(tmdbId) || asking.has(tmdbId)) return known;
  loadAwards(tmdbId, fetchImpl).then((list) => {
    if (!list) failed.add(tmdbId);
    else if (list.length) for (const fn of listeners) {
      try {
        fn(tmdbId, list);
      } catch { /* one listener can't stop the rest */ }
    }
  });
  return undefined;
}

function readSaved() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || "{}");
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch { return {}; }
}

function save(tmdbId, list) {
  try {
    const all = readSaved();
    all[tmdbId] = { at: Date.now(), list };
    const keep = Object.entries(all).sort((a, b) => (b[1]?.at || 0) - (a[1]?.at || 0)).slice(0, MAX_MOVIES);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* storage full or off: memory still has it */ }
}

// Known right now (this visit or saved on the device)? The list, or undefined.
/** @public tests/app/awards.test.js imports a fresh copy of this file, which knip can't follow */
export function awardsFor(tmdbId) {
  if (!tmdbId) return undefined;
  if (memory.has(tmdbId)) return memory.get(tmdbId);
  const saved = readSaved()[tmdbId];
  if (saved && Array.isArray(saved.list) && Date.now() - (saved.at || 0) < KEEP_MS) {
    const list = saved.list.filter(isAward); // a tampered copy can't put anything odd on the page
    memory.set(tmdbId, list);
    return list;
  }
  return undefined;
}

const isAward = (a) => a && typeof a.name === "string" && a.name.length <= 80 && AWARDS.includes(a.award)
  && typeof a.category === "string" && /^Best [A-Za-z –]{2,40}$/.test(a.category) && (a.year === null || Number.isInteger(a.year));

// Ask Wikidata (once per movie). Resolves to the list ([] when none), or null when it
// couldn't be had. fetchImpl is for tests.
/** @public tests/app/awards.test.js imports a fresh copy of this file, which knip can't follow */
export function loadAwards(tmdbId, fetchImpl = globalThis.fetch) {
  const known = awardsFor(tmdbId);
  if (known) return Promise.resolve(known);
  const url = awardsUrl(tmdbId);
  if (!url || typeof fetchImpl !== "function") return Promise.resolve(null);
  if (asking.has(tmdbId)) return asking.get(tmdbId);
  const stop = typeof AbortController === "function" ? new AbortController() : null;
  const timer = setTimeout(() => stop?.abort(), WAIT_MS);
  const p = fetchImpl(url, { headers: { Accept: "application/sparql-results+json" }, signal: stop?.signal })
    .then((res) => (res.ok ? res.json() : null))
    .then((json) => {
      if (!json) return null;
      const list = parseAwards(json);
      memory.set(tmdbId, list);
      save(tmdbId, list);
      return list;
    })
    .catch(() => null)
    .finally(() => {
      clearTimeout(timer);
      asking.delete(tmdbId);
    });
  asking.set(tmdbId, p);
  return p;
}

