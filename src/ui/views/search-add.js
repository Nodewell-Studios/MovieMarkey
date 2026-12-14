// Search's "Not in the list yet?" box, under the results (views/search.js): add a movie
// that isn't in MovieMarkey.
//   website   "Find it on TMDB": pick the right one and the server adds it for everyone
//   v1        type the details yourself, or let Markey look it up (where AI is on)
//
// If you do this: let the website add a movie from typed details
// Then this happens: the shared movie list fills with typos and doubles. It only takes
// movies from TMDB (migration 0035).
import { esc, poster } from "../dom.js";
import { GENRES, makeMovieId } from "../../logic/catalog.js";
import { findDuplicate } from "../../logic/movie-check.js";

export function addBlock(ctx, q, foundCount) {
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
