// The Share card page (#share, opened from the Taste tab and the Stats page): a picture of
// your taste you can save or send. On the left the picture itself, on the right the
// switches for what goes on it.
//   what the card says   logic/share-card.js  (buildShareCard)
//   painting it          ui/share-card/share-card-draw.js
//   taps and saving      ui/share-card/share-card-events.js
//   the look             styles/share-card.css  (every class starts with .sc-)
//
// Nothing here is saved or sent anywhere. The picture is made in your browser, and it
// only leaves your device when you press Save, Copy or Share yourself. Your choices live
// in ui.shareCard until you close the page.
import { esc, markeySays, ICONS, emptyState } from "../dom.js";
import { ACCENT_COLOURS } from "./profile.js";
import { statsYears } from "../../logic/stats.js";
import { buildShareCard, cardWords, defaultParts, CARD_SHAPES, CARD_PARTS, CARD_MIN, NAME_MAX } from "../../logic/share-card.js";

// Your choices on this page. The switches start from what your Taste page already shows
// friends: a section you hid there starts off here.
export function cardState(ui, profile = {}) {
  ui.shareCard ||= { shape: "story", year: null, name: "", parts: null, accent: null };
  const st = ui.shareCard;
  st.parts ||= defaultParts(profile.hide || []);
  if (!CARD_SHAPES[st.shape]) st.shape = "story";
  if (!ACCENT_COLOURS[st.accent]) st.accent = ACCENT_COLOURS[profile.accent] ? profile.accent : "red";
  return st;
}

// The card for the choices as they stand. Also used by the events file to paint and save.
export function cardFor(ctx, now = Date.now()) {
  const st = cardState(ctx.ui, ctx.state.me.profile);
  const years = statsYears(ctx.state.me.entries);
  const year = years.includes(st.year) ? st.year : null;
  const card = buildShareCard({
    entries: ctx.state.me.entries, byId: ctx.byId, profile: ctx.state.me.profile,
    name: st.name, year, parts: st.parts, styleLabel: ctx.taste?.style?.label || "", now,
  });
  return { st, years, year, card, shape: CARD_SHAPES[st.shape], accent: ACCENT_COLOURS[st.accent] };
}

const canShare = () => typeof navigator !== "undefined" && typeof navigator.share === "function";
const canCopy = () => typeof navigator !== "undefined" && Boolean(navigator.clipboard?.write) && typeof ClipboardItem === "function";
const ICON = {
  save: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>`,
  share: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>`,
};

export function shareCardView(ctx) {
  const all = buildShareCard({ entries: ctx.state.me.entries, byId: ctx.byId, parts: {} });
  const head = `<a class="st-back" href="#taste"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Taste</a>
    <div class="sec-h"><h2>Share card</h2><a class="btn sm" href="#stats">${ICONS.me}<span>Stats</span></a></div>`;
  if (!all.enough) {
    const left = CARD_MIN - all.count;
    return `<section class="sec share-page">${head}
      ${emptyState({ cls: "taste-empty", mood: "think", title: "A card needs something to show off",
        text: `Mark <b>${left} more movie${left === 1 ? "" : "s"}</b> as Watched and I'll make you one.`, actions: `<a class="btn pri" href="#search">Find a movie</a>` })}</section>`;
  }

  const { st, years, year, card, shape } = cardFor(ctx);
  const seg = Object.values(CARD_SHAPES).map((s) => `<button data-sc-shape="${s.key}" aria-pressed="${st.shape === s.key}" title="${esc(s.note)}">${s.label}</button>`).join("");
  const chip = (value, text) => {
    const on = value === "all" ? year == null : year === value;
    return `<button class="chip${on ? " on" : ""}" data-sc-year="${value}" aria-pressed="${on}">${text}</button>`;
  };
  const switches = CARD_PARTS.map((p) => `<label class="sc-part"><input type="checkbox" data-sc-part="${p.key}"${st.parts[p.key] ? " checked" : ""}>
      <span class="sc-box" aria-hidden="true"></span><span class="sc-part-t"><b>${p.label}</b><i>${p.note}</i></span></label>`).join("");
  const swatches = Object.entries(ACCENT_COLOURS).map(([key, colour]) => `<button class="sc-dot${st.accent === key ? " on" : ""}" data-sc-accent="${key}"
    style="--c:${colour}" aria-pressed="${st.accent === key}" aria-label="${key} glow" title="${key}"></button>`).join("");
  const words = cardWords(card);
  const stage = card.enough
    ? `<canvas id="sc-canvas" class="sc-canvas" width="${shape.w}" height="${shape.h}" role="img" aria-label="${esc(`Your share card. It says: ${words.join(", ")}.`)}"></canvas>`
    : `<div class="sc-none">${markeySays(`Only <b>${card.count}</b> movie${card.count === 1 ? "" : "s"} logged in ${esc(card.year)}. A card needs ${CARD_MIN},
      so pick another time.`, "think", 52)}</div>`;

  return `<section class="sec share-page">${head}
    <p class="sub">A picture of your taste, ready for a story, a post or a group chat. It's made right here on your device: nothing is uploaded or saved,
      and it only goes anywhere when you save or send it yourself.</p>
    <div class="sc-wrap">
      <div class="sc-stage sc-${st.shape}" id="sc-stage">${stage}</div>
      <div class="sc-side">
        <div class="sc-group"><h3>Shape</h3>
          <div class="seg small" role="group" aria-label="The picture's shape">${seg}</div>
          <p class="meta">${esc(shape.note)} · ${shape.w} × ${shape.h}</p></div>
        ${years.length ? `<div class="sc-group"><h3>Time</h3>
          <div class="chips sc-years" role="group" aria-label="Which time the card covers">${chip("all", "All time")}${years.map((y) => chip(y, String(y))).join("")}</div></div>` : ""}
        <div class="sc-group"><h3><label for="sc-name">Name on the card</label></h3>
          <input id="sc-name" class="sc-name" type="text" maxlength="${NAME_MAX}" data-cap="shareCardName" autocomplete="off" placeholder="Leave empty for &quot;My&quot;" value="${esc(st.name)}">
          <p class="meta">Only what you type here is printed. Your account name and photo are never on the card.</p></div>
        <div class="sc-group"><h3>What's on it</h3>
          <div class="sc-parts">${switches}</div>
          <p class="meta">Off means it's not in the picture at all. Sections you hid on your Taste page start off.</p></div>
        <div class="sc-group"><h3>Glow</h3><div class="sc-dots" role="group" aria-label="The card's glow colour">${swatches}</div></div>
        <div class="sc-actions">
          ${canShare() ? `<button class="btn pri" data-sc-do="share"${card.enough ? "" : " disabled"}>${ICON.share}<span>Share</span></button>` : ""}
          <button class="btn${canShare() ? "" : " pri"}" data-sc-do="save"${card.enough ? "" : " disabled"}>${ICON.save}<span>Save picture</span></button>
          ${canCopy() ? `<button class="btn" data-sc-do="copy"${card.enough ? "" : " disabled"}>${ICON.copy}<span>Copy</span></button>` : ""}
        </div>
      </div>
    </div>
  </section>`;
}
