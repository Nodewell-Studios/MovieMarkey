// Rows of posters that scroll sideways, like a streaming site: no scrollbar, an arrow on each
// side (on computers, when you point at the row), and the arrow hides at either end.
// Phones swipe the row instead; the arrows never show there (see .rail-btn in components.css).
//
// If you do this: show the browser's own scrollbar under each row
// Then this happens: a grey bar under every row, which is what made the page look unfinished.
import { motionOff } from "./settings/prefs.js";

// Scroll a row by most of its width, so the next set of posters slides in.
export function scrollRail(rowId, dir) {
  const row = document.getElementById(rowId);
  if (!row) return;
  row.scrollBy({ left: dir * row.clientWidth * 0.85, behavior: motionOff() ? "auto" : "smooth" });
}

// Marks a rail as at its start or end, so that arrow fades out. Also used when a
// waiting Home row gets its posters (ui/later-rows.js).
export function markRow(row) {
  mark(row);
}
function mark(row) {
  const rail = row.closest(".rail");
  if (!rail) return;
  const max = row.scrollWidth - row.clientWidth;
  rail.toggleAttribute("data-start", row.scrollLeft <= 4);
  rail.toggleAttribute("data-end", row.scrollLeft >= max - 4);
  pages(row, rail, max);
}

// The little dashes beside a row's title: one for each screenful of posters, the one
// you're on lit. They only show on computers, while you point at the row (.pages in
// components.css). A row that fits on one screen, or a very long one, gets none.
function pages(row, rail, max) {
  const holder = rail.parentElement?.querySelector(".pages");
  if (!holder) return;
  const n = row.clientWidth > 0 ? Math.ceil(row.scrollWidth / row.clientWidth - 0.05) : 0;
  const count = n >= 2 && n <= 8 ? n : 0;
  const at = count && max > 0 ? Math.round((row.scrollLeft / max) * (count - 1)) : 0;
  const key = `${count}:${at}`;
  if (holder.dataset.at === key) return; // nothing moved: leave the page alone
  holder.dataset.at = key;
  holder.innerHTML = Array.from({ length: count }, (_, i) => `<i${i === at ? ` class="on"` : ""}></i>`).join("");
}

// Keyboard: on a poster in a row or a grid, the left and right arrow keys step to the poster
// beside it (Tab still works too). A row scrolls along by itself to keep the poster in view.
// Home and End jump to the first and last poster of the row or grid.
//
// If you do this: only answer the arrows inside Home's scrolling rows (".rail .row")
// Then this happens: on Taste's Favourite four, a friend's rows and the Library grid the arrows
// do nothing (the Dec 16 audit found that; STANDARDS Accessibility 3).
const STRIP = ".row, .grid";
function stripSpot(el) {
  if (!(el instanceof Element) || !el.matches(".poster")) return null;
  const strip = el.closest(STRIP);
  if (!strip || el.closest(".billboard")) return null;
  let spot = el;
  while (spot.parentElement && spot.parentElement !== strip) spot = spot.parentElement;
  return spot.parentElement === strip ? { strip, spot } : null;
}
function arrowKeys(ev) {
  if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
  const at = stripSpot(ev.target);
  if (!at) return;
  const posterIn = (el) => el?.querySelector(".poster") || (el?.matches?.(".poster") ? el : null);
  let next = null;
  if (ev.key === "Home" || ev.key === "End") {
    const spots = [...at.strip.children].filter((el) => posterIn(el));
    next = posterIn(ev.key === "Home" ? spots[0] : spots[spots.length - 1]);
  }
  else if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
    let spot = at.spot;
    do spot = ev.key === "ArrowRight" ? spot.nextElementSibling : spot.previousElementSibling;
    while (spot && !posterIn(spot));
    next = posterIn(spot);
  }
  else return;
  ev.preventDefault(); // or the row (or the whole page, for Home and End) would scroll instead
  next?.focus();
}

// Each row's arrows are worked out when the row comes near the screen, not all at once.
//
// If you do this: measure every row on the page after each redraw
// Then this happens: the browser has to lay out all ~15 Home rows straight away, even the
// ones far below (snappy.css lets it skip those until you scroll), so Home opens slower.
let near = null;
export function updateRails() {
  const rows = document.querySelectorAll(".rail .row");
  if (!("IntersectionObserver" in window)) {
    rows.forEach(mark);
    return;
  }
  near?.disconnect();
  near = new IntersectionObserver((hits) => {
    for (const h of hits) if (h.isIntersecting) {
      near.unobserve(h.target);
      mark(h.target);
    }
  }, { rootMargin: "300px 0px" });
  rows.forEach((row) => near.observe(row));
}

export function bindRails() {
  // Scroll events don't bubble, so listen in the capture phase to hear every row.
  document.addEventListener("scroll", (ev) => {
    if (ev.target instanceof Element && ev.target.matches(".rail .row")) mark(ev.target);
  }, { capture: true, passive: true });
  window.addEventListener("resize", updateRails, { passive: true });
  document.addEventListener("keydown", arrowKeys);
}
