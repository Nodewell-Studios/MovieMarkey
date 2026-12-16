// The theme picker at the top of Settings: one card per look (logic/themes.js), each a
// tiny drawing of the site in that look. Tap a card and the whole site changes at once.
// The choice is kept on this device only (ui/settings/prefs.js), never in your account.
import { esc, ICONS } from "../dom.js";
import { THEMES, DEFAULT_THEME, cleanTheme, themeById, nextTheme } from "../../logic/themes.js";
import { getPrefs, setTheme } from "./prefs.js";
import { play } from "../sound.js";

// The small preview. Its colours are the card's own (--p...), so it shows ITS look, not
// the one that's on. The first card is wider, so it gets six posters instead of four.
function preview(t) {
  return `<span class="tp${t.id === "noir" ? " grey" : ""}" aria-hidden="true"
    style="--pb:${t.bar};--pb2:${t.bar2};--pg:${t.bg};--pc:${t.card};--pi:${t.ink};--pa:${t.accent};--ps:${t.star};--pn:${t.id === "midnight" ? t.accent : t.ink}">
    <span class="tp-bar"><i></i><i></i><i></i><i></i></span><span class="tp-strip ${t.strip}"></span>
    <span class="tp-body"><span class="tp-t"></span><span class="tp-m"><b></b><u></u><s></s></span>
      <span class="tp-row"><i></i><i></i><i></i><i></i><i></i><i></i></span></span>
  </span>`;
}

// It's a radio group: one look is always on. Tab lands on the chosen card, the arrow keys
// move between cards (and pick as they go, like any radio group).
export function themeBlock(current) {
  const on = cleanTheme(current);
  return `<h3 id="theme-title">Theme <span class="meta">on this device</span></h3>
    <div class="themes" role="radiogroup" aria-labelledby="theme-title">
      ${THEMES.map((t) => `<button type="button" class="theme" role="radio" data-theme-pick="${t.id}" aria-checked="${t.id === on}"
        tabindex="${t.id === on ? 0 : -1}" aria-label="${esc(`${t.name}. ${t.blurb}`)}">
        ${preview(t)}
        <span class="theme-name">${esc(t.name)}${t.id === DEFAULT_THEME ? " <small>Classic</small>" : ""}<span class="theme-on">${ICONS.check}</span></span>
      </button>`).join("")}
    </div>
    <p class="meta theme-say" id="theme-say" aria-live="polite">${esc(themeById(on).blurb)}</p>`;
}

// Picks a look and updates the cards in place. (Drawing Settings again would work too,
// but it would drop the keyboard's place on the card you just chose.)
function pick(id, { focus = false } = {}) {
  const theme = themeById(id);
  const changed = getPrefs().theme !== theme.id;
  if (changed) setTheme(theme.id);
  for (const card of document.querySelectorAll("[data-theme-pick]")) {
    const on = card.dataset.themePick === theme.id;
    card.setAttribute("aria-checked", String(on));
    card.tabIndex = on ? 0 : -1;
    if (on && focus) card.focus();
  }
  const say = document.querySelector("#theme-say");
  if (say) say.textContent = theme.blurb;
  return changed;
}

export function bindThemePicker({ toast }) {
  document.addEventListener("click", (ev) => {
    const card = ev.target instanceof Element ? ev.target.closest("[data-theme-pick]") : null;
    if (!card) return;
    if (pick(card.dataset.themePick)) {
      play("click");
      toast(`Theme: ${themeById(card.dataset.themePick).name}`);
    }
  });

  document.addEventListener("keydown", (ev) => {
    const card = ev.target instanceof Element ? ev.target.closest("[data-theme-pick]") : null;
    if (!card || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
    let to = null;
    if (step) to = nextTheme(card.dataset.themePick, step);
    else if (ev.key === "Home") to = THEMES[0].id;
    else if (ev.key === "End") to = THEMES[THEMES.length - 1].id;
    if (!to) return;
    ev.preventDefault();
    if (pick(to, { focus: true })) play("click");
  });
}
