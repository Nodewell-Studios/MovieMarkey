// The movie bot's rules (scripts/movie-bot.mjs, NOD-499): which TMDB movies are worth adding,
// and how one TMDB answer becomes a wave entry. No AI: plain rules, so the same movie always
// gets the same answer. Kept here (not in the script) so tests/movie-bot.test.js can check them.
import { GENRES } from "../data/genres.js";
import { titleKey } from "./movie-check.js";

// How many people must have rated a movie on TMDB before the bot adds it.
// The catalog's least-known movies have about 400 votes, so older films need 500 to get in.
// New releases haven't had time to collect votes, so this year and last year need 300.
// (The first real run, Dec 14 2026, tried 150: 300 movies came in, mostly foreign releases
// nobody here had heard of, with 150-300 votes. 300 keeps the ones people talk about.)
//
// If you do this: drop OLD_FLOOR to 50
// Then this happens: thousands of films nobody has heard of flood Search and For You.
export const OLD_FLOOR = 500;
export const NEW_FLOOR = 300;
export const floorFor = (year, thisYear) => (year >= thisYear - 1 ? NEW_FLOOR : OLD_FLOOR);

// Size limits, so the movie file phones download stays quick. Every 1,000 movies adds about
// 47 KB (gzipped) to it. 9,789 movies = 447 KB; 12,000 = about 550 KB.
export const MAX_PER_RUN = 300;
export const MAX_CATALOG = 12000;

const GENRE_MAP = { "Science Fiction": "Sci-Fi", Music: "Musical" };
const RATINGS = ["G", "PG", "PG-13", "R", "NC-17"];

// The US certificate, preferring the theatrical release. Anything else counts as not rated.
export function usRating(releaseDates) {
  const us = (releaseDates?.results ?? []).find((r) => r?.iso_3166_1 === "US");
  const certs = (us?.release_dates ?? []).filter((d) => typeof d?.certification === "string" && d.certification.trim());
  certs.sort((a, b) => (a.type === 3 ? 0 : 1) - (b.type === 3 ? 0 : 1));
  const c = certs[0]?.certification.trim();
  return RATINGS.includes(c) ? c : "NR";
}

// One /movie/{id}?append_to_response=credits,release_dates answer -> a wave entry, or null
// when it isn't a fit: adult or NC-17, a short (under 40 minutes), not released yet, or
// missing something the catalog needs (a genre we use, a director, a main actor).
export function waveEntry(raw, today = new Date()) {
  if (!raw || raw.adult) return null;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const released = String(raw.release_date ?? "");
  const year = Number.parseInt(released.slice(0, 4), 10);
  if (!title || title.length > 120 || !Number.isFinite(year) || released > today.toISOString().slice(0, 10)) return null;
  const genres = [...new Set((raw.genres ?? []).map((g) => GENRE_MAP[g?.name] ?? g?.name).filter((g) => GENRES.includes(g)))].slice(0, 3);
  const directors = [...new Set((raw.credits?.crew ?? []).filter((c) => c?.job === "Director").map((c) => c?.name).filter(Boolean))];
  const cast = [...(raw.credits?.cast ?? [])]
    .sort((a, b) => (a?.order ?? 99) - (b?.order ?? 99))
    .map((c) => (typeof c?.name === "string" ? c.name.trim() : ""))
    .filter(Boolean)
    .slice(0, 3);
  const runtime = Number.isInteger(raw.runtime) ? raw.runtime : 0;
  const rating = usRating(raw.release_dates);
  if (!genres.length || !directors.length || !cast.length || runtime < 40 || runtime > 600 || rating === "NC-17") return null;
  const director = (directors.length > 2 ? `${directors.slice(0, 2).join(", ")} & others` : directors.join(" & ")).slice(0, 80);
  return { title, year, genres, director, runtime, cast, rating, tmdbId: raw.id, score: raw.vote_average, votes: raw.vote_count ?? 0, posterPath: raw.poster_path ?? null };
}

// The title check (findDuplicate) misses a film whose official title is longer than ours:
// "Borat: Cultural Learnings of America..." vs "Borat". Same director, a year apart at most,
// and the same first word means it's the same film.
//
// If you do this: also count "same director, same length" as the same film
// Then this happens: The Dictator (2012) blocks any other 83-minute Larry Charles film from 2011-2013.
export function sameFilmByDirector(entry, catalog) {
  const first = titleKey(entry.title).split(" ")[0];
  if (!first) return null; // no letters to compare (a title in another alphabet): leave it to the title check
  return catalog.find((m) => m.director === entry.director
    && Math.abs((m.year ?? 0) - entry.year) <= 1
    && titleKey(m.title).split(" ")[0] === first) || null;
}
