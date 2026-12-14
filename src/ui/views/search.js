// Search tab, laid out like Home (the same rows, cards and spotlight, from ui/shelves.js):
//   search bar      the box, then a sideways row of genres to tap, then Filters and Sort
//   recent          your last 5 searches, under the box while it's empty (ui/recent-searches.js)
//   empty box       browse: Newest, then a row per genre (your favourite genres first)
//   typing          the top result in a spotlight (when the title matches; on a phone it's
//                   the first card in the grid instead), then a row per
//                   person the text names ("Movies by Christopher Nolan"), then a grid of
//                   cards, 48 at a time with "Show more"
//   filters panel   genres (any or all), actors and directors, decades, status
//   add a movie     when what you typed isn't listed
//   shortcuts       type a genre or a decade ("horror", "90s") and a one-tap filter is offered;
//                   "Surprise me" opens one of the results at random
//
// If you do this: draw every movie when the box is empty (it used to)
// Then this happens: ~10,000 posters on screen, and the tab takes seconds to open.
import { esc, poster, isPhone, emptyState } from "../dom.js";
import { GENRES, didYouMean, makeMovieId, firstFew } from "../../logic/catalog.js";
import { filterMovies, matches, peopleIndex, decadesIn, activeCount, runtimeText, typedFilter, waysOut, SORTS, EXTRAS, LENGTH_EXTRAS, EMPTY_FILTERS } from "../../logic/filter.js";
import { catalogFame } from "../../data/catalog-index.js";
import { findPeople } from "../../logic/people-search.js";
import { hasPage, personHash } from "../../logic/person.js";
import { findDuplicate } from "../../logic/movie-check.js";
import { hero, shelf, card, fit } from "../shelves.js";
import { recentRow } from "../recent-searches.js";
import { findFeatures } from "../../logic/features.js";
import { featureHits } from "./tiles.js"; // typing "stats" or "diary" offers that feature (NOD-464)

// Each movie's place in the catalog's order (0 = best known): what "Hidden gems" goes by,
// the same map Home's row uses (ui/derive.js).

// 9789 -> "9,789"
const num = (n) => n.toLocaleString("en-US");
const movieCount = (n) => `${num(n)} movie${n === 1 ? "" : "s"}`;

const STATUSES = [["all", "All"], ["unseen", "Not seen"], ["want", "Marked"], ["watched", "Watched"]];
export const PAGE = 48;      // results drawn at once; "Show more" adds this many
const ROW = 20;              // posters in each browse row
const MIN_ROW = 4;           // a genre row with fewer movies than this isn't shown
const FIRST_ROWS = 6;        // genre rows shown before "More genres"

// The search box's results key: when it changes, "Show more" starts over.
export const resultsKey = (ui) => `${ui.q.trim()}|${JSON.stringify(ui.filters)}|${ui.searchSort}`;

export function searchView(ctx) {
  const { ui } = ctx;
  const q = ui.q.trim();
  const n = activeCount(ui.filters);
  const list = q || n ? found(ctx, q, ui.filters) : null;
  return `${bar(ctx, q, n)}
    ${ui.filtersOpen ? panel(ctx, list ? list.length : ctx.movies.length) : ""}
    ${list ? results(ctx, q, n, list) : browse(ctx)}`;
}

// The movies that fit the typed text and the filters, in the picked order.
const found = (ctx, q, filters) => filterMovies(ctx.movies, {
  q, filters, fame: catalogFame(), entries: ctx.state.me.entries, guessFor: ctx.guessFor,
  sort: q && ctx.ui.searchSort === "newest" ? "relevance" : ctx.ui.searchSort,
});

function bar(ctx, q, n) {
  const { ui } = ctx;
  const f = ui.filters;
  return `<section class="sbar">
    <div class="sbar-top">
      <label class="search" for="q">
        <span class="sr">Search movies</span>
        <input id="q" type="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" maxlength="80" enterkeyhint="search" placeholder="${isPhone() ? "Search movies" : "Title, actor, director or genre"}" value="${esc(ui.q)}">
        ${ui.q ? `<button class="qclear" type="button" data-s="q-clear" aria-label="Clear search" title="Clear (Esc)">✕</button>` : ""}
      </label>
      <button class="btn ${ui.filtersOpen ? "see-through" : ""}" data-action="filters-toggle" aria-expanded="${ui.filtersOpen}"${n ? ` aria-label="Filters, ${n} on"` : ""}>
        Filters${n ? ` <b class="fcount" aria-hidden="true">${n}</b>` : ""}</button>
    </div>
    ${q ? "" : recentRow()}
    ${q || n ? `<div class="ftools">
      <label class="sortl" for="search-sort">Sort by</label>
      <select id="search-sort">${sortsShown(ctx).map(([k, v]) => `<option value="${k}" ${k === ui.searchSort ? "selected" : ""}>${q && k === "newest" ? "Best match" : v}</option>`).join("")}</select>
      ${n ? `<button class="link" data-action="filters-clear">Clear filters</button>` : ""}
    </div>` : ""}
    ${ui.filtersOpen ? "" : chips(f)}
  </section>`;
}

// The sorts on offer. "Markey's guess" is left out until Markey has guesses (you've rated
// enough movies), because before that it would sort by nothing and look broken.
const guessCache = new WeakMap();
function hasGuesses(ctx) {
  if (!guessCache.has(ctx)) guessCache.set(ctx, ctx.movies.slice(0, 60).some((m) => ctx.guessFor(m.id) != null));
  return guessCache.get(ctx);
}
const sortsShown = (ctx) => Object.entries(SORTS).filter(([k]) => k !== "guess" || ctx.ui.searchSort === "guess" || hasGuesses(ctx));

// Genres that have movies, your favourites first (from your taste), then the rest.
const genreCache = new WeakMap();
function genresShown(ctx) {
  if (genreCache.has(ctx)) return genreCache.get(ctx);
  const count = new Map();
  for (const m of ctx.movies) for (const g of m.genres) count.set(g, (count.get(g) || 0) + 1);
  const fav = (ctx.taste.genres || []).map((g) => g.name).filter((g) => count.has(g));
  const rest = GENRES.filter((g) => count.has(g) && !fav.includes(g)).sort((a, b) => count.get(b) - count.get(a));
  const list = [...fav, ...rest];
  genreCache.set(ctx, list);
  return list;
}

// Caption under a poster: Markey's guess (when there is one), year and director.
// When you're picking by length (the "Under 2 hours" filter or the "Shortest" sort), the
// runtime takes the director's place, so you can see what you asked about.
function caption(ctx, m) {
  const g = ctx.guessFor(m.id);
  const byLength = ["shortest", "longest"].includes(ctx.ui.searchSort) || ctx.ui.filters.extras?.some((k) => LENGTH_EXTRAS.includes(k));
  const second = byLength && m.runtime ? runtimeText(m.runtime) : m.director && m.director !== "Unknown" ? m.director : "";
  const rest = [m.year, second].filter(Boolean).map(esc).join(" · ");
  return g != null ? `${fit(g)} <span>${rest}</span>` : `<span>${rest}</span>`;
}
const searchCard = (ctx, m) => card(ctx, m, caption(ctx, m), { quick: "mark", badge: ctx.badge(m.id) });

// ---- empty box: browse rows, like Home ----------------------------------------------
// Worked out once per change of saved data (ctx is reused while you only type or tap).
const browseCache = new WeakMap();
// Works out Search's rows ahead of time, while you're on another tab (ui/app.js), so tapping
// Search only has to draw them. They're kept until your saved data changes.
export function warmSearch(ctx) { browseRows(ctx); }
function browseRows(ctx) {
  if (browseCache.has(ctx)) return browseCache.get(ctx);
  // Each movie's guess and year are looked up once and kept beside it ({ m, guess, year }),
  // then the sorting only compares those numbers.
  //
  // If you do this: look the guess up inside the sort (ctx.guessFor(a.id) - ctx.guessFor(b.id))
  // Then this happens: sorting ~10,000 movies asks for a guess ~300,000 times, which froze an
  // old iPhone for a third of a second two seconds after every change (NOD-516).
  const entries = ctx.state.me.entries;
  const unseen = [];
  for (const m of ctx.movies) if (entries[m.id]?.s !== "watched") unseen.push({ m, guess: ctx.guessFor(m.id) ?? -1, year: m.year || 0 });
  const newest = firstFew(unseen, ROW, (a, b) => b.year - a.year || b.guess - a.guess).map((x) => x.m);
  const byGenre = new Map(genresShown(ctx).map((g) => [g, []]));
  for (const x of unseen) for (const g of x.m.genres) byGenre.get(g)?.push(x);
  // Like Home, a movie shows in one row only: each row skips what's already above it.
  const used = new Set(newest.map((m) => m.id));
  const genres = [...byGenre].map(([g, list]) => {
    const items = firstFew(list.filter((x) => !used.has(x.m.id)), ROW, (a, b) => b.guess - a.guess || b.year - a.year).map((x) => x.m);
    // A row needs 4 movies to be shown, and only a shown row uses its movies up.
    //
    // If you do this: mark the movies as used before checking the row has 4
    // Then this happens: a dropped 2-movie Western row still "uses" its movies, later
    // rows skip them too, and those movies show nowhere on the page.
    if (items.length >= MIN_ROW) items.forEach((m) => used.add(m.id));
    return { genre: g, total: list.length, items };
  }).filter((r) => r.items.length >= MIN_ROW);
  const out = { newest, genres };
  browseCache.set(ctx, out);
  return out;
}

function browse(ctx) {
  const { newest, genres } = browseRows(ctx);
  const guessing = ctx.guessFor(newest[0]?.id) != null || genres.some((r) => ctx.guessFor(r.items[0]?.id) != null);
  const shown = ctx.ui.browseAll ? genres : genres.slice(0, FIRST_ROWS);
  const parts = [];
  if (newest.length) parts.push(shelf({
    id: "srow-new", title: "Newest",
    more: `<button class="more link" data-s="see-newest">See all</button>`,
    cards: newest.map((m) => searchCard(ctx, m)),
  }));
  shown.forEach((r, i) => parts.push(shelf({
    id: `srow-g${i}`,
    title: guessing ? `${esc(r.genre)} <em>for you</em>` : esc(r.genre),
    more: `<button class="more link" data-fgenre="${esc(r.genre)}">See all ${num(r.total)}</button>`,
    cards: r.items.map((m) => searchCard(ctx, m)),
  })));
  if (shown.length < genres.length) {
    parts.push(`<div class="btns center"><button class="btn" data-action="browse-all">More genres (${genres.length - shown.length})</button></div>`);
  }
  // Jump straight into a decade: one tap turns that decade's filter on.
  const decades = decadesIn(ctx.movies);
  if (decades.length > 1) {
    parts.push(`<section class="sec bydecade" aria-labelledby="bydecade-h">
      <div class="sec-h"><h2 id="bydecade-h">Browse by decade</h2></div>
      <div class="fchips">${decades.map((d) => `<button class="chip" data-s="decade" data-v="${esc(d)}">${esc(d)}</button>`).join("")}</div>
    </section>`);
  }
  return parts.join("");
}

// ---- typing or filtering: spotlight + grid ------------------------------------------
const norm = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

// A row for each person the typed text names: "Movies by Christopher Nolan" for a
// director, "Movies with Keanu Reeves" for an actor. Your filters apply to the row too,
// and someone already picked in Filters gets no row (the results are theirs already).
const PEOPLE_ROW = 20;       // posters in a person's row; "See all" shows the rest
function peopleRows(ctx, q) {
  const f = ctx.ui.filters;
  const picked = f.people.map((p) => p.toLowerCase());
  return findPeople(ctx.movies, q).filter((p) => !picked.includes(p.name.toLowerCase())).map((p, i) => {
    const mine = p.movies.filter((m) => matches(m, f, ctx.state.me.entries, catalogFame()));
    if (!mine.length) return "";
    return shelf({
      id: `srow-p${i}`,
      title: `Movies ${p.role === "director" ? "by" : "with"} ${hasPage(ctx.movies, p.name) ? `<a class="seed" href="${personHash(p.name)}" title="See ${esc(p.name)}'s page"><em>${esc(p.name)}</em></a>` : `<em>${esc(p.name)}</em>`}`,
      more: mine.length > PEOPLE_ROW ? `<button class="more link" data-fperson="${esc(p.name)}">See all ${num(mine.length)}</button>`
        : hasPage(ctx.movies, p.name) ? `<a class="more link" href="${personHash(p.name)}">Their page</a>` : "",
      cards: mine.slice(0, PEOPLE_ROW).map((m) => searchCard(ctx, m)),
    });
  }).join("");
}

// Nothing fits: say why, and offer the nearest way out.
//   filters in the way   how many movies the same words find without them, one tap away
//   a typo               "Did you mean": the titles one slip from what was typed
function nothing(ctx, q, n) {
  const open = n && q ? found(ctx, q, EMPTY_FILTERS).length : 0;
  const close = q && !open ? didYouMean(ctx.movies, q) : [];
  const title = q ? `Nothing matches <em>“${esc(q)}”</em>` : "No movie fits all of these filters at once";
  const why = !n ? "Check the spelling, or try the director or an actor."
    : !q ? "Try removing one."
    : open ? `That's with your filters, but ${movieCount(open)} ${open === 1 ? "does" : "do"} without them.`
    : "That's with or without your filters.";
  // Several filters on and nothing fits: name the ones in the way, each one tap to take off.
  const out = n > 1 && !open ? waysOut(ctx.movies, { q, filters: ctx.ui.filters, entries: ctx.state.me.entries, fame: catalogFame() }) : [];
  return `${emptyState({ cls: "empty", title, text: why, actions: `${open ? `<button class="btn sm pri" data-action="filters-clear">Search without filters</button>` : ""}${q && !n ? `<button class="btn sm pri" data-s="q-clear">Clear search</button>` : ""}` })}
    ${out.length ? `<div class="wayout" role="group" aria-label="Filters you could take off"><span class="meta">Take one off:</span>
      ${out.map((w) => `<button class="btn sm" ${w.kind === "extra" ? `data-s="extra"` : `data-fremove="${w.kind}"`} data-v="${esc(w.value)}">Without ${esc(w.label)}: ${movieCount(w.n)}</button>`).join("")}</div>` : ""}
    ${close.length ? `<div class="sec-h"><h2>Did you mean</h2></div>
    <div class="grid cards" id="did-you-mean">${close.map((m) => searchCard(ctx, m)).join("")}</div>` : ""}`;
}

function results(ctx, q, n, list) {
  const { ui } = ctx;
  // A title match gets the spotlight, like Home's big pick. Not on a phone: there the best
  // match is simply the first poster in the grid.
  //
  // If you do this: show the spotlight on phones too (it used to)
  // Then this happens: one movie fills the whole screen while you type, and every other
  // result is a scroll away.
  const top = !isPhone() && q.length >= 2 && list[0] && norm(list[0].title).includes(norm(q)) ? list[0] : null;
  const rest = top ? list.slice(1) : list;
  const shownCount = ui.searchMore?.key === resultsKey(ui) ? ui.searchMore.shown : PAGE;
  const page = rest.slice(0, shownCount);
  // Typed a genre or a decade? Offer it as a filter, one tap (never forced: see typedFilter).
  const tf = q ? typedFilter(q, genresShown(ctx), decadesIn(ctx.movies)) : null;
  const offer = tf && !(tf.kind === "genre" ? ui.filters.genres : ui.filters.decades).includes(tf.value)
    ? `<p class="shint">Looking for ${tf.kind === "genre" ? "the genre" : "the decade"}? <button class="btn sm" data-s="typed-${tf.kind}" data-v="${esc(tf.value)}">${tf.kind === "genre" ? `Show all ${esc(tf.value)} movies` : `Show movies from the ${esc(tf.value)}`}</button></p>` : "";
  const entries = ctx.state.me.entries;
  const seen = ui.filters.status === "all" ? list.reduce((k, m) => k + (entries[m.id]?.s === "watched" ? 1 : 0), 0) : 0;
  // "Surprise me": one of these results, picked fresh each time the page is drawn.
  const lucky = list.length >= 5 ? list[Math.floor(Math.random() * list.length)] : null;
  const feats = q ? featureHits(findFeatures(q), { watched: ctx.taste.watchedCount, shared: ctx.state.mode === "shared", off: [ctx.state.listsOn ? "" : "lists"] }) : "";
  return `${offer}${feats}${top ? hero(ctx, { movie: top, score: ctx.guessFor(top.id), eyebrow: "Top result", id: "search-top", compact: true }) : ""}
  ${q ? peopleRows(ctx, q) : ""}
  <section class="sec results">
    ${top && !rest.length ? "" : `<div class="sec-h"><h2>${q ? `${top ? "More results" : "Results"} for <em>“${esc(q)}”</em>` : "Results"}</h2>
      <span class="count" role="status">${movieCount(list.length)}</span>
      ${seen ? `<span class="meta seen-n">${seen === list.length ? "you've watched them all" : `you've watched ${num(seen)}`}</span>` : ""}
      ${lucky ? `<button class="link lucky" data-open="${esc(lucky.id)}" title="Open one of these at random">Surprise me</button>` : ""}</div>`}
    ${list.length
      ? page.length ? `<div class="grid cards">${page.map((m) => searchCard(ctx, m)).join("")}</div>` : ""
      : nothing(ctx, q, n)}
    ${rest.length > page.length ? `<p class="meta showing">Showing ${num(page.length)} of ${num(rest.length)}</p><div class="btns center"><button class="btn" data-action="search-more">Show more (${num(rest.length - page.length)} left)</button></div>` : ""}
    ${q ? addBlock(ctx, q, list.length) : ""}
  </section>`;
}

// Every actor and director as suggestions: thousands of names, so built once per movie list.
const optionsCache = new WeakMap();
function peopleOptions(movies) {
  if (!optionsCache.has(movies)) {
    optionsCache.set(movies, peopleIndex(movies).map((p) => `<option value="${esc(p.name)}">${movieCount(p.n)}</option>`).join(""));
  }
  return optionsCache.get(movies);
}

// How many are picked in a part of the Filters panel, beside its heading: "Genres 2".
const hn = (k) => (k ? ` <b class="fcount" aria-label="${k} picked">${k}</b>` : "");

// `total`: how many movies fit right now, shown on the button that closes the panel.
function panel(ctx, total) {
  const f = ctx.ui.filters;
  const on = (cond) => (cond ? "on" : "");
  const extras = f.extras || [];
  // "Any of these / All of these" only means something once 2 genres are picked.
  // Genres sit in the panel (one scrolling row), not in a permanent row under the search bar.
  return `<div class="fpanel">
    <div class="fhead2"><h3>Genres${hn(f.genres.length)}</h3>
      ${f.genres.length > 1 ? `<div class="seg small" role="group" aria-label="Genre match">
        <button data-gmode="any" aria-pressed="${f.genreMode === "any"}">Any of these</button>
        <button data-gmode="all" aria-pressed="${f.genreMode === "all"}">All of these</button>
      </div>` : ""}</div>
    <div class="fchips frow" role="group" aria-label="Genres">${genresShown(ctx)
      .map((g) => `<button class="chip ${on(f.genres.includes(g))}" data-fgenre="${g}" aria-pressed="${f.genres.includes(g)}">${g}</button>`).join("")}</div>

    <h3>Actor or director${hn(f.people.length)}</h3>
    <div class="padd">
      <input id="person-input" list="people-list" autocomplete="off" enterkeyhint="done" placeholder="Start typing a name, like Brad Pitt">
      <datalist id="people-list">${peopleOptions(ctx.movies)}</datalist>
    </div>
    ${f.people.length ? `<div class="fchips">${f.people.map((p) => `<button class="chip on" data-fremove="person" data-v="${esc(p)}">${esc(p)} ✕</button>`).join("")}</div>` : ""}

    <h3>Decade${hn(f.decades.length)}</h3>
    <div class="fchips frow">${decadesIn(ctx.movies).map((d) => `<button class="chip ${on(f.decades.includes(d))}" data-fdecade="${d}" aria-pressed="${f.decades.includes(d)}">${d}</button>`).join("")}</div>

    <h3>Quick picks${hn(extras.length)}</h3>
    <div class="fchips frow">${Object.entries(EXTRAS).map(([k, v]) => `<button class="chip ${on(extras.includes(k))}" data-s="extra" data-v="${k}" aria-pressed="${extras.includes(k)}">${v}</button>`).join("")}</div>
    ${extras.includes("gems") ? `<p class="meta fnote">Hidden gems are the less famous movies: not the ones everybody knows, not the ones nobody rated. Sort by Markey's guess to see yours first.</p>` : ""}

    <div class="ffoot">
      <div class="seg small" role="group" aria-label="Status">${STATUSES.map(([k, v]) => `<button data-fstatus="${k}" aria-pressed="${f.status === k}">${v}</button>`).join("")}</div>
      <div class="btns"><button class="btn sm pri" data-action="filters-toggle">${total ? `Show ${movieCount(total)}` : "Done (no movies fit)"}</button>
        ${activeCount(f) ? `<button class="btn sm" data-action="filters-clear">Clear all</button>` : ""}</div>
    </div>
  </div>`;
}

// Active filters as removable chips, shown when the panel is closed.
function chips(f) {
  const items = [
    ...f.genres.map((g) => ["genre", g, f.genres.length > 1 && f.genreMode === "all" ? `${g} (all)` : g]),
    ...f.people.map((p) => ["person", p, p]),
    ...f.decades.map((d) => ["decade", d, d]),
    ...(f.extras || []).map((k) => ["extra", k, EXTRAS[k] || k]),
    ...(f.status !== "all" ? [["status", f.status, STATUSES.find(([k]) => k === f.status)[1]]] : []),
  ];
  if (!items.length) return "";
  return `<div class="fchips active">${items.map(([kind, v, label]) =>
    `<button class="chip on" ${kind === "extra" ? `data-s="extra"` : `data-fremove="${kind}"`} data-v="${esc(v)}" aria-label="Remove ${esc(label)}">${esc(label)} ✕</button>`).join("")}</div>`;
}

function addBlock(ctx, q, foundCount) {
  const a = ctx.ui.add;
  const tmdb = ctx.state.mode === "shared"; // v2: the shared movie list only takes movies from TMDB (0035)
  if (a.loading) return `<div class="addbox"><p class="pulse">${tmdb ? "Looking on TMDB for" : "Markey is looking up"} “${esc(q)}”…</p></div>`;
  if (tmdb && a.found?.length) return foundBlock(ctx, a.found);
  if (tmdb) {
    return `<div class="addbox"><p class="sub">${foundCount ? "Not the one you meant?" : "Not in the list yet?"} Add “${esc(q)}”:</p>
    <div class="btns"><button class="btn" data-action="add-find">Find it on TMDB</button></div>
    ${a.error ? `<p class="sub err">${esc(a.error)}</p>` : ""}</div>`;
  }
  if (a.preview) {
    const m = a.preview;
    const dupe = ctx.byId.has(m.id) || findDuplicate(m, ctx.allMovies);
    return `<div class="addbox">
      <p class="sub">${dupe ? "That movie is already here:" : "Found it. Add this movie?"}</p>
      <div class="pick">${poster(m, { size: "sm" })}<div class="rec-b">
        <h3>${esc(m.title)} <span class="yr">${esc(m.year || "")}</span></h3>
        <p class="meta">${esc(m.director)}${m.runtime ? ` · ${m.runtime} min` : ""}</p>
        <p class="meta">${esc(m.genres.join(", "))}</p>
        <div class="btns">${dupe
          ? `<button class="btn sm pri" data-open="${esc(m.id)}">Open it</button>`
          : `<button class="btn sm pri" data-action="add-save">Add movie</button>`}
          <button class="btn sm" data-action="add-cancel">Cancel</button></div>
      </div></div>
    </div>`;
  }
  if (a.manual) {
    const dupe = a.dupe && ctx.byId.get(a.dupe);
    const v = a.draft || {};
    return `<form class="addbox form" data-form="add-manual">
      <h3>Add a movie</h3>
      <p class="meta">Title and at least 1 genre are needed. The rest helps filters and For You.</p>
      ${dupe ? `<p class="sub err">That looks like ${esc(dupe.title)} (${esc(dupe.year || "")}), which is already here. <button class="link" type="button" data-open="${esc(dupe.id)}">Open it</button></p>` : ""}
      ${a.errors?.length ? `<ul class="errs">${a.errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : a.error ? `<p class="sub err">${esc(a.error)}</p>` : ""}
      <label>Title<input id="add-title" required maxlength="120" value="${esc(v.title ?? q)}"></label>
      <div class="two"><label>Year<input id="add-year" type="number" inputmode="numeric" min="1888" max="2100" value="${esc(v.year ?? "")}"></label>
      <label>Runtime (minutes)<input id="add-runtime" type="number" inputmode="numeric" min="1" max="600" value="${esc(v.runtime ?? "")}"></label></div>
      <p class="flabel">Genres (up to 3)</p>
      <div class="fchips">${GENRES.map((g) => `<button type="button" class="chip ${a.genres.includes(g) ? "on" : ""}" data-addgenre="${g}" aria-pressed="${a.genres.includes(g)}">${g}</button>`).join("")}</div>
      <label>Director<input id="add-director" maxlength="80" value="${esc(v.director ?? "")}"></label>
      <p class="flabel">Main actors (up to 3)</p>
      <div class="three">${[0, 1, 2].map((i) => `<input id="add-cast-${i}" maxlength="60" aria-label="Actor ${i + 1}" placeholder="Actor ${i + 1}" value="${esc(v.cast?.[i] ?? "")}">`).join("")}</div>
      <div class="btns"><button class="btn pri" type="submit">Add movie</button><button class="btn" type="button" data-action="add-cancel">Cancel</button></div>
    </form>`;
  }
  return `<div class="addbox"><p class="sub">${foundCount ? "Not the one you meant?" : "Not in the list yet?"} Add “${esc(q)}”:</p>
    <div class="btns"><button class="btn" data-action="add-manual">Type the details</button>
    ${ctx.ui.aiReady ? `<button class="btn" data-action="add-lookup">Markey looks it up</button>` : ""}</div>
    ${a.error ? `<p class="sub err">${esc(a.error)}</p>` : ""}</div>`;
}

// "Find it on TMDB" results: tap Add and the server adds that movie for everyone.
function foundBlock(ctx, found) {
  const tmdbImg = (p) => (typeof p === "string" && /^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(p) ? `https://image.tmdb.org/t/p/w92${p}` : "");
  return `<div class="addbox"><p class="sub">Found on TMDB. Which one?</p>
    <ul class="tmdb-found">${found.map((r) => {
      const img = tmdbImg(r.posterPath);
      const have = findDuplicate({ id: makeMovieId(r.title, r.year), title: r.title, year: r.year }, ctx.allMovies);
      return `<li>${img ? `<img src="${img}" alt="" loading="lazy" decoding="async" width="46" height="69">` : `<span class="tmdb-found-blank" aria-hidden="true"></span>`}
        <span class="tmdb-found-t">${esc(r.title)} <span class="yr">${esc(r.year || "")}</span></span>
        ${have ? `<button class="btn sm" data-open="${esc(have.id)}">Open it</button>`
          : `<button class="btn sm" data-action="add-tmdb" data-tmdb="${r.tmdbId}" aria-label="Add ${esc(r.title)}${r.year ? ` (${r.year})` : ""}">Add</button>`}</li>`;
    }).join("")}</ul>
    <div class="btns"><button class="btn sm" data-action="add-cancel">Cancel</button></div></div>`;
}
