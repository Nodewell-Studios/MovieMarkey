// Tile shelves (NOD-464): a tidy row of big, tappable tiles that say what a feature is.
// Used on Home ("Play and plan"), Taste ("Your stuff") and in Search (feature tiles).
// If you do this: put a feature in FEATURES (logic/features.js) and list its id on a shelf.
// Then this happens: it shows up there, with its lock text when it is not unlocked yet.
// If you do this: draw a tile for a feature that is "off" (friends-only for a signed-out person).
// Then this happens: a dead tile; so shelf() drops "off" ones.
import { esc } from "../dom.js";
import { featureById, featureState, lockText } from "../../logic/features.js";

// Plain drawn icons, one per feature (24x24, stroke).
const P = (d) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  swipe: P('<rect x="6" y="3.5" width="12" height="17" rx="2.2"/><path d="M9 12h6M13 9l3 3-3 3"/>'),
  game: P('<rect x="3" y="7" width="18" height="11" rx="3"/><path d="M8 10v5M5.5 12.5h5M15.5 11h.01M18 14h.01"/>'),
  tonight: P('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  bracket: P('<path d="M4 5h5v5H4zM4 14h5v5H4zM15 9.5h5v5h-5zM9 7.5h3v9H9M12 12h3"/>'),
  marathon: P('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  series: P('<rect x="3" y="6" width="13" height="14" rx="1.5"/><path d="M8 3h13v14"/>'),
  tiers: P('<path d="M4 6h16M4 12h11M4 18h6"/>'),
  stats: P('<path d="M5 20V10M12 20V4M19 20v-7"/>'),
  share: P('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 15l3-3 2 2 3-4"/>'),
  diary: P('<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
  lists: P('<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
  badges: P('<circle cx="12" cy="9" r="5.5"/><path d="M8.5 14l-1.5 6.5 5-3 5 3-1.5-6.5"/>'),
  challenges: P('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.5a3 3 0 0 0 3 4M16 6h3.5a3 3 0 0 1-3 4M12 13v4M8.5 20h7"/>'),
};

// What a tap does. Addresses are plain links. The rest are buttons the page already listens to,
// or ones ui/home-events.js handles (data-home="...").
function attrs(f, me) {
  if (f.to.startsWith("#")) return { tag: "a", at: `href="${f.to}"` };
  if (f.to === "bracket") return { tag: "button", at: `type="button" data-bk="open"` };
  if (f.to === "tonight") return { tag: "button", at: `type="button" data-home="tonight"` };
  if (f.to === "badges") return { tag: "button", at: `type="button" data-action="badge-case" data-id=""` };
  if (f.to.startsWith("scroll:")) return { tag: "button", at: `type="button" data-home="scroll" data-to="${esc(f.to.slice(7))}"` };
  return { tag: "a", at: `href="#home"` };
}

export function tile(f, state, me) {
  const { tag, at } = attrs(f, me);
  const locked = featureState(f, state) === "locked";
  if (locked) {
    return `<span class="ft ft-lock" role="group" aria-label="${esc(f.name)}, locked. ${esc(lockText(f))}"><span class="ft-ic">${ICON[f.id] || ""}</span>
      <span class="ft-tx"><b>${esc(f.name)}</b><span>${esc(lockText(f))}</span></span></span>`;
  }
  return `<${tag} class="ft" ${at} data-ft="${esc(f.id)}"><span class="ft-ic">${ICON[f.id] || ""}</span>
    <span class="ft-tx"><b>${esc(f.name)}</b><span>${esc(f.sub)}</span></span></${tag}>`;
}

// A titled shelf. ids: feature ids in order. state: { watched, shared }.
export function tileShelf({ title, ids, state, id = "", me = "" }) {
  const tiles = ids.map(featureById).filter((f) => f && featureState(f, state) !== "off").map((f) => tile(f, state, me));
  if (!tiles.length) return "";
  return `<section class="sec ft-shelf"${id ? ` id="${esc(id)}"` : ""} aria-label="${esc(title)}">
    <div class="sec-h"><h3 class="h3">${esc(title)}</h3></div>
    <div class="ft-grid">${tiles.join("")}</div></section>`;
}

// Search: the tiles for features that match what was typed.
export function featureHits(list, state) {
  if (!list.length) return "";
  return `<section class="sec ft-shelf ft-hits" aria-label="Features">
    <div class="ft-grid">${list.filter((f) => featureState(f, state) !== "off").map((f) => tile(f, state)).join("")}</div></section>`;
}
