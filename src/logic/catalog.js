// Pure helpers for movie ids, search and genres. No page or database code here,
// so these can be tested on their own (see tests/).

export { GENRES } from "../data/genres.js";
import { GENRES } from "../data/genres.js";
import { validateMovie, TITLE_CHARS } from "./validate.js";

// "Spider-Man: Into the Spider-Verse", 2018 -> "spider-man-into-the-spider-verse-2018"
// The longest a movie id's words get, so an id (with its year) stays well under 120 characters.
const ID_WORDS = 80;
export function makeMovieId(title, year) {
  const slug = String(title)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, ID_WORDS);
  return year ? `${slug}-${year}` : slug;
}

export function decadeOf(year) {
  return year ? `${Math.floor(year / 10) * 10}s` : "Unknown";
}

function norm(s) {
  return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Each movie's text, cleaned up once and remembered: searching ~10,000 movies on every
// key you type is quick when this work isn't redone each time.
//
// The text is remembered per movie OBJECT. A movie that changes arrives from the store
// as a new object (store.js builds one each time), so it gets fresh text by itself.
//
// If you do this: change a movie in place (movie.title = "New name")
// Then this happens: search keeps matching the old title, because this still holds the
// old text. Make a new object instead: { ...movie, title: "New name" }.
const texts = new WeakMap();
// Letters and numbers only: "Spider-Man" and "spiderman" both become "spiderman".
const squish = (s) => s.replace(/[^a-z0-9]+/g, "");
const SQUISH_MIN = 4; // shorter than this and squished text would match half the catalog
// A second way to type a title: sequel numbers as digits and "&" spelled out.
//   "Rocky II" -> "rocky 2"     "Fast & Furious" -> "fast and furious"
// V and X only count as numbers after another word, so "V for Vendetta" and "X-Men" are
// left alone while "Rocky V" still becomes "rocky 5".
//
// If you do this: only keep the title exactly as it's printed on the poster
// Then this happens: "rocky 2" finds nothing, because the poster says "II".
const ROMAN = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
export function otherSpelling(title) {
  return title
    .replace(/\s*&\s*/g, " and ")
    .replace(/(^|[^a-z0-9])(ii|iii|iv|vi|vii|viii|ix)(?![a-z0-9])/g, (_, pre, r) => `${pre}${ROMAN[r]}`)
    .replace(/([a-z0-9]:?\s)(v|x)(?![a-z0-9-])/g, (_, pre, r) => `${pre}${ROMAN[r]}`);
}
// How well a typed text fits a title: the whole title, its start, a whole word inside it
// ("art" in "The Art of Racing"), or just letters inside a word ("art" in "Party").
const WORD_END = /[a-z0-9']/;
function titleScore(title, q) {
  if (title === q) return 100;
  if (title.startsWith(q)) return 60;
  const at = title.indexOf(q);
  if (at < 0) return 0;
  return WORD_END.test(title[at - 1]) ? 40 : 50; // starts a word: a better match
}
function textOf(m) {
  let t = texts.get(m);
  if (!t) {
    const title = norm(m.title);
    const other = otherSpelling(title);
    const director = norm(m.director);
    const cast = (m.cast || []).map(norm);
    t = {
      title, director, cast,
      other: other === title ? "" : other,
      hay: `${title} ${other === title ? "" : other} ${director} ${cast.join(" ")} ${norm(m.genres.join(" "))} ${m.year}`,
      squishOther: other === title ? "" : squish(other),      // "rocky ii" -> "rocky2"
      squish: squish(title),                                  // "spider-man" -> "spiderman"
      words: title.split(/[^a-z0-9]+/).filter(Boolean),       // for "Did you mean"
    };
    texts.set(m, t);
  }
  return t;
}

// Does the text work for every movie ahead of time, so the first letter typed is quick too.
// from/to: do only that stretch of the list (ui/app.js does it a stretch at a time, so an
// old phone can still scroll in between).
export function prepareSearch(movies, from = 0, to = movies.length) {
  for (let i = from; i < to && i < movies.length; i++) textOf(movies[i]);
}

// Ranks movies for a search box. Title matches beat director or genre matches.
//
// Punctuation and spaces in a title don't have to be typed: "spiderman" finds Spider-Man,
// "wall e" finds WALL·E, "se7en" still finds Se7en.
//
// If you do this: only compare the text exactly as typed (it used to)
// Then this happens: "spiderman" finds nothing, because the title has a dash in it.
// Short forms and the long word count as the same: "ms peregrine" finds Miss Peregrine's
// Home for Peculiar Children, "mister" finds Mr. Holland's Opus.
//
// If you do this: take a pair out of SAME_WORD
// Then this happens: typing the other spelling of that word finds nothing again.
const SAME_WORD = [["ms", "miss"], ["mr", "mister"], ["dr", "doctor"], ["st", "saint"], ["vs", "versus"]];
const OTHER_WORD = new Map(SAME_WORD.flatMap(([a, b]) => [[a, b], [b, a]]));
// "ms peregrine" -> "miss peregrine"; null when no word has another spelling.
function swapWords(q) {
  const out = q.split(/\s+/).map((w) => OTHER_WORD.get(w.replace(/\.$/, "")) || w).join(" ");
  return out === q ? null : out;
}

// One typed letter finds titles with a word that starts with it: "d" gives Dune and The
// Dark Knight (Titus's pick, Dec 14). Titles that start with it come first ("The", "A" and
// "An" in front don't count as the start), then titles with it at the start of a later word.
//
// If you do this: let one letter match anywhere, the way longer text does (it used to)
// Then this happens: nearly every movie has a "d" somewhere in its title, cast or genre, so
// the list is most of the catalog in no useful order, and ranking ~10,000 movies makes the
// first letter the slowest moment of typing on an old phone (NOD-517).
const ARTICLE = /^(?:the|an|a)$/;
function startsWithLetter(movies, q, limit) {
  const ranks = [[], [], []]; // the whole title, the title's start, a later word's start
  for (const m of movies) {
    const { title, words } = textOf(m);
    if (title === q) ranks[0].push(m);
    else if (words.length && words[ARTICLE.test(words[0]) && words.length > 1 ? 1 : 0][0] === q) ranks[1].push(m);
    else if (words.some((w) => w[0] === q)) ranks[2].push(m);
  }
  const newest = (a, b) => b.year - a.year;
  return ranks.flatMap((list) => list.sort(newest)).slice(0, limit);
}

export function searchMovies(movies, query, limit = 40) {
  const q = norm(query).trim();
  if (!q) return [];
  if (/^[a-z0-9]$/.test(q)) return startsWithLetter(movies, q, limit);
  // "&" can be typed either way: the words compared are "fast", "and", "furious".
  const qAnd = q.replace(/\s*&\s*/g, " and ").trim();
  const words = (qAnd || q).split(/\s+/);
  const qSwap = swapWords(qAnd || q);
  const alts = words.map((w) => [w, OTHER_WORD.get(w.replace(/\.$/, ""))].filter(Boolean));
  const qs = squish(q);
  const scored = [];
  for (const m of movies) {
    const t = textOf(m);
    const { title, director, cast, hay } = t;
    const plain = alts.every((ws) => ws.some((w) => hay.includes(w)));
    const sq = qs.length < SQUISH_MIN ? "" : t.squish.includes(qs) ? t.squish : t.squishOther.includes(qs) ? t.squishOther : "";
    const squished = !!sq;
    if (!plain && !squished) continue;
    let score = 0;
    const fits = Math.max(titleScore(title, q), t.other ? titleScore(t.other, qAnd || q) : 0, qSwap ? titleScore(title, qSwap) : 0);
    if (fits) score += fits;
    else if (squished) score += sq === qs ? 90 : sq.startsWith(qs) ? 55 : 35;
    if (director.includes(q)) score += 20;
    if (cast.some((c) => c.includes(q))) score += 20;
    scored.push({ m, score });
  }
  scored.sort((a, b) => b.score - a.score || b.m.year - a.m.year);
  return scored.slice(0, limit).map((s) => s.m);
}

// ---- "Did you mean": titles one slip away from what was typed --------------------------
// One slip is one wrong letter ("inceptoin" has two swapped), one missing ("incepton") or
// one extra ("innception"). Used only when the normal search finds nothing, so a good
// search never gets slower or worse.
//
// Are these two words the same, or one slip apart?
export function oneSlipApart(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    // one wrong letter, or two neighbours swapped
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  // one letter missing from the shorter word
  return la < lb ? a.slice(i) === b.slice(i + 1) : a.slice(i + 1) === b.slice(i);
}

const LITTLE_WORDS = new Set(["the", "a", "an", "of", "for", "and", "in", "on", "to", "at", "my", "s"]);
const SLIP_MIN = 4; // a word this short must be typed right: "teh" is one slip from too much

// The closest titles to a search that found nothing, best known first.
// Every typed word has to fit a word of the title: exactly, as its start (the last word
// may be half-typed), or one slip away.
//
// If you do this: allow a slip in 3-letter words too
// Then this happens: "cat" suggests Car, Bat, Cut and Hat, and none of them is a typo fix.
export function didYouMean(movies, query, limit = 6) {
  const typed = norm(query).split(/[^a-z0-9]+/).filter(Boolean);
  if (!typed.length || !typed.some((w) => w.length >= SLIP_MIN)) return [];
  const squished = typed.join("");
  // The words that say which movie it is ("for", "the", "of" fit half the catalog).
  const key = typed.filter((w) => !LITTLE_WORDS.has(w));
  const out = [];
  for (const m of movies) {
    const t = textOf(m);
    let slips = 0;
    const ok = typed.every((w, i) => {
      if (t.words.includes(w)) return true;
      if (i === typed.length - 1 && w.length >= 2 && t.words.some((x) => x.startsWith(w))) return true;
      if (w.length >= SLIP_MIN && t.words.some((x) => oneSlipApart(w, x))) {
        slips++;
        return true;
      }
      return false;
    });
    // "spidermann": the whole title run together, one slip away
    const whole = !ok && squished.length >= SLIP_MIN && oneSlipApart(squished, t.squish);
    if (ok && slips || whole) {
      out.push({ m, slips: whole ? 1 : slips, extra: Math.abs(t.words.length - typed.length) });
      continue;
    }
    // "school for peculiar children": one word is wrong ("Home", not "School"), the rest fit.
    // Ranked after typo fixes.
    if (!ok && key.length >= 2) {
      const fit = (w) => t.words.includes(w) || t.words.includes(OTHER_WORD.get(w));
      const hits = key.filter((w) => fit(w) || (w.length > 3 && fit(w.replace(/s$/, "")))).length; // "peregrines"
      if (hits >= 2 && hits >= key.length - 1) out.push({ m, slips: 2, extra: Math.abs(t.words.length - typed.length) });
    }
  }
  // Fewest slips first, then titles about as long as what was typed. The sort keeps the
  // catalog's own order (best known first) for ties.
  out.sort((a, b) => a.slips - b.slips || a.extra - b.extra);
  return out.slice(0, limit).map((x) => x.m);
}

// Cleans up movie info typed by a person or sent back by Claude, then runs it
// through the same checkpoint as shared data (logic/validate.js).
export function cleanMovie(raw) {
  const title = typeof raw?.title === "string" ? raw.title.trim() : "";
  if (!title) return null;
  const year = Number.parseInt(raw?.year, 10);
  const okYear = year >= 1880 && year <= 2100 ? year : null;
  const runtime = Number.parseInt(raw?.runtime, 10);
  const genres = (Array.isArray(raw?.genres) ? raw.genres : [])
    .map((g) => GENRES.find((x) => x.toLowerCase() === String(g).toLowerCase().trim()))
    .filter(Boolean);
  return validateMovie(
    { title, year: okYear, genres, director: typeof raw?.director === "string" ? raw.director : "", runtime: Number.isFinite(runtime) ? runtime : null },
    makeMovieId(title.slice(0, TITLE_CHARS), okYear),
  );
}

// The first `n` of a list as sort(order) would put them, without sorting the whole list:
// each one is only compared with the few kept so far. Ties stay in the list's own order,
// the same as sort() leaves them.
export function firstFew(list, n, order) {
  const kept = [];
  for (const x of list) {
    if (kept.length === n && order(kept[n - 1], x) <= 0) continue; // no better than the last one kept
    let at = kept.length;
    while (at > 0 && order(kept[at - 1], x) > 0) at -= 1;
    kept.splice(at, 0, x);
    if (kept.length > n) kept.pop();
  }
  return kept;
}
