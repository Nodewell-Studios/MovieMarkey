// The "Pick for tonight" panel at the top of the Library tab. Closed until you tap the
// button. The picking itself is logic/tonight.js (math only, no AI); this only draws it.
//   ui.tonight   null (closed) or { time: "short" | "two" | "any", skip: how many "Not this one" taps }
import { esc, poster, markey, markeySays, emptyState } from "./dom.js";
import { fit } from "./shelves.js";
import { TIMES, pickTonight } from "../logic/tonight.js";
import { lengthText } from "../logic/library.js";
import { bracketButton } from "./views/bracket.js"; // "Bracket": the Marked list fights it out (ui/bracket-events.js)

export const tonightButton = (ui) =>
  `<span class="bk-pair"><button class="btn pri tn-open" id="tn-open" data-action="tonight" aria-expanded="${Boolean(ui.tonight)}">Pick for tonight</button>${bracketButton()}</span>`;

export function tonightView(ctx) {
  const t = ctx.ui.tonight;
  if (!t) return "";
  const pick = pickTonight({ ...ctx.tonight, time: t.time, skip: t.skip, entries: ctx.state.me.entries, hidden: ctx.state.me.hidden });
  const chips = Object.entries(TIMES).map(([k, v]) =>
    `<button class="chip${k === t.time ? " on" : ""}" data-action="tonight-time" data-time="${k}" aria-pressed="${k === t.time}">${esc(v.label)}</button>`).join("");
  let body;
  if (!pick) {
    body = emptyState({ cls: "tn-none", small: true, title: "Nothing fits that time", text: "Try a longer one." });
  } else {
    const m = pick.movie;
    const g = ctx.guessFor(m.id);
    const where = pick.from === "marked" ? "From your Marked list"
      : ctx.taste.wantCount ? "Nothing you Marked fits that time, so this is one of your top picks"
      : "Your Marked list is empty, so this is one of your top picks";
    body = `<div class="tn-pick" data-tonight="${esc(m.id)}">
      ${poster(m)}
      <div class="tn-txt">
        <p class="eyebrow">${markey("happy", 22)}<span>${esc(where)}</span></p>
        <h2 class="tn-t">${esc(m.title)}</h2>
        <p class="tn-meta">${g != null ? fit(g) : ""}<span>${[m.year, lengthText(m.runtime), m.genres.join(", ")].filter(Boolean).map(esc).join(" · ")}</span></p>
        <div class="btns">
          <button class="btn pri" data-open="${esc(m.id)}">Let's watch this</button>
          ${pick.total > 1 ? `<button class="btn" data-action="tonight-next">Not this one</button>` : ""}
        </div>
        ${pick.total > 1 ? `<p class="meta">Pick ${pick.at + 1} of ${pick.total}${pick.at === 0 && t.skip > 0 ? ". That was all of them, so this is your best pick again." : ""}</p>` : ""}
      </div>
    </div>`;
  }
  return `<section class="tn" aria-label="Pick for tonight" aria-live="polite">
    <div class="tn-h">
      <b>How much time do you have?</b>
      <button class="btn ghost" data-action="tonight-close" aria-label="Close Pick for tonight">Close</button>
    </div>
    <div class="chips tn-chips">${chips}</div>
    ${body}
  </section>`;
}
