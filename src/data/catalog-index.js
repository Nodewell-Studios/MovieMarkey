// Lookups over the built-in movies, made the first time they're needed.
// On the website the movies arrive after the page starts (data/movies-file.js), so these
// can't be worked out when a file is first read: they'd be empty forever.
//
// If you do this: write `const fame = new Map(CATALOG.map(...))` at the top of a file
// Then this happens: on the website it's made while CATALOG is still empty, so Hidden gems,
// Search's order and the game all think no movie is famous.
import { CATALOG } from "./movies.js";

let made = -1, fameMap = new Map(), ids = new Set();
function fresh() {
  if (made === CATALOG.length) return;
  made = CATALOG.length;
  fameMap = new Map(CATALOG.map((m, i) => [m.id, i]));
  ids = new Set(fameMap.keys());
}
// A movie's place in the catalog, 0 = best known.
export function catalogFame() { fresh(); return fameMap; }
export function isCatalogId(id) { fresh(); return ids.has(id); }
