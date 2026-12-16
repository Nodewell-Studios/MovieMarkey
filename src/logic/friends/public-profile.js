// The public profile link (NOD-443): rules shared by Settings (ui/settings/public-profile.js) and
// the public page itself (public/u.js). No screen code here, so both can use it.
//
// What a stranger sees is a COPY, written from your record: your favourite four, your top
// 3 genres, your equipped badges, your accent colour and how many movies you've watched
// (plus your first name, which the database adds). Nothing else is ever in it.
// The database (supabase/migrations/0014_public_profile.sql) refuses any other shape.
//
// If you do this: add a field to snapshot()
// Then this happens: the database refuses every save (it only accepts the fields above),
// so the copy stops updating. Change the migration, the privacy policy, "What we store"
// and SEES (below) together.
import { wordProblem } from "../words.js";
import { GENRES } from "../../data/genres.js";
import { LIMITS } from "../limits.js";

const FAV_TITLE_CHARS = 200; // a favourite's title on the public page

// The end of the link: 3 to 30 lower-case letters, numbers or dashes, no dash at either end.
// The same rule as the database's.
const HANDLE = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/;
const MOVIE_ID = /^[a-z0-9][a-z0-9:_-]{0,119}$/;
const BADGE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const ACCENTS = ["red", "gold", "orange", "green", "teal", "blue", "purple", "pink"];

// What strangers can see, and what they never can. Settings shows these lists word for
// word, so the switch says exactly what it does.
export const SEES = ["Your first name", "Your favourite four", "Your top 3 genres", "The badges you've equipped", "How many movies you've watched"];
export const NEVER = ["Your ratings or reviews", "Your Library, lists or watchlist", "Your friends", "Your full name, photo or email"];

// Tidy what someone typed: "  Titus_K! " -> "titus-k".
export function cleanHandle(raw) {
  return String(raw ?? "").trim().toLowerCase()
    .normalize("NFKD").replace(/[̀-ͯ]/g, "") // é -> e
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, LIMITS.handle.max).replace(/-+$/, "");
}

// "" if the handle is fine, otherwise what's wrong, in plain words.
export function handleProblem(h) {
  if (!h) return "Pick a name for your link.";
  if (h.length < 3) return "Use at least 3 letters or numbers.";
  if (h.length > LIMITS.handle.max) return LIMITS.handle.says;
  if (!HANDLE.test(h)) return "Use only letters, numbers and dashes.";
  return wordProblem(h, true);
}

// A first guess at a handle from your name. Strangers see your first name anyway, so it
// starts from that; too short a name gets "-movies" on the end ("al" -> "al-movies").
export function suggestHandle(name) {
  const first = cleanHandle(String(name || "").trim().split(/\s+/)[0]);
  if (first.length >= 3) return first;
  return first ? `${first}-movies` : "movie-fan";
}

// A different guess when the first one is taken: "titus" -> "titus-427".
export function retryHandle(h, rand = Math.random) {
  const base = h.slice(0, LIMITS.handle.max - 4).replace(/-+$/, "") || "movie-fan"; // room for "-427"
  return `${base}-${100 + Math.floor(rand() * 900)}`;
}

// After you block someone (NOD-539): the link name with 6 random letters or numbers on the
// end, "titus" -> "titus-k3x9qa". 36^6 is about 2 billion endings, so the person you blocked
// can't guess their way back to your page (retryHandle's 900 endings they could).
const ENDING = "abcdefghijklmnopqrstuvwxyz0123456789";
const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export function blockHandle(h, bytes = randomBytes) {
  const base = String(h || "").slice(0, LIMITS.handle.max - 7).replace(/-+$/, "") || "movie-fan"; // room for "-k3x9qa"
  return `${base}-${[...bytes(6)].map((b) => ENDING[b % ENDING.length]).join("")}`;
}

// The site's address. tests/app/public-profile.test.js checks it still matches SITE_URL in
// src/share.js.
export const SITE = "https://moviemarkey.com/";
export const publicLink = (handle) => `${SITE}u.html#${handle}`;

// The copy strangers see, worked out from your record.
//   profile: your record's profile (favs, accent)   badges: the equipped badge ids, in order
//   taste:   logic/taste.js computeTaste()           byId: every movie by id
export function snapshot({ profile = {}, badges = [], taste = {}, byId = new Map() }) {
  const favs = (profile.favs || []).map((id) => byId.get(id)).filter((m) => m && MOVIE_ID.test(m.id)).slice(0, 4)
    .map((m) => ({ id: m.id, title: String(m.title || m.id).slice(0, FAV_TITLE_CHARS), year: Number.isInteger(m.year) && m.year >= 1870 && m.year <= 2100 ? m.year : null }));
  const genres = (taste.genres || []).map((g) => g.name).filter((g) => GENRES.includes(g)).slice(0, 3);
  return {
    favs,
    genres,
    badges: badges.filter((b) => BADGE_ID.test(b)).slice(0, 3),
    accent: ACCENTS.includes(profile.accent) ? profile.accent : "red",
    watched: Math.max(0, Math.min(1000000, taste.watchedCount | 0)),
  };
}

// Does the saved copy already match? Only then is a save skipped.
export function sameSnapshot(a, b) {
  if (!a || !b) return false;
  const pick = (x) => JSON.stringify([x.favs, x.genres, x.badges, x.accent, x.watched]);
  return pick(a) === pick(b);
}

// What came back from the database for a visitor, checked before it's drawn. Anything
// odd is dropped, so a broken row can't break the page.
export function readProfile(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.handle !== "string" || !HANDLE.test(raw.handle)) return null;
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    handle: raw.handle,
    name: str(raw.name, 30).trim(),
    favs: list(raw.favs).filter((f) => f && typeof f.id === "string" && MOVIE_ID.test(f.id) && typeof f.title === "string").slice(0, 4)
      .map((f) => ({ id: f.id, title: str(f.title, 200), year: Number.isInteger(f.year) ? f.year : null,
        poster: typeof f.poster === "string" && /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(f.poster) ? f.poster : "" })),
    genres: list(raw.genres).filter((g) => GENRES.includes(g)).slice(0, 3),
    badges: list(raw.badges).filter((b) => typeof b === "string" && BADGE_ID.test(b)).slice(0, 3),
    accent: ACCENTS.includes(raw.accent) ? raw.accent : "red",
    watched: Number.isInteger(raw.watched) && raw.watched >= 0 ? raw.watched : 0,
  };
}
