// Search's "Not in the list yet?" box, under the results (views/search.js): add a movie
// that isn't in MovieMarkey. "Find it on TMDB": pick the right one and the server adds it
// for everyone.
//
// If you do this: let people add a movie from typed details
// Then this happens: the shared movie list fills with typos and doubles. It only takes
// movies from TMDB (migration 0035).
import { esc } from "../dom.js";
import { makeMovieId } from "../../logic/catalog.js";
import { findDuplicate } from "../../logic/movie-check.js";

export function addBlock(ctx, q, foundCount) {
  const a = ctx.ui.add;
  if (a.loading) return `<div class="addbox"><p class="pulse">Looking on TMDB for “${esc(q)}”…</p></div>`;
  if (a.found?.length) return foundBlock(ctx, a.found);
  return `<div class="addbox"><p class="sub">${foundCount ? "Not the one you meant?" : "Not in the list yet?"} Add “${esc(q)}”:</p>
    <div class="btns"><button class="btn" data-action="add-find">Find it on TMDB</button></div>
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
