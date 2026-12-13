// Swipe mode's thinking (NOD-429). No page code here: ui/swipe-events.js runs the screen
// and ui/views/swipe.js draws it. Math only, no AI.
//
// Swipe mode shows one poster at a time, and each direction is a decision:
//   right  Mark it                  (goes on your Marked list)
//   left   Not interested           (hidden from picks; counts as a mild dislike)
//   up     Seen it, then the stars  (goes on your Watched list)
//   down   Skip                     (nothing is saved; it just moves on)
//
// A deck is one round of cards, built from the For You ranking (logic/recommend.js).
import { diversify } from "./recommend.js";
import { isGem } from "./rows.js";

export const ROUND = 20;        // cards in one round, then the round-up screen
export const KNOWN_TOP = 700;   // the first 700 places in the catalog count as "well known"
export const KNOWN_EVERY = 3;   // in the For you deck, every 3rd card is a well-known one

// What each direction does. The same names are used by keys, buttons and drags.
export const ACTIONS = { right: "want", left: "hide", up: "watched", down: "skip" };

// The decks you can choose between.
export const DECKS = {
  mix: { label: "For you", about: "Markey's best guesses, with famous ones mixed in to rate." },
  famous: { label: "Well known", about: "The famous ones. Great for telling Markey what you've seen." },
  gems: { label: "Hidden gems", about: "Less famous movies Markey thinks you'd rate high." },
};

// One round of cards.
//   ranked    recommend()'s whole list, best guess first: [{ movie, score, rank, reasons }].
//             It already leaves out what you've watched, Marked, hidden or excluded.
//   place     (movie id) => its place in the catalog, 0 = best known
//   deck      "mix" | "famous" | "gems"
//   genre     "" for every genre, or one genre name
//   skipped   Set of ids you skipped this visit: left out until nothing else is left
//   personal  false while Markey has nothing to go on yet (no ratings, no taste starter):
//             every card is then a "well known" one, since there are no real guesses
// Returns [{ movie, score, rank, reasons, kind }], kind = "pick" | "known" | "gem".
//
// If you do this: fill the For you deck with top picks only
// Then this happens: you'd almost never see a movie you've already watched, so swiping up
// (the thing that teaches Markey the most) would hardly ever happen.
export function buildDeck({ ranked = [], place = () => 0, deck = "mix", genre = "", skipped = new Set(), personal = true, size = ROUND, hidden = {} } = {}) {
  // A Not interested movie still ranks (far down) for Home, but a card you swiped away never comes back.
  const open = ranked.filter((r) => !hidden?.[r.movie.id]);
  let pool = genre ? open.filter((r) => r.movie.genres.includes(genre)) : open;
  const fresh = pool.filter((r) => !skipped.has(r.movie.id));
  if (fresh.length) pool = fresh; // everything left was skipped: they come back round
  if (!pool.length) return [];

  // Best known first. diversify() reads `rank`, so each place down costs a little and a
  // repeat director or lead actor costs about seven places.
  const byFame = (list) => [...list]
    .sort((a, b) => place(a.movie.id) - place(b.movie.id))
    .map((r, i) => ({ ...r, fameRank: -i * 0.05 }));
  const spread = (list, n) => diversify(list.map((r) => ({ ...r, real: r.rank, rank: r.fameRank })), n)
    .map(({ real, fameRank, ...r }) => ({ ...r, rank: real }));
  const tag = (list, kind) => list.map((r) => ({ movie: r.movie, score: r.score, rank: r.rank, reasons: r.reasons || [], kind }));

  if (deck === "famous" || !personal) {
    const known = byFame(pool.filter((r) => place(r.movie.id) < KNOWN_TOP));
    // A narrow genre can have few famous movies: top it up with the next best known.
    const rest = known.length >= size ? [] : byFame(pool.filter((r) => place(r.movie.id) >= KNOWN_TOP));
    return tag(spread([...known, ...rest.map((r) => ({ ...r, fameRank: r.fameRank - known.length * 0.05 }))], size), "known");
  }
  if (deck === "gems") {
    const gems = pool.filter((r) => isGem(r.movie, place));
    return tag(diversify(gems, size), "gem");
  }
  // For you: top picks, with a well-known movie as every third card.
  const knownCount = Math.floor(size / KNOWN_EVERY);
  const picks = diversify(pool, size);
  const taken = new Set(picks.slice(0, size - knownCount).map((r) => r.movie.id));
  const known = spread(byFame(pool.filter((r) => place(r.movie.id) < KNOWN_TOP && !taken.has(r.movie.id))), knownCount);
  const out = [];
  const p = tag(picks, "pick");
  const k = tag(known, "known");
  const used = new Set();
  while (out.length < size && (p.length || k.length)) {
    const wantKnown = (out.length + 1) % KNOWN_EVERY === 0;
    const next = (wantKnown && k.length ? k : p.length ? p : k).shift();
    if (used.has(next.movie.id)) continue;
    used.add(next.movie.id);
    out.push(next);
  }
  return out;
}

// Which way a drag went when the finger lifts, or "" when it wasn't far or fast enough
// (the card then springs back).
//   dx, dy   how far it moved, in px (right and down are positive)
//   vx, vy   how fast it was moving at the end, px per millisecond
//   w, h     the card's size
// A slow drag needs to go about a quarter of the card; a quick flick needs much less.
//
// If you do this: decide from distance alone
// Then this happens: on a phone a quick flick (the natural way to swipe) rarely travels a
// quarter of the screen, so most flicks spring back and it feels broken.
export function swipeDirection({ dx = 0, dy = 0, vx = 0, vy = 0, w = 320, h = 480 } = {}) {
  const sideways = Math.abs(dx) >= Math.abs(dy);
  const far = sideways ? Math.abs(dx) > Math.max(70, w * 0.26) : Math.abs(dy) > Math.max(70, h * 0.18);
  const flick = sideways
    ? Math.abs(vx) > 0.45 && Math.abs(dx) > 24 && Math.sign(vx) === Math.sign(dx)
    : Math.abs(vy) > 0.45 && Math.abs(dy) > 24 && Math.sign(vy) === Math.sign(dy);
  if (!far && !flick) return "";
  if (sideways) return dx > 0 ? "right" : "left";
  return dy < 0 ? "up" : "down";
}

// How strongly each stamp ("MARK IT", "NOPE", "SEEN IT", "SKIP") shows mid-drag, 0 to 1.
// Only the direction you're mostly dragging in shows.
export function stampStrength({ dx = 0, dy = 0, w = 320, h = 480 } = {}) {
  const out = { right: 0, left: 0, up: 0, down: 0 };
  const sideways = Math.abs(dx) >= Math.abs(dy);
  const amount = sideways ? Math.abs(dx) / Math.max(70, w * 0.26) : Math.abs(dy) / Math.max(70, h * 0.18);
  const dir = sideways ? (dx > 0 ? "right" : "left") : dy < 0 ? "up" : "down";
  if (dx || dy) out[dir] = Math.max(0, Math.min(1, amount));
  return out;
}

// The round-up: how many of each decision. history = [{ id, action, rating }].
export function tally(history = []) {
  const t = { want: 0, watched: 0, rated: 0, hide: 0, skip: 0, total: history.length };
  for (const h of history) {
    if (h.action in t) t[h.action] += 1;
    if (h.action === "watched" && h.rating) t.rated += 1;
  }
  return t;
}

// "3 Marked, 2 watched, 5 passed": the short line for a toast. "" when nothing was decided.
export function tallyText(t) {
  const parts = [];
  if (t.want) parts.push(`${t.want} Marked`);
  if (t.watched) parts.push(`${t.watched} watched`);
  if (t.hide) parts.push(`${t.hide} passed`);
  return parts.join(", ");
}

// What a movie's saved state says was decided about it, for a card that got decided on the
// movie's own page while it sat on top of the deck. null = still undecided.
export function decidedElsewhere(id, entries = {}, hidden = {}) {
  const e = entries[id];
  if (e?.s === "watched") return { id, action: "watched", rating: e.r ?? null };
  if (e?.s === "want") return { id, action: "want", rating: null };
  if (hidden[id]) return { id, action: "hide", rating: null };
  return null;
}
