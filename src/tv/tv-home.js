// The TV app's Home, worked out on the server (supabase/functions/tv) with the SAME logic as
// the website's Home (ui/derive.js + ui/views/home.js), so Markey picks the same movies on both.
// Pure: no database, no network. Tested in tests/server/tv.test.js.
//
// If you do this: change how the website picks movies (recommend.js, rows.js)
// Then this happens: the TV follows automatically after `npm run functions:shared` and a redeploy of `tv`.
import { computeTaste, tasteMatch } from "../logic/taste.js";
import { recommend, diversify } from "../logic/for-you/recommend.js";
import { isExcluded } from "../logic/for-you/exclude.js";
import { becauseRows, genreRows, bestReason } from "../logic/for-you/rows.js";
import { reasonText } from "../ui/dom.js";

const half = (x) => Math.round(x * 2) / 2;
// How many tiles a TV row holds. A TV scrolls a row one tile at a time, so rows stay short.
const TOP_PICKS = 15;
const FRIENDS_ROW = 14;
const ROW = 30;
const LONG_ROW = 60;    // your own Up next and Recently watched
const FRIEND_FAVS = 20; // a friend's best rated, on their page
const QUERY_CHARS = 60;

// What the TV gets for one movie. Small on purpose: TVs have little memory.
function item(r, byId, nameOf) {
  const m = r.movie;
  const b = bestReason(r.reasons);
  return {
    id: m.id,
    title: m.title,
    year: m.year || null,
    runtime: m.runtime || null,
    genres: (m.genres || []).slice(0, 3),
    director: m.director || "",
    cast: (m.cast || []).slice(0, 4),
    score: half(r.score),
    why: b ? reasonText(b, (id) => byId.get(id)?.title || "a favourite", nameOf) : "",
  };
}

// catalog: every movie (built-in + added). me: your people doc. friends: [{ id, name, doc }] of
// accepted friends only. inbox: [{ id, from, movieId, at }] sent to you.
// Returns { hero, rows: [{ title, items }], rated, marked }.
export function tvHome({ catalog, me, friends = [], inbox = [] }) {
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const entries = me?.entries || {};
  const settings = me?.settings || {};
  const taste = computeTaste(entries, byId);
  const names = new Map(friends.map((f) => [f.id, f.name || "A friend"]));
  const nameOf = (id) => names.get(id) || "A friend";
  const fr = friends.map((f) => ({ id: f.id, entries: f.doc?.entries || {}, match: tasteMatch(entries, f.doc?.entries || {}) }));
  const allowed = catalog.filter((m) => !isExcluded(m, settings));
  const box = inbox.filter((r) => !me?.seen?.[r.id] && byId.has(r.movieId) && entries[r.movieId]?.s !== "watched");
  const base = { myEntries: entries, friends: fr, movies: allowed, inbox: box, starter: me?.starter || null, hidden: me?.hidden || {} };

  const unwatched = recommend({ ...base, limit: 1e6 });
  const upNext = recommend({ ...base, from: "want", limit: 1e6 });
  const ready = taste.ratedCount >= 3;
  const recs = taste.ratedCount || me?.starter?.love?.length ? diversify(unwatched, TOP_PICKS) : unwatched.slice(0, TOP_PICKS);
  const it = (r) => item(r, byId, nameOf);

  const rows = [];
  const [top, ...rest] = recs;
  if (rest.length) rows.push({ title: "Top picks for you", items: rest.map(it) });
  if (upNext.length) rows.push({ title: "Up next from your list", items: upNext.slice(0, ROW).map(it) });
  if (ready) {
    const used = new Set(recs.map((r) => r.movie.id));
    const loved = Object.entries(entries)
      .filter(([, e]) => e.s === "watched" && e.r)
      .map(([id, e]) => ({ movie: byId.get(id), rating: e.r, at: e.at }))
      .filter((x) => x.movie);
    for (const row of becauseRows({ loved, ranked: unwatched, used })) rows.push({ title: `Because you loved ${row.seed.title}`, items: row.items.map(it) });
    const friendsLoved = unwatched.filter((r) => !used.has(r.movie.id) && r.reasons.some((x) => x.type === "friend")).slice(0, FRIENDS_ROW);
    if (friendsLoved.length >= 4) {
      friendsLoved.forEach((r) => used.add(r.movie.id));
      rows.push({ title: "Your friends loved these", items: friendsLoved.map(it) });
    }
    for (const row of genreRows({ genres: taste.genres, avg: taste.avg, ranked: unwatched, used })) rows.push({ title: `Your top ${row.genre} picks`, items: row.items.map(it) });
  }
  return { hero: top ? it(top) : null, rows, rated: taste.ratedCount, marked: taste.wantCount };
}

// Mark it / Unmark from the TV. Returns the new entries, or null if nothing changes.
// Never touches a movie you've watched: its rating and review stay as they are.
export function markFromTv(entries, movieId, on, now = Date.now()) {
  const cur = entries?.[movieId];
  if (cur?.s === "watched") return null;
  if (on && cur?.s === "want") return null;
  if (!on && cur?.s !== "want") return null;
  const next = { ...(entries || {}) };
  if (on) next[movieId] = { s: "want", r: null, at: now };
  else delete next[movieId];
  return next;
}

// The 6-letter code the TV shows. No 0/O, 1/I/L: they're easy to mix up on a TV screen.
export const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function makeCode(randomBytes) {
  return [...randomBytes.slice(0, 6)].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
}
export const cleanCode = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

// ---- The other tabs: Library, Search, Taste, Friends -------------------------------------
// Same shape for every movie: item() above for picks; tvMovie() here adds what you did with it.
function tvMovie(m, entries, guesses) {
  const e = entries?.[m.id];
  return {
    id: m.id,
    title: m.title,
    year: m.year || null,
    runtime: m.runtime || null,
    genres: (m.genres || []).slice(0, 3),
    director: m.director || "",
    cast: (m.cast || []).slice(0, 4),
    score: e?.s === "watched" ? null : guesses?.has(m.id) ? half(guesses.get(m.id)) : null,
    mine: e?.s === "watched" && typeof e.r === "number" ? e.r : null,
    status: e?.s || "",
    why: "",
  };
}

function guessesFor({ catalog, me }) {
  const settings = me?.settings || {};
  const base = { myEntries: me?.entries || {}, movies: catalog.filter((m) => !isExcluded(m, settings)), starter: me?.starter || null, hidden: me?.hidden || {} };
  return new Map([...recommend({ ...base, limit: 1e6 }), ...recommend({ ...base, from: "want", limit: 1e6 })].map((r) => [r.movie.id, r.score]));
}

// Library: Up next (marked), recently watched, your highest rated.
export function tvLibrary({ catalog, me }) {
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const entries = me?.entries || {};
  const guesses = guessesFor({ catalog, me });
  const list = (s) => Object.entries(entries).filter(([id, e]) => e?.s === s && byId.has(id)).map(([id, e]) => ({ m: byId.get(id), e }));
  const want = list("want").sort((a, b) => (guesses.get(b.m.id) ?? 0) - (guesses.get(a.m.id) ?? 0));
  const watched = list("watched");
  const recent = [...watched].sort((a, b) => (b.e.at || 0) - (a.e.at || 0));
  const best = watched.filter((x) => typeof x.e.r === "number").sort((a, b) => b.e.r - a.e.r || (b.e.at || 0) - (a.e.at || 0));
  const it = (x) => tvMovie(x.m, entries, guesses);
  const rows = [];
  if (want.length) rows.push({ title: `Up next  (${want.length} marked)`, items: want.slice(0, LONG_ROW).map(it) });
  if (recent.length) rows.push({ title: `Recently watched  (${watched.length})`, items: recent.slice(0, LONG_ROW).map(it) });
  if (best.length >= 3) rows.push({ title: "Your highest rated", items: best.slice(0, ROW).map(it) });
  return { rows, watched: watched.length, marked: want.length };
}

// Search by title. Exact starts first, then the rest in catalog order (popular first).
// Letters from every alphabet are kept (Japanese, Russian, Greek titles), accents are
// dropped (é is found by e), and letters a TV keyboard doesn't have get their plain twin.
//
// If you do this: keep only a to z and 0 to 9
// Then this happens: "千と千尋の神隠し" folds to nothing and can never be found, and
// "Jørgen" becomes "j rgen", so typing "jorgen" misses it.
const TWINS = { ø: "o", æ: "ae", œ: "oe", ß: "ss", đ: "d", ð: "d", ł: "l", þ: "th", ı: "i" };
export const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/[øæœßđðłþı]/g, (c) => TWINS[c]).replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
export function tvSearch({ catalog, me, q }) {
  const query = fold(q).slice(0, QUERY_CHARS);
  if (!query) return { items: [] };
  const words = query.split(" ");
  const hits = [];
  for (const m of catalog) {
    const t = fold(m.title);
    if (!words.every((w) => t.includes(w))) continue;
    hits.push({ m, rank: t.startsWith(query) ? 0 : t.split(" ").some((w) => w.startsWith(words[0])) ? 1 : 2 });
    if (hits.length > 400) break;
  }
  hits.sort((a, b) => a.rank - b.rank);
  const guesses = guessesFor({ catalog, me });
  return { items: hits.slice(0, ROW).map((h) => tvMovie(h.m, me?.entries || {}, guesses)) };
}

// Taste: the numbers and lists on the website's Taste tab.
export function tvTaste({ catalog, me }) {
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const t = computeTaste(me?.entries || {}, byId);
  const groups = (list, n) => list.slice(0, n).map((g) => ({ name: g.name, count: g.count, avg: g.avg == null ? null : Math.round(g.avg * 10) / 10 }));
  return {
    watched: t.watchedCount,
    marked: t.wantCount,
    rated: t.ratedCount,
    hours: t.hours,
    avg: t.avg == null ? null : Math.round(t.avg * 10) / 10,
    style: t.style,
    tags: t.tags,
    genres: groups(t.genres, 6),
    directors: groups(t.directors, 4),
    decades: groups(t.decades, 4),
    favourites: t.favourites.map((f) => byId.get(f.id)).filter(Boolean).map((m) => tvMovie(m, me?.entries || {}, null)),
  };
}

// Friends: each friend's taste and favourites, best match first. friends: [{ id, name, doc }]
export function tvFriends({ catalog, me, friends = [] }) {
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const mine = me?.entries || {};
  return {
    friends: friends.map((f) => {
      const entries = f.doc?.entries || {};
      const t = computeTaste(entries, byId);
      const match = tasteMatch(mine, entries);
      const favs = Object.entries(entries)
        .filter(([id, e]) => e?.s === "watched" && typeof e.r === "number" && e.r >= 4 && byId.has(id))
        .sort((a, b) => b[1].r - a[1].r || (b[1].at || 0) - (a[1].at || 0))
        .slice(0, FRIEND_FAVS)
        .map(([id, e]) => ({ ...tvMovie(byId.get(id), mine, null), theirs: e.r }));
      return {
        name: f.name || "A friend",
        match: match.score,
        shared: match.shared,
        watched: t.watchedCount,
        avg: t.avg == null ? null : Math.round(t.avg * 10) / 10,
        genres: t.genres.slice(0, 3).map((g) => g.name),
        style: t.style.label,
        favourites: favs,
      };
    }).sort((a, b) => (b.match ?? -1) - (a.match ?? -1) || b.watched - a.watched),
  };
}
