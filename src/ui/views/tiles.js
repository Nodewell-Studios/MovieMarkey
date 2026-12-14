// Tile shelves (NOD-464): a tidy row of big, tappable tiles that say what a feature is.
// Used on Home ("Play and plan"), Taste ("Your stuff") and in Search (feature tiles).
// If you do this: put a feature in FEATURES (logic/features.js) and list its id on a shelf.
// Then this happens: it shows up there, with its lock text when it is not unlocked yet.
// If you do this: draw a tile for a feature that is "off" (friends-only for a signed-out person).
// Then this happens: a dead tile; so shelf() drops "off" ones.
import { esc, posterUrl, genreColour } from "../dom.js";
import { featureById, featureState, lockText } from "../../logic/features.js";

// Plain drawn icons, one per feature (24x24, stroke).
const P = (d) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  swipe: P('<rect x="6" y="3.5" width="12" height="17" rx="2.2"/><path d="M9 12h6M13 9l3 3-3 3"/>'),
  game: P('<rect x="3" y="7" width="18" height="11" rx="3"/><path d="M8 10v5M5.5 12.5h5M15.5 11h.01M18 14h.01"/>'),
  tonight: P('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  marathon: P('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  series: P('<rect x="3" y="6" width="13" height="14" rx="1.5"/><path d="M8 3h13v14"/>'),
  stats: P('<path d="M5 20V10M12 20V4M19 20v-7"/>'),
  share: P('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 15l3-3 2 2 3-4"/>'),
  diary: P('<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
  lists: P('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
  badges: P('<circle cx="12" cy="9" r="5.5"/><path d="M8.5 14l-1.5 6.5 5-3 5 3-1.5-6.5"/>'),
};

// What a tap does. Addresses are plain links. The rest are buttons the page already listens to,
// or ones ui/home-events.js handles (data-home="...").
function attrs(f, me) {
  if (f.to.startsWith("#")) return { tag: "a", at: `href="${f.to}"` };
  if (f.to === "tonight") return { tag: "button", at: `type="button" data-home="tonight"` };
  if (f.to === "badges") return { tag: "button", at: `type="button" data-action="badge-case" data-id=""` };
  if (f.to.startsWith("scroll:")) return { tag: "button", at: `type="button" data-home="scroll" data-to="${esc(f.to.slice(7))}"` };
  return { tag: "a", at: `href="#home"` };
}

// rich: the big card (Home's "Play and plan", Taste's "Your stuff"). Search's small tiles stay plain.
// pic: a movie for the card's picture ({ id, genres }); its poster fills the card, under a wine tint.
// The icon sits in a small dark box, like the "?" on the Guess the movie banner (no glow: Titus, Dec 13).
export function tile(f, state, me, rich = false, pic = null) {
  const { tag, at } = attrs(f, me);
  const locked = featureState(f, state) === "locked";
  if (rich) {
    const url = pic ? posterUrl(pic.id, "w500") : "";
    const cols = pic ? ` style="--a:${genreColour(pic.genres?.[0])};--b:${genreColour(pic.genres?.[1] || pic.genres?.[0])}"` : "";
    // A picture that won't load just disappears, leaving the genre colours (ui/dom.js watchPosters;
    // no onerror= here: the site's Content-Security-Policy blocks inline handlers, NOD-487).
    const art = `<span class="ft-pic" aria-hidden="true">${url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async">` : ""}</span><span class="ft-box" aria-hidden="true">${ICON[f.id] || ""}</span>`;
    const words = `<span class="ft-tx"><b>${esc(f.name)}</b><span>${esc(locked ? lockText(f) : f.sub)}</span></span>`;
    return locked
      ? `<span class="ft ft-rich ft-lock ft-${esc(f.id)}"${cols} role="group" aria-label="${esc(f.name)}, locked. ${esc(lockText(f))}">${art}${words}</span>`
      : `<${tag} class="ft ft-rich ft-${esc(f.id)}"${cols} ${at} data-ft="${esc(f.id)}">${art}${words}</${tag}>`;
  }
  if (locked) {
    return `<span class="ft ft-lock" role="group" aria-label="${esc(f.name)}, locked. ${esc(lockText(f))}"><span class="ft-ic">${ICON[f.id] || ""}</span>
      <span class="ft-tx"><b>${esc(f.name)}</b><span>${esc(lockText(f))}</span></span></span>`;
  }
  return `<${tag} class="ft" ${at} data-ft="${esc(f.id)}"><span class="ft-ic">${ICON[f.id] || ""}</span>
    <span class="ft-tx"><b>${esc(f.name)}</b><span>${esc(f.sub)}</span></span></${tag}>`;
}

// Movies for the cards' pictures: yours first (newest marks and watches), then the catalog, so there is always one per card.
export function tilePics(ctx, n = 6) {
  const mine = Object.entries(ctx.state?.me?.entries || {}).sort((x, y) => (y[1].at || 0) - (x[1].at || 0)).map(([id]) => ctx.byId?.get(id)).filter(Boolean);
  const withPic = mine.filter((m) => posterUrl(m.id));
  const pool = [...withPic, ...mine.filter((m) => !withPic.includes(m)), ...(ctx.movies || []).slice(0, n)];
  return [...new Set(pool)].slice(0, n);
}

// A titled shelf. ids: feature ids in order. state: { watched, shared }. pics: movies for the cards' pictures (tilePics).
// level: the title's heading level. Home has no h2 above it, so it asks for 2 (headings must
// not skip a level for screen readers, NOD-496); Taste's sits under "Your taste" (h2), so 3.
export function tileShelf({ title, ids, state, id = "", me = "", pics = [], level = 3 }) {
  const tiles = ids.map(featureById).filter((f) => f && featureState(f, state) !== "off").map((f, i) => tile(f, state, me, true, pics.length ? pics[i % pics.length] : null));
  if (!tiles.length) return "";
  // ft-n6 / ft-n5: the grid is laid out by tile count so no tile ever sits alone on a row (styles/tiles.css)
  return `<section class="sec ft-shelf"${id ? ` id="${esc(id)}"` : ""} aria-label="${esc(title)}">
    <div class="sec-h"><h${level} class="h3">${esc(title)}</h${level}></div>
    <div class="ft-grid ft-n${tiles.length}">${tiles.join("")}</div></section>`;
}

// Search: the tiles for features that match what was typed.
export function featureHits(list, state) {
  if (!list.length) return "";
  return `<section class="sec ft-shelf ft-hits" aria-label="Features">
    <div class="ft-grid">${list.filter((f) => featureState(f, state) !== "off").map((f) => tile(f, state)).join("")}</div></section>`;
}
