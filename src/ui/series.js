// The franchise tracker's small pieces that sit on OTHER screens (NOD-432):
//   finishShelf   Home's "Finish the series" row
//   seriesStrip   the "Part 3 of 8 in Wizarding World" strip on a movie's page
//   seriesButton  the way in from the Library bar
// The Series page itself is ui/views/series.js; the math is logic/franchises.js.
import { esc, ICONS } from "./dom.js";
import { shelf, card } from "./shelves.js";
import { CATALOG } from "../data/movies.js";
import { allSeries, finishRow, seriesOfMovie, franchiseOf } from "../logic/franchises.js";

// A movie's place in the catalog, 0 = best known: unstarted series are listed famous first.
const fame = new Map(CATALOG.map((m, i) => [m.id, i]));

// Every series with your progress. Worked out once per change of saved data (ctx is
// rebuilt only then), not on every draw.
const cache = new WeakMap();
export function seriesData(ctx) {
  let data = cache.get(ctx);
  if (!data) {
    data = allSeries({ entries: ctx.state.me.entries, byId: ctx.byId, fame, skip: ctx.isExcluded });
    cache.set(ctx, data);
  }
  return data;
}

// A thin progress bar. label is read out by screen readers ("3 of 8 watched").
export function bar(seen, total, label = `${seen} of ${total} watched`) {
  const pct = total ? Math.round((seen / total) * 100) : 0;
  return `<span class="sr-bar${seen >= total ? " full" : ""}" role="img" aria-label="${esc(label)}"><i style="width:${pct}%"></i></span>`;
}

export const seriesHref = (id) => `#series/${encodeURIComponent(id)}`;

// Home: the next movie of every series you're partway through, closest to finished first.
//   shown  ids of movies already on Home above this row (the billboard, Up next): left out here
export function finishItems(ctx, shown = new Set()) {
  return finishRow({ going: seriesData(ctx).going.filter((p) => !p.next || !shown.has(p.next.movie.id)), hidden: ctx.state.me.hidden });
}
export function finishShelf(ctx, items) {
  if (!items.length) return "";
  return shelf({
    id: "row-series", title: "Finish the series",
    note: "The next movie in each series you've started. The ones you're closest to finishing come first.",
    more: `<a class="more" href="#series" aria-label="See all series">All series</a>`,
    cards: items.map((x) => card(ctx, x.movie,
      `<a class="sr-cap" href="${seriesHref(x.series.id)}" title="${esc(x.series.name)}: ${x.seen} of ${x.total} watched">${bar(x.seen, x.total)}<span>${esc(x.series.name)} · ${x.seen} of ${x.total}</span></a>`,
      { quick: "mark", badge: ctx.badge(x.movie.id) })),
  });
}

// On a movie's page: which series it's in, where it sits, and the movie before and after.
// Movies outside every series get nothing.
export function seriesStrip(ctx, movieId) {
  if (!franchiseOf(movieId)) return "";
  const at = seriesOfMovie(movieId, { entries: ctx.state.me.entries, byId: ctx.byId, skip: ctx.isExcluded });
  if (!at) return "";
  const { series: p, part, prev, next } = at;
  const step = (x, label) => `<button class="sr-step" data-open="${esc(x.movie.id)}" title="${esc(x.movie.title)}"><span>${label}</span><b>${esc(x.movie.title)}</b>${x.status === "watched" ? `<i aria-label="Watched">✓</i>` : ""}</button>`;
  // First or last in the series: no empty "Before it" / "After it" card. The big series card takes that spot.
  const all = `<a class="sr-all" href="${seriesHref(p.id)}" data-series-go><span class="sr-fan" aria-hidden="true"><s></s><s></s><s></s></span><span class="sr-all-t"><em>The whole series</em><b>${esc(p.name)} · ${p.total} movies</b></span></a>`;
  const cards = prev && next ? [step(prev, "Before it"), step(next, "After it")] : prev ? [step(prev, "Before it"), all] : next ? [all, step(next, "After it")] : [all];
  return `<div class="blk sr-strip" id="series-strip">
    <div class="sr-strip-h">
      <h3>Part ${part} of ${p.total} in <a href="${seriesHref(p.id)}" data-series-go>${esc(p.name)}</a></h3>
      <span class="meta">${p.done ? "You've seen them all" : `${p.seen} of ${p.total} watched`}</span>
    </div>
    ${bar(p.seen, p.total)}
    <div class="sr-steps">${cards.join("")}</div>
    ${prev && next ? `<a class="btn sm" href="${seriesHref(p.id)}" data-series-go>${ICONS.library}<span>See the whole series</span></a>` : ""}
  </div>`;
}

// Library's bar: the way into the Series page, with how many you have on the go.
// The Library's Series button follows the Watched | Marked switch (NOD-452): on Watched it
// opens the series you've watched from, on Marked the series with movies on your Marked list.
// On phones it sits under the chosen tab and slides across when you switch (styles/series.css).
//   tab    "watched" or "want" (the Library's tab)
//   slide  true right after the tab changed, so the button glides over from the other side
//
// If you do this: give it only href="#series" (no data-series filter)
// Then this happens: the Series page opens on whatever filter you used last, not the list
// matching the tab you were on.
export function seriesButton(ctx, tab = "watched", slide = false) {
  const data = seriesData(ctx);
  const marked = tab === "want";
  const n = marked ? data.all.filter(hasMarked).length : data.going.length + data.done.length;
  const what = marked ? "series with movies on your Marked list" : "series you've watched from";
  return `<a class="btn sr-open ${marked ? "sr-on-marked" : "sr-on-watched"}${slide ? " sr-slide" : ""}" id="sr-open" href="#series" data-series="filter" data-v="${marked ? "marked" : "watched"}" title="Your ${what}" aria-label="Series${n ? ` ${n}` : ""}: your ${what}">Series${n ? ` <b>${n}</b>` : ""}</a>`;
}

// A series with at least one movie on your Marked list.
export const hasMarked = (p) => p.items.some((x) => x.status === "want");
