// Import from Letterboxd: the thinking part. No page code and nothing saved here, so every
// step can be tested on its own (tests/letterboxd.test.js).
//
// Letterboxd lets anyone download their account as a zip of spreadsheets (.csv files):
//   watched.csv    every film you've marked watched        Date, Name, Year, Letterboxd URI
//   ratings.csv    your star rating for each               ... + Rating
//   diary.csv      each time you logged a watch            ... + Rating, Rewatch, Tags, Watched Date
//   reviews.csv    what you wrote                          ... + Review
//   watchlist.csv  what you want to watch                  Date, Name, Year, Letterboxd URI
// The zip also holds profile.csv (your email, name, bio), comments, lists and likes.
// MovieMarkey only keeps movie things, so those are never read: see WANTED below.
//
// The steps, in order:
//   1. parseCsv        text -> rows
//   2. readExport      the files -> one record per film (watched? rating? review? watchlist?)
//   3. matchFilms      each film -> a movie in MovieMarkey's catalog (by title and year)
//   4. planImport      what would change in your Library, WITHOUT changing it (the preview)
// The page (ui/letterboxd.js) shows the plan, and only saves it when you say so.
import { otherSpelling } from "./catalog.js";
import { validRating, isSafeId, MAX_ENTRIES } from "./validate.js";

export { MAX_ENTRIES }; // the most movies one person's record holds (logic/validate.js)
const MAX_ROWS = 60000;           // rows read from one file: far past any real account
const REVIEW_MAX = 4000;          // the longest review MovieMarkey keeps

// ---- 1. the spreadsheet reader ---------------------------------------------------------
// A .csv is text: one row per line, commas between cells. A cell with a comma, a quote or
// a line break in it is wrapped in "quotes", and a quote inside it is written twice ("").
//
// If you do this: split each line on commas (the quick way)
// Then this happens: "Monsters, Inc." becomes two cells, every column after it shifts, and
// its year lands in the wrong place. A review with a line break in it splits into two rows.
export function parseCsv(textIn) {
  const text = String(textIn || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const endRow = () => { row.push(cell); cell = ""; if (row.length > 1 || row[0] !== "") rows.push(row); row = []; };
  while (i < text.length && rows.length < MAX_ROWS) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") endRow();
    else if (c === "\r") { if (text[i + 1] !== "\n") endRow(); }
    else cell += c;
    i += 1;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

// Rows -> objects by column name: [{ Name: "Heat", Year: "1995", ... }]
function table(textIn) {
  const rows = parseCsv(textIn);
  const head = (rows.shift() || []).map((h) => h.trim());
  return { head, rows: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()]))) };
}

// ---- 2. the files -> films --------------------------------------------------------------
// Which file is which. The name decides first; a loose file with another name ("my
// ratings.csv") is recognised by its columns.
const WANTED = ["watched", "ratings", "diary", "reviews", "watchlist"];
// Folders in the zip that aren't your movie lists: lists you made, films you liked, things
// you deleted. A zip from a Mac also carries a hidden __MACOSX folder.
const SKIP_FOLDERS = /(^|\/)(lists|likes|deleted|orphaned|__macosx)\//i;

// Files that are never opened, whatever is in them: not a .csv, in a folder that isn't a
// movie list, or one of the personal ones (profile.csv has your email, name and bio).
export function skipByName(name) {
  const path = String(name || "").replace(/\\/g, "/");
  const base = path.split("/").pop().toLowerCase();
  return SKIP_FOLDERS.test(path) || !base.endsWith(".csv") || base.startsWith(".") || /^(profile|comments|films|likes)\b/.test(base);
}

// "watched" | "ratings" | "diary" | "reviews" | "watchlist", or "" for a file to leave alone.
// With no `head` (a file still inside the zip) only the name is used.
export function fileKind(name, head = null) {
  if (skipByName(name)) return "";
  const base = String(name).replace(/\\/g, "/").split("/").pop().toLowerCase();
  const byName = WANTED.find((k) => base === `${k}.csv`) || WANTED.find((k) => base.includes(k)) || ""; // "watchlist (1).csv"
  if (!head) return byName;
  if (!head.includes("Name")) return "";
  if (WANTED.some((k) => base === `${k}.csv`)) return byName;
  if (head.includes("Review")) return "reviews";
  if (head.includes("Watched Date")) return "diary";
  if (head.includes("Rating")) return "ratings";
  return byName;
}

// "2024-03-15" -> that day at noon (noon, so no time zone can push it into the day before).
export function dayToTime(day) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(day || ""));
  if (!m) return 0;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], 12);
  return +m[1] >= 1900 && Number.isFinite(t) ? t : 0;
}

// Letterboxd saves a review with its formatting written as tags (<i>, <b>, <blockquote>,
// <br>). MovieMarkey reviews are plain text, so the tags come out and the words stay.
export function cleanReview(raw) {
  return String(raw || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|blockquote)>/gi, "\n")
    .replace(/<\/?[a-z][^>]{0,200}>/gi, "")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " }[e]))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, REVIEW_MAX);
}

const filmKey = (name, year) => `${name.toLowerCase()}|${year || ""}`;

// files: [{ name, text }]. Returns one record per film, however many files mention it:
//   { key, name, year, watched, at, rating, review: { text, at } | null, watchlist, wantAt, rewatches }
// plus which files were used and which were left alone.
export function readExport(files) {
  const films = new Map();
  const used = [];
  const skipped = [];
  const film = (r) => {
    const name = String(r.Name || "").slice(0, 200).trim();
    if (!name) return null;
    const y = Number.parseInt(r.Year, 10);
    const year = y >= 1880 && y <= 2100 ? y : null;
    const key = filmKey(name, year);
    if (!films.has(key)) films.set(key, { key, name, year, watched: false, at: 0, rating: null, ratedAt: 0, diaryRating: null, diaryRatedAt: 0, review: null, watchlist: false, wantAt: 0, rewatches: 0 });
    return films.get(key);
  };
  const stars = (v) => { const n = Number.parseFloat(v); return validRating(n) ? n : null; };

  for (const f of Array.isArray(files) ? files : []) {
    const { head, rows } = table(f?.text);
    const kind = fileKind(f?.name, head);
    if (!kind || !head.includes("Name")) { skipped.push(String(f?.name || "")); continue; }
    used.push({ name: String(f.name), kind, rows: rows.length });
    for (const r of rows) {
      const m = film(r);
      if (!m) continue;
      const logged = dayToTime(r.Date);
      if (kind === "watchlist") { m.watchlist = true; m.wantAt = Math.max(m.wantAt, logged); continue; }
      m.watched = true;
      // The day you watched it (diary and reviews know) beats the day you logged it.
      const seen = dayToTime(r["Watched Date"]) || logged;
      if (kind === "watched") { if (!m.at) m.at = seen; } else m.at = Math.max(m.at, seen);
      const r5 = stars(r.Rating);
      if (kind === "ratings") { if (r5) { m.rating = r5; m.ratedAt = logged; } }
      else if (r5 && seen >= m.diaryRatedAt) { m.diaryRating = r5; m.diaryRatedAt = seen; }
      if (kind === "diary" && /^yes$/i.test(r.Rewatch || "")) m.rewatches += 1;
      if (kind === "reviews") {
        const text = cleanReview(r.Review);
        // Reviewed twice (a rewatch)? The newest one is kept.
        if (text && (!m.review || seen >= m.review.at)) m.review = { text, at: seen };
      }
    }
  }
  const list = [...films.values()].map(({ ratedAt, diaryRating, diaryRatedAt, ...m }) => ({ ...m, rating: m.rating ?? diaryRating }));
  // ratings.csv holds the rating you'd see on Letterboxd today; a diary rating fills in if that file is missing.
  const count = (fn) => list.filter(fn).length;
  return {
    films: list,
    used,
    skipped,
    counts: {
      films: list.length,
      watched: count((m) => m.watched),
      rated: count((m) => m.watched && m.rating),
      reviews: count((m) => m.review),
      watchlist: count((m) => m.watchlist && !m.watched),
    },
  };
}

// ---- 3. films -> movies in the catalog ---------------------------------------------------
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
    if (!hit) { missing.push(film); continue; }
    const had = byMovie.get(hit.movie.id);
    if (!had) { byMovie.set(hit.movie.id, { film, movie: hit.movie, how: hit.how }); continue; }
    if (had.how !== "exact" && hit.how === "exact") { byMovie.set(hit.movie.id, { film, movie: hit.movie, how: "exact" }); }
  }
  const matched = [...byMovie.values()];
  // Films you watched come first in the missing list (they matter more than a watchlist miss), newest first.
  missing.sort((a, b) => Number(b.watched) - Number(a.watched) || (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name));
  return { matched, missing, exact: matched.filter((m) => m.how === "exact").length, close: matched.filter((m) => m.how === "close").length };
}

// ---- 4. the plan --------------------------------------------------------------------------
// Works out what bringing these in would change, and changes nothing. The rule: what you've
// already done in MovieMarkey always wins. The import only fills gaps:
//   not in your Library           -> added (Watched with its rating, or Marked)
//   Marked here, watched there    -> becomes Watched (you did watch it)
//   Watched here with no rating   -> gets the Letterboxd rating
//   anything else                 -> left exactly as it is
//   a review                      -> added only if you have none here for that movie
//
// options: { watched, watchlist, reviews } (each a switch on the preview)
// skip:    film keys the person unticked
//
// If you do this: let the import overwrite ratings you gave here
// Then this happens: someone who re-rated Heat from 4 to 5 last week gets their old 4 back,
// and has no way to know which of 800 movies changed.
export function planImport({ matched, entries = {}, reviews = {}, options = {}, skip = new Set(), now = Date.now() }) {
  const opt = { watched: true, watchlist: true, reviews: true, ...options };
  const next = { ...entries };
  const counts = { watched: 0, ratings: 0, marked: 0, moved: 0, filled: 0, kept: 0, reviews: 0, cut: 0 };
  // room: how many more movies fit. changed: movie ids this plan adds or changes, best rated
  // first (for the preview's posters).
  const plan = { opt, entries, reviews, now, next, counts, room: MAX_ENTRIES - Object.keys(entries).length, changed: [], addReviews: [] };

  for (const { film, movie } of matched) {
    if (skip.has(film.key)) continue;
    if (film.watched && opt.watched) planWatched(plan, film, movie.id);
    else if (film.watchlist && !film.watched && opt.watchlist) planWant(plan, film, movie.id);
  }
  const { changed, addReviews } = plan;
  changed.sort((a, b) => (next[b].r || 0) - (next[a].r || 0) || next[b].at - next[a].at);
  const total = counts.watched + counts.marked + counts.moved + counts.filled;
  return { entries: next, addReviews, counts, changed, total, nothing: total + counts.reviews === 0 };
}

// A film you watched on Letterboxd (and its review).
function planWatched(plan, film, id) {
  const { opt, entries, reviews, now, next, counts, changed } = plan;
  const old = entries[id];
  const rating = validRating(film.rating) ? film.rating : null;
  if (!old) {
    if (plan.room <= 0) { counts.cut += 1; return; }
    plan.room -= 1;
    next[id] = { s: "watched", r: rating, at: film.at || now };
    counts.watched += 1;
    if (rating) counts.ratings += 1;
    changed.push(id);
  } else if (old.s === "want") {
    next[id] = { s: "watched", r: rating, at: film.at || now, l: true }; // l: it was on your list first
    counts.moved += 1;
    if (rating) counts.ratings += 1;
    changed.push(id);
  } else if (!old.r && rating) {
    next[id] = { ...old, r: rating };
    counts.filled += 1;
    counts.ratings += 1;
    changed.push(id);
  } else counts.kept += 1;
  // The review goes with a watched movie only: your friends can read it.
  if (opt.reviews && film.review && !reviews[id] && next[id]?.s === "watched") {
    plan.addReviews.push({ movieId: id, review: { text: film.review.text, at: film.review.at || film.at || now } });
    counts.reviews += 1;
  }
}

// A film only on your Letterboxd watchlist.
function planWant(plan, film, id) {
  const { counts } = plan;
  if (plan.entries[id]) { counts.kept += 1; return; }
  if (plan.room <= 0) { counts.cut += 1; return; }
  plan.room -= 1;
  plan.next[id] = { s: "want", r: null, at: film.wantAt || plan.now };
  counts.marked += 1;
  plan.changed.push(id);
}

// The missing films as plain text, to copy somewhere: "Title (Year)" per line.
export const missingText = (missing) => missing.map((f) => `${f.name}${f.year ? ` (${f.year})` : ""}`).join("\n");
