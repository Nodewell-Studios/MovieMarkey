// Your exclude settings: actors, directors, genres, movies and an age-rating limit.
// Excluded movies never appear in For You, Up next, Ask Markey picks or the quick start,
// and also leave Search if you turn that on. Pure functions, tested in tests/settings.test.js.
import { hasPerson } from "./filter.js";
import { RATING_ORDER } from "../data/ratings.js";

export const DEFAULT_SETTINGS = Object.freeze({
  exclude: Object.freeze({ people: [], genres: [], movies: [] }),
  maxRating: "any",     // "any" | "G" | "PG" | "PG-13" | "R"
  hideUnrated: false,   // also hide movies with no age rating, when a limit is set
  excludeInSearch: false,
  profileVisibility: "friends", // "friends" | "everyone"
  findable: false,      // let people find me by name on the Friends tab (website only)
  bellOff: Object.freeze([]), // kinds of bell notification turned off ("friends", "recs", ...)
});

// Why a movie is excluded, in words, or null if it isn't.
export function excludedBecause(movie, settings) {
  const s = settings || DEFAULT_SETTINGS;
  const ex = s.exclude || DEFAULT_SETTINGS.exclude;
  if (ex.movies.includes(movie.id)) return "You excluded this movie";
  const person = ex.people.find((p) => hasPerson(movie, p));
  if (person) return `You excluded ${person}`;
  const genre = ex.genres.find((g) => movie.genres.includes(g));
  if (genre) return `You excluded ${genre}`;
  if (s.maxRating && s.maxRating !== "any") {
    const limit = RATING_ORDER.indexOf(s.maxRating);
    const r = movie.rating;
    if (!r || r === "NR") return s.hideUnrated ? "Not rated, and you hide unrated movies" : null;
    if (RATING_ORDER.indexOf(r) > limit) return `Rated ${r}, above your ${s.maxRating} limit`;
  }
  return null;
}

export const isExcluded = (movie, settings) => excludedBecause(movie, settings) !== null;

export function excludeCount(settings) {
  const ex = settings?.exclude || DEFAULT_SETTINGS.exclude;
  return ex.people.length + ex.genres.length + ex.movies.length + (settings?.maxRating && settings.maxRating !== "any" ? 1 : 0);
}
