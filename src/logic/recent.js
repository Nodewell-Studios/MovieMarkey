// Recent searches as a plain list, newest first. Nothing in this file saves anything:
// ui/recent-searches.js keeps the list in the browser.
export const MAX_RECENT = 5;
const MAX_LENGTH = 60;
const READ_BACK = 20; // the most pieces looked at in what was stored (only MAX_RECENT are kept)

const tidy = (q) => String(q ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// Puts a search at the front and keeps the newest 5. The same words again move up
// instead of repeating ("Alien" and "alien" count as one). `replace` is an entry to
// drop: the half-typed version of this same search ("incep" before "inception").
// Under 2 letters isn't a search, so the list comes back unchanged.
export function addRecent(list, q, replace = null) {
  const text = tidy(q);
  if (text.length < 2) return list;
  const old = replace ? tidy(replace) : "";
  const rest = list.filter((x) => !same(x, text) && !(old && same(x, old)));
  return [text, ...rest].slice(0, MAX_RECENT);
}

// Whatever was found in the browser's storage, made safe to show: at most 5 short
// pieces of text. Anything else (someone edited it by hand, or it broke) is dropped.
export function cleanRecent(raw) {
  if (!Array.isArray(raw)) return [];
  let out = [];
  for (const x of raw.slice(0, READ_BACK).reverse()) if (typeof x === "string") out = addRecent(out, x);
  return out;
}
