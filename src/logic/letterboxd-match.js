// Import from Letterboxd, step 3: each Letterboxd film -> a movie in MovieMarkey's catalog, by
// title and year (logic/letterboxd.js has the other steps; tests/app/letterboxd.test.js tests them all).
import { otherSpelling } from "./catalog.js";
import { isSafeId } from "./validate.js";

const norm = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const squish = (s) => s.replace(/[^a-z0-9]+/g, "");
const noArticle = (s) => s.replace(/^(the|a|an)\s+/, "");
// The ways one title gets written: as printed, with "II" as "2" and "&" as "and", and
// without a leading "The". All squished to letters and numbers, so "Spider-Man" and
// "Spider Man" are the same.
function spellings(title) {
  const t = norm(title).trim();
  const other = otherSpelling(t);
  return [...new Set([t, other, noArticle(t), noArticle(other)].map(squish).filter(Boolean))];
}

// Looks up every catalog movie by each spelling of its title, once, so matching a
// thousand films is a thousand quick look-ups and not a thousand walks through the catalog.
export function buildIndex(movies) {
  const byTitle = new Map(); // squished title -> movies with that title (any year)
  const byYear = new Map();  // year -> [{ movie, title }]
  for (const m of movies) {
    if (!m || !isSafeId(m.id)) continue;
    for (const s of spellings(m.title)) {
      if (!byTitle.has(s)) byTitle.set(s, []);
      if (!byTitle.get(s).includes(m)) byTitle.get(s).push(m);
    }
    if (m.year) {
      if (!byYear.has(m.year)) byYear.set(m.year, []);
      byYear.get(m.year).push({ movie: m, title: norm(m.title).trim() });
    }
  }
  return { byTitle, byYear };
}

// One title is the other with a subtitle on the end: "Borat" and "Borat: Cultural Learnings...".
const SUBTITLE = /^\s*(:|-|–|—)/;
const extends_ = (long, short) => long.length > short.length && long.startsWith(short) && SUBTITLE.test(long.slice(short.length));

// Finds the catalog movie for one Letterboxd film. Returns { movie, how } or null.
//   how "exact"  same title (allowing spelling) and same year: safe to bring in
//   how "close"  nearly: the year is one off, or one title has a subtitle the other lacks.
//                The preview lists these so the person can untick a wrong one.
//
// If you do this: match on the title alone and ignore the year
// Then this happens: someone's rating for Dune (1984) lands on Dune (2021), and their taste
// profile quietly learns something that isn't true.
export function matchFilm(film, index) {
  const names = spellings(film.name);
  const withYear = (year) => {
    for (const s of names) {
      const hit = (index.byTitle.get(s) || []).find((m) => m.year === year);
      if (hit) return hit;
    }
    return null;
  };
  if (film.year) {
    const exact = withYear(film.year);
    if (exact) return { movie: exact, how: "exact" };
    // Sites disagree by a year when a film opened at a festival one year and in cinemas the next.
    const near = withYear(film.year - 1) || withYear(film.year + 1);
    if (near) return { movie: near, how: "close" };
    const title = norm(film.name).trim();
    if (title.length >= 3) {
      const subs = (index.byYear.get(film.year) || []).filter((c) => extends_(c.title, title) || extends_(title, c.title));
      if (subs.length === 1) return { movie: subs[0].movie, how: "close" };
    }
    return null;
  }
  // No year on the Letterboxd side: only when exactly one movie has that title.
  for (const s of names) {
    const all = index.byTitle.get(s) || [];
    if (all.length === 1) return { movie: all[0], how: "close" };
  }
  return null;
}

// Every film, matched. Two films that land on the same movie are joined into one.
export function matchFilms(films, movies) {
  const index = buildIndex(movies);
  const byMovie = new Map();
  const missing = [];
  for (const film of films) {
    const hit = matchFilm(film, index);
    if (!hit) {
      missing.push(film);
      continue;
    }
    const had = byMovie.get(hit.movie.id);
    if (!had) {
      byMovie.set(hit.movie.id, { film, movie: hit.movie, how: hit.how });
      continue;
    }
    if (had.how !== "exact" && hit.how === "exact") {
      byMovie.set(hit.movie.id, { film, movie: hit.movie, how: "exact" });
    }
  }
  const matched = [...byMovie.values()];
  // Films you watched come first in the missing list (they matter more than a watchlist miss), newest first.
  missing.sort((a, b) => Number(b.watched) - Number(a.watched) || (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name));
  return { matched, missing, exact: matched.filter((m) => m.how === "exact").length, close: matched.filter((m) => m.how === "close").length };
}
