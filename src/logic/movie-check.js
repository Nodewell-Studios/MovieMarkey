// The checker every movie in a wave file passes before it joins MovieMarkey
// (scripts/add-wave.mjs). Movies people add on the site come from TMDB through the movies
// server function instead (migration 0035). Stricter than validate.js: validate.js keeps the page safe from bad data, this
// keeps the movie list complete and free of duplicates.
import { GENRES } from "../data/genres.js";
import { makeMovieId } from "./catalog.js";

const GENRE_SET = new Set(GENRES);
const THIS_YEAR = new Date().getFullYear();

// "The Dark Knight" and "dark knight, the" -> "dark knight"
export function titleKey(title) {
  return String(title || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// One check per field, in the order the errors are listed. Each adds what's wrong to
// `errors` and returns the field, cleaned up.
function checkTitle(raw, errors) {
  const title = typeof raw?.title === "string" ? raw.title.trim() : "";
  if (!title) errors.push("Title is missing.");
  else if (title.length > 120) errors.push("Title is over 120 characters.");
  return title;
}
function checkYear(raw, errors) {
  const year = Number(raw?.year);
  const hasYear = Number.isInteger(year) && year >= 1888 && year <= THIS_YEAR + 2;
  if (!hasYear) errors.push("Year is missing or not a real release year.");
  return year;
}
function checkGenres(raw, errors) {
  const genres = Array.isArray(raw?.genres) ? raw.genres : [];
  const bad = genres.filter((g) => !GENRE_SET.has(g));
  if (bad.length) errors.push(`Unknown genre: ${bad.join(", ")}. Use: ${GENRES.join(", ")}.`);
  if (!genres.length) errors.push("Pick at least 1 genre.");
  if (genres.length > 3) errors.push("At most 3 genres.");
  if (new Set(genres).size !== genres.length) errors.push("A genre is listed twice.");
  return genres;
}
function checkDirector(raw, errors) {
  const director = typeof raw?.director === "string" ? raw.director.trim() : "";
  if (!director) errors.push("Director is missing.");
  return director;
}
function checkRuntime(raw, errors) {
  const runtime = raw?.runtime == null || raw.runtime === "" ? null : Number(raw.runtime);
  if (runtime == null) errors.push("Runtime is missing.");
  else if (!Number.isInteger(runtime) || runtime < 1 || runtime > 600) errors.push("Runtime should be minutes, 1 to 600.");
  return runtime;
}
function checkCast(raw, errors) {
  const cast = (Array.isArray(raw?.cast) ? raw.cast : []).map((c) => (typeof c === "string" ? c.trim() : "")).filter(Boolean);
  if (!cast.length) errors.push("Add at least 1 main actor.");
  if (cast.length > 3) errors.push("At most 3 main actors.");
  return cast;
}

// Returns { movie, errors, warnings }. A movie with any error must not be added.
export function checkMovie(raw) {
  const errors = [];
  const warnings = [];
  const title = checkTitle(raw, errors);
  const year = checkYear(raw, errors);
  const genres = checkGenres(raw, errors);
  const director = checkDirector(raw, errors);
  const runtime = checkRuntime(raw, errors);
  const cast = checkCast(raw, errors);

  const rating = raw?.rating ?? null;
  if (rating !== null && !["G", "PG", "PG-13", "R", "NC-17", "NR"].includes(rating)) errors.push("Age rating should be G, PG, PG-13, R, NC-17 or NR.");
  if (rating === null) warnings.push("No age rating: it will count as not rated.");

  if (errors.length) return { movie: null, errors, warnings };
  const movie = {
    id: makeMovieId(title, year),
    title,
    year,
    genres: genres.slice(),
    director,
    runtime,
    cast,
    rating: rating || "NR",
  };
  return { movie, errors, warnings };
}

// Movies that look like the same film: same title (ignoring "The", punctuation, case)
// and a year within 1. Returns the existing movie, or null.
export function findDuplicate(movie, existing) {
  const key = titleKey(movie.title);
  return existing.find((m) => m.id === movie.id
    || (titleKey(m.title) === key && (!movie.year || !m.year || Math.abs(m.year - movie.year) <= 1))) || null;
}

// Checks a whole wave: every movie, duplicates inside the wave, and against the catalog.
export function checkWave(list, existing) {
  const report = { ok: [], problems: [] };
  if (!Array.isArray(list)) return { ok: [], problems: [{ index: -1, title: "", errors: ["The file must hold a list: [ {...}, {...} ]"] }] };
  const seen = [];
  list.forEach((raw, index) => {
    const { movie, errors, warnings } = checkMovie(raw);
    const title = raw?.title || `(movie ${index + 1})`;
    if (!movie) {
      report.problems.push({ index, title, errors });
      return;
    }
    const dupe = findDuplicate(movie, existing) || findDuplicate(movie, seen);
    if (dupe) {
      report.problems.push({ index, title, errors: [`Already in the list as "${dupe.title}" (${dupe.year}).`] });
      return;
    }
    seen.push(movie);
    report.ok.push({ movie, warnings });
  });
  return report;
}
