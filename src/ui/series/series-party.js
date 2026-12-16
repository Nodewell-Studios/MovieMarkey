// The WATCHED SERIES moment (NOD-449): watch the last movie of a series and a big gold
// star pops up with the series' name, your goofy new badge ("Reviewer of Ogre Layers"),
// gold-star confetti and a chime. achievement-sync.js calls it when a series badge is earned.
//
// It's its own small box on top of the page, not part of the page's draw, so the page
// redrawing underneath (which saving the badge does) can't wipe it away.
//
// If you do this: give .sp a z-index of 50 or more
// Then this happens: it covers an open movie, which sits at 50 (theme-picker rule).
import { esc } from "../dom.js";
import { popcorn } from "../confetti.js";
import { play } from "../sound.js";
import { motionOff } from "../settings/prefs.js";
import { franchiseById } from "../../logic/franchises.js";

let box = null;
let before = null; // what had the keyboard focus, to give it back on close

export function closeSeriesParty() {
  if (!box) return;
  box.remove();
  box = null;
  document.removeEventListener("keydown", onKey, true);
  before?.focus?.();
  before = null;
}

function onKey(ev) {
  if (ev.key === "Escape" && box) {
    ev.stopPropagation();
    closeSeriesParty();
  }
}

// badges: the series achievements just earned (usually one; Mark series can finish two).
export function seriesParty(badges) {
  if (!badges?.length) return;
  closeSeriesParty();
  const [a, ...more] = badges;
  const f = franchiseById(a.series);
  const name = f?.name || "the series";
  before = document.activeElement;
  box = document.createElement("div");
  box.className = "sp";
  box.innerHTML = `<div class="sp-bg" data-sp="close"></div>
    <div class="sp-card" role="alertdialog" aria-modal="true" aria-labelledby="sp-t" aria-describedby="sp-d">
      <div class="sp-star" aria-hidden="true">★</div>
      <p class="sp-eye">Watched series</p>
      <h2 id="sp-t" class="sp-t">${esc(name)}</h2>
      <p class="sp-sub">Every single one. ${a.goal} ${a.goal === 1 ? "movie" : "movies"}, all watched.</p>
      <div class="sp-badge" id="sp-d"><span class="sp-badge-l">New badge</span><b>${esc(a.name)}</b></div>
      ${more.length ? `<p class="sp-more">And ${more.map((b) => `<b>${esc(b.name)}</b>`).join(", ")} too.</p>` : ""}
      <div class="sp-btns">
        <button class="btn pri" id="sp-equip" data-action="badge-equip" data-id="${esc(a.id)}" data-sp="close">Equip it</button>
        <button class="btn" id="sp-ok" data-sp="close">Nice!</button>
      </div>
    </div>`;
  box.addEventListener("click", (ev) => {
    // "Equip it" is also handled by ui/events.js (data-action), which saves it; this just closes.
    if (ev.target.closest("[data-sp='close']")) setTimeout(closeSeriesParty, 0);
  });
  document.body.append(box);
  document.addEventListener("keydown", onKey, true);
  box.querySelector("#sp-ok")?.focus();
  play("chime");
  if (!motionOff()) popcorn({ y: window.innerHeight * 0.45, count: 60, stars: true });
}
