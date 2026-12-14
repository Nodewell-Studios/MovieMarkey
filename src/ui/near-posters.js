// Posters near the screen (the website only: it has real poster pictures).
//
// After each draw, every poster still waiting for its picture is watched. Once one comes
// near the screen (on it, or about to scroll on, sideways too):
//   - a movie with no poster yet is looked up, a screenful at a time. Once looked up it's
//     saved for everyone.
//   - it's marked data-near, which lets its grey stand-in shimmer (styles/components.css).
//
// If you do this: ask for every poster drawn, instead of the ones near the screen
// Then this happens: Search and Library draw hundreds of cards, and the first visit asks
// TMDB for all of them at once, which is slow for that person.
//
// If you do this: let every waiting poster shimmer, near the screen or not
// Then this happens: the phone re-styles and repaints each one 60 times a second, for ever,
// because pictures you can't see are never fetched. That took over half of an old iPhone's
// power on Search while nothing on screen moved (NOD-517).
//
// data-near is written on the page after the draw, so the part-at-a-time drawing is told it
// isn't a change (ROW_MARKS in ui/tab-parts.js).
import { posterAsk } from "./dom.js";

//   ask  (batch) => look these movies' posters up: [{ id, title, year }]
export function createPosterWatcher({ ask }) {
  let seen = null;
  let batch = [];
  let timer = null;
  const watch = () => {
    if (!("IntersectionObserver" in window)) return;
    seen?.disconnect();
    seen = new IntersectionObserver((hits) => {
      for (const h of hits) {
        if (!h.isIntersecting) continue;
        seen.unobserve(h.target);
        h.target.setAttribute("data-near", "");
        const one = posterAsk(h.target.dataset.open);
        if (one) batch.push(one);
      }
      clearTimeout(timer);
      timer = setTimeout(() => { const b = batch; batch = []; if (b.length) ask(b); }, 150);
    }, { rootMargin: "200px" }); // horizontal rows scroll too, and margin covers both ways
    watch.more(document);
  };
  // Posters that went on the page after the draw (a row filled in as you scroll near it,
  // ui/later-rows.js) join the ones already watched.
  watch.more = (root) => {
    if (!seen) return;
    for (const el of root.querySelectorAll(".poster[data-open]:not(.ploaded):not([data-near])")) {
      if (el.classList.contains("img") || posterAsk(el.dataset.open)) seen.observe(el);
    }
  };
  return watch;
}
