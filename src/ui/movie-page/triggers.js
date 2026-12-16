// The Triggers view: opens inside a movie's sheet. First a spoiler warning you have
// to accept, then DoesTheDogDie.com's community votes, sorted into
// "in the movie", "unclear" and "voters say no".
import { esc, ICONS } from "../dom.js";
import { groupTopics, dtddPage, DTDD_CREDIT, DTDD_HOME } from "../../shared/triggers.js";

export function triggersView(ctx, m) {
  const t = ctx.ui.triggers;
  return `<div class="trig">
    <button class="back" data-action="triggers-close">← Back to ${esc(m.title)}</button>
    <h2 id="sheet-title">Triggers</h2>
    ${t.step === "warn" ? warning()
      : t.step === "loading" ? `<p class="sub pulse">Looking up triggers…</p>`
      : t.step === "error" ? `<p class="sub err">${esc(t.error || "Triggers aren't reachable right now.")}</p>
          <button class="btn sm" data-action="triggers-show" data-id="${esc(m.id)}">Try again</button>`
      : results(t.data)}
    <p class="meta credit"><a href="${DTDD_HOME}" target="_blank" rel="noopener noreferrer">${DTDD_CREDIT}</a></p>
  </div>`;

  function warning() {
    return `<div class="trig-warn" role="alert">
      <h3>${ICONS.alert}<span>This can spoil the movie</span></h3>
      <p>Triggers say what happens in it, like whether a pet or a character dies. Some of them give away big plot points.</p>
      <div class="btns">
        <button class="btn sm pri" data-action="triggers-show" data-id="${esc(m.id)}">I understand, show triggers</button>
        <button class="btn sm" data-action="triggers-close">Not now</button>
      </div>
    </div>`;
  }
}

function results(d) {
  if (!d?.found) {
    return `<p class="sub">DoesTheDogDie.com doesn't have votes for this movie yet, so there's nothing to show.</p>
      <p class="meta">That doesn't mean it's free of anything. It just hasn't been checked.</p>`;
  }
  const g = groupTopics(d.topics);
  const page = dtddPage(d.dtddId);
  const row = (x) => `<li><span>${esc(x.name)}</span><span class="meta">${x.yes} yes · ${x.no} no</span></li>`;
  return `
    <h3>In the movie</h3>
    ${g.yes.length ? `<ul class="trig-list yes">${g.yes.map(row).join("")}</ul>` : `<p class="sub">Voters haven't confirmed any of the listed topics.</p>`}
    ${g.unclear.length ? `<details class="trig-more"><summary>Unclear (${g.unclear.length}): split or too few votes</summary>
      <ul class="trig-list">${g.unclear.map(row).join("")}</ul></details>` : ""}
    ${g.no.length ? `<details class="trig-more"><summary>Voters say it's not in the movie (${g.no.length})</summary>
      <ul class="trig-list">${g.no.map(row).join("")}</ul></details>` : ""}
    <p class="meta">Community votes, so they can be wrong. A topic that isn't listed hasn't been voted on, which isn't the same as safe.</p>
    ${page ? `<p class="meta"><a href="${esc(page)}" target="_blank" rel="noopener noreferrer">See comments and timestamps on DoesTheDogDie</a></p>` : ""}`;
}
