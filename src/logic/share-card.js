// The share card's words and numbers (NOD-435). The card is a picture of your taste that
// you can save or send: your big numbers, four posters, top genres and a few findings.
// This file only decides WHAT goes on the card, as plain words and numbers. Drawing it is
// ui/share-card/share-card-draw.js, the page with the switches is ui/views/share-card.js.
// Pure functions: no screen, nothing saved, no AI. Tested in tests/tabs/share-card.test.js.
//
// The privacy rule of the card: a part that is switched off never reaches the picture.
// Each part below is one switch. buildShareCard() leaves a switched-off part out of what
// it returns, so the drawing code can't print it even by mistake.
//
// If you do this: hide a part in the drawing code instead (build everything, skip drawing)
// Then this happens: one forgotten "if" and your average rating is on a picture you
// already posted. Leaving it out here means there is nothing to forget.
import { computeStats, statsHighlights, STATS_MIN } from "./stats.js";
import { LIMITS } from "./limits.js";

export { STATS_MIN as CARD_MIN };

// The picture sizes, in pixels. Story fits Instagram, TikTok and Snapchat stories; Square
// fits a post or a group chat; Wide fits X, Discord and link previews.
export const CARD_SHAPES = {
  story: { key: "story", label: "Story", note: "Tall, for stories", w: 1080, h: 1920 },
  square: { key: "square", label: "Square", note: "For posts and chats", w: 1080, h: 1080 },
  wide: { key: "wide", label: "Wide", note: "For X and Discord", w: 1200, h: 630 },
};

// Every switch on the page. `hide` is the Taste page section it matches: if you hid that
// section from friends (Customize), the switch starts off here too.
// `quiet` parts start off for everyone: they come from the Stats page, which only you see.
export const CARD_PARTS = [
  { key: "numbers", label: "Big numbers", note: "Movies and hours watched", hide: "stats" },
  { key: "ratings", label: "My ratings", note: "Average, stars under posters, critic style", hide: "ratings" },
  { key: "posters", label: "Four posters", note: "Your favourite four, or the top of a year", hide: "favourites" },
  { key: "genres", label: "Top genres", note: "Your most watched genres", hide: "genres" },
  { key: "director", label: "Top director", note: "The director you watch most", hide: "directors" },
  { key: "actor", label: "Top actor", note: "The actor you watch most", hide: "actors" },
  { key: "habits", label: "Habits", note: "Biggest month, longest streak, movie day", quiet: true },
];

// Which switches start on. hidden: the sections hidden on your Taste page (profile.hide).
export function defaultParts(hidden = []) {
  const off = new Set(hidden);
  return Object.fromEntries(CARD_PARTS.map((p) => [p.key, !p.quiet && !off.has(p.hide)]));
}

// The name is typed by you on the page, and only then is it on the card. Tidied so a
// pasted paragraph can't wreck the layout.
export const NAME_MAX = LIMITS.shareCardName.max;
export function cleanName(text) {
  return String(text ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
}
// "Sam" -> "SAM'S", nothing -> "MY"
export function ownerWord(name) {
  const n = cleanName(name);
  return n ? `${n}'s`.toUpperCase() : "MY";
}

const num = (n) => Number(n).toLocaleString("en-US");
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;

// The four posters. All time: the favourite four you picked on your Taste page. A year
// (or nobody picked favourites): the best rated of the range, newest first on a tie.
// With "My ratings" off the order must not give ratings away, so it is the latest four.
function pickPosters(entries, byId, { profile, year, ratings }) {
  const inYear = (at) => year == null || (at >= new Date(year, 0, 1).getTime() && at < new Date(year + 1, 0, 1).getTime());
  const item = (id) => {
    const m = byId.get(id);
    const e = entries?.[id];
    if (!m) return null;
    return { id, title: m.title, year: m.year || null, genres: (m.genres || []).slice(0, 2), stars: ratings && e?.s === "watched" && typeof e.r === "number" ? e.r : null };
  };
  if (year == null) {
    const favs = (profile?.favs || []).map(item).filter(Boolean).slice(0, 4);
    if (favs.length) return { label: favs.length === 4 ? "Favourite four" : "Favourites", items: favs };
  }
  const watched = Object.entries(entries || {})
    .filter(([id, e]) => e?.s === "watched" && byId.has(id) && inYear(e.at > 0 ? e.at : 0))
    .map(([id, e]) => ({ id, r: typeof e.r === "number" ? e.r : null, at: e.at > 0 ? e.at : 0 }));
  if (ratings) {
    const rated = watched.filter((x) => x.r != null).sort((a, b) => b.r - a.r || b.at - a.at || a.id.localeCompare(b.id)).slice(0, 4);
    if (rated.length) return { label: year != null ? `Top of ${year}` : "Highest rated", items: rated.map((x) => item(x.id)) };
  }
  const latest = watched.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)).slice(0, 4);
  return latest.length ? { label: "Lately watched", items: latest.map((x) => item(x.id)) } : null;
}

// Everything the picture will say.
//   entries     your { movieId: { s, r, at } }
//   byId        Map of every movie
//   profile     your Taste profile (favs)
//   name        what you typed in "Name on the card" (may be empty)
//   year        a number, or null for all time
//   parts       { numbers: true, ratings: false, ... } the switches
//   styleLabel  your critic style from the Taste page ("Generous critic"), all time only
// Returns { enough: false } when there's too little to show.
export function buildShareCard({ entries, byId, profile = {}, name = "", year = null, parts = defaultParts(), styleLabel = "", now = Date.now() } = {}) {
  const s = computeStats(entries, byId, { now, year });
  const on = (key) => Boolean(parts?.[key]);
  const card = {
    enough: s.count >= STATS_MIN,
    count: s.count,
    year,
    owner: ownerWord(name),
    title: year != null ? `${year} at the movies` : "Taste in movies",
    style: "",
    numbers: [],
    posters: null,
    genres: [],
    tiles: [],
    site: "moviemarkey.com",
  };
  if (!card.enough) return card;
  const ratings = on("ratings");

  if (on("numbers")) {
    card.numbers.push({ value: num(s.count), label: s.count === 1 ? "movie" : "movies" });
    card.numbers.push({ value: num(s.hours), label: s.hours === 1 ? "hour" : "hours" });
  }
  if (ratings && s.avg != null) card.numbers.push({ value: s.avg.toFixed(1), label: "average", star: true });
  if (ratings && year == null && styleLabel && styleLabel !== "Just getting started") card.style = styleLabel;

  if (on("posters")) card.posters = pickPosters(entries, byId, { profile, year, ratings });

  if (on("genres")) {
    card.genres = s.genres.slice().sort((a, b) => b.share - a.share || b.count - a.count || a.name.localeCompare(b.name)).slice(0, 5)
      .map((g) => ({ name: g.name, share: g.share, percent: `${Math.round(g.share * 100)}%` }));
  }

  // The findings, as small tiles. Which ones exist (and their wording) comes from the Stats
  // page's own headlines, so the card and the page can never disagree.
  const heads = new Map(statsHighlights(s).map((h) => [h.key, h]));
  // Shorter labels than the page's where the page's would not fit a small tile.
  const SHORT = { director: "Top director", actor: "Top actor" };
  const tile = (key, note) => {
    const h = heads.get(key);
    if (h) card.tiles.push({ key, label: SHORT[key] || h.label, value: h.value, note: note ?? h.note });
  };
  const who = (p) => `${plural(p.count, "movie")}${ratings && p.avg != null ? ` · ${p.avg.toFixed(1)}★` : ""}`;
  if (on("director") && heads.has("director")) tile("director", who(s.directors[0]));
  if (on("actor") && heads.has("actor")) tile("actor", who(s.actors[0]));
  if (on("habits")) {
    tile("month");
    tile("streak", "in a row with a movie");
    tile("weekday", "when most movies get logged");
  }
  if (ratings && s.ratings.kindest) tile("kind", `${s.ratings.kindest.avg.toFixed(1)}★ average`);
  return card;
}

// Every word the card will print, in one list. The tests use it to prove a switched-off
// part is nowhere on the card; the page uses it as the picture's description for screen readers.
export function cardWords(card) {
  if (!card?.enough) return [];
  return [
    card.owner, card.title, card.style,
    ...card.numbers.flatMap((n) => [n.value, n.label]),
    ...(card.posters ? [card.posters.label, ...card.posters.items.map((p) => p.title)] : []),
    ...card.genres.flatMap((g) => [g.name, g.percent]),
    ...card.tiles.flatMap((t) => [t.label, t.value, t.note]),
    card.site,
  ].filter(Boolean);
}

// "moviemarkey-2026-story.png"
export function cardFileName(card, shape) {
  return `moviemarkey-${card?.year ?? "taste"}-${CARD_SHAPES[shape] ? shape : "story"}.png`;
}
