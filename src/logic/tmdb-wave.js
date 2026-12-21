// The movie bot's rules (scripts/movie-bot.mjs, NOD-499): which TMDB movies are worth adding,
// and how one TMDB answer becomes a wave entry. No AI: plain rules, so the same movie always
// gets the same answer. Kept here (not in the script) so tests/checks/movie-bot.test.js can check them.
import { GENRES } from "../data/genres.js";
import { titleKey } from "./movie-check.js";
import { hasBlockedWord } from "./words.js";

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

const DIRECTOR_CHARS = 80; // the longest directors line kept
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

// The catalog stays a place friends can browse without surprises, so, like the big TMDB
// waves before it, the bot leaves out explicit and extreme films. Two checks:
// TMDB keywords that mark them, and a short list of ones that slipped past the keywords
// on the bot's first runs (title key + year).
//
// If you do this: take a movie off SKIP
// Then this happens: the next monthly run adds it.
const RISKY_KEYWORDS = ["erotic movie", "erotica", "erotic", "softcore", "sexploitation", "explicit sex",
  "unsimulated sex", "torture porn", "pornography", "porn"];
const SKIP = new Set([
  "365 days 2020", "365 days this day 2022", "next 365 days 2022",
  "nymphomaniac vol i 2013", "nymphomaniac vol ii 2013",
  "human centipede 2 full sequence 2011", "human centipede 3 final sequence 2015",
  "caligula 1979", "emmanuelle 1974", "in realm of senses 1976", "megan is missing 2011", "i stand alone 1999",
]);
const isSkipped = (title, year) => SKIP.has(`${titleKey(title)} ${year}`);
function risky(raw) {
  const words = (raw?.keywords?.keywords ?? []).map((k) => String(k?.name ?? "").toLowerCase());
  return words.some((w) => RISKY_KEYWORDS.includes(w));
}

// One /movie/{id}?append_to_response=credits,release_dates,keywords answer -> a wave entry, or null
// when it isn't a fit: adult, NC-17, explicit (above), a short (under 40 minutes), not released yet, or
// missing something the catalog needs (a genre we use, a director, a main actor).
export function waveEntry(raw, today = new Date()) {
  if (!raw || raw.adult) return null;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const released = String(raw.release_date ?? "");
  const year = Number.parseInt(released.slice(0, 4), 10);
  if (!title || title.length > 120 || !Number.isFinite(year) || released > today.toISOString().split("T")[0]) return null;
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
  if (risky(raw) || isSkipped(title, year)) return null;
  // A title or name the word check would refuse is left out (NOD-561), so nobody gets told
  // off for writing a catalog title. To let one in: add it to data/allowed-phrases.js and a
  // migration that adds it to private.allowed_phrases, then run the bot again.
  if ([title, ...directors, ...cast].some((t) => hasBlockedWord(t, true))) return null;
  const director = (directors.length > 2 ? `${directors.slice(0, 2).join(", ")} & others` : directors.join(" & ")).slice(0, DIRECTOR_CHARS);
  return { title, year, genres, director, runtime, cast, rating, tmdbId: raw.id, score: raw.vote_average, votes: raw.vote_count ?? 0, posterPath: raw.poster_path ?? null };
}

// The title check (findDuplicate) misses a film we have under another title:
// "Borat: Cultural Learnings of America..." vs "Borat", "Twelve Monkeys" vs "12 Monkeys",
// "Like Stars on Earth" vs "Taare Zameen Par". It's the same film when the director is the same
// and either the year is the same, or the year is one off and the first word matches.
//
// If you do this: also count "same director, same length" as the same film
// Then this happens: The Dictator (2012) blocks any other 83-minute Larry Charles film from 2011-2013.
// The cost of this rule: a director's second film in the same year is skipped. That's rare,
// and skipping a movie is safer than adding one twice.
export function sameFilmByDirector(entry, catalog) {
  const first = titleKey(entry.title).split(" ")[0];
  return catalog.find((m) => m.director === entry.director && (m.year === entry.year
    || (first && Math.abs((m.year ?? 0) - entry.year) <= 1 && titleKey(m.title).split(" ")[0] === first))) || null;
}
