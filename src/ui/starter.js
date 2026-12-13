// The optional taste starter: tell Markey which genres you love or skip, and whether
// you lean newer or classic. It gives the For You algorithm a head start before you've
// rated much, and fades out as your real ratings take over (see logic/recommend.js).
import { esc, ICONS, markeySays, genreColour } from "./dom.js";
import { GENRES } from "../logic/catalog.js";

const ERAS = [["any", "Anything"], ["new", "Newer movies"], ["classic", "Classics"]];

export function starterView(draft) {
  const state = (g) => (draft.love.includes(g) ? "love" : draft.skip.includes(g) ? "skip" : "");
  return `<div class="sheet-bg" data-action="close"></div>
  <article class="sheet" role="dialog" aria-modal="true" aria-label="Taste starter">
    <button class="x" data-action="close" aria-label="Close">${ICONS.close}</button>
    ${markeySays("Give me a head start! Tap a genre <b>once</b> if you love it, <b>twice</b> if you'd rather skip it. This part is optional.", "happy", 56)}
    <h3>Genres</h3>
    <div class="gpick">${GENRES.filter((g) => g !== "Documentary").map((g) => {
      const s = state(g);
      return `<button class="gchip ${s}" data-sgenre="${g}" style="--c:${genreColour(g)}" aria-pressed="${s === "love"}">
        ${s === "love" ? "♥ " : s === "skip" ? "✕ " : ""}${esc(g)}</button>`;
    }).join("")}</div>
    <p class="meta">${draft.love.length} loved · ${draft.skip.length} skipped</p>
    <h3>Newer or classic?</h3>
    <div class="seg">${ERAS.map(([k, label]) => `<button data-era="${k}" aria-pressed="${(draft.era || "any") === k}">${label}</button>`).join("")}</div>
    <div class="btns"><button class="btn pri" data-action="starter-save">Save my starter</button>
      <button class="btn" data-action="close">Skip for now</button></div>
    <p class="meta">You can change this any time from the Taste tab.</p>
  </article>`;
}
