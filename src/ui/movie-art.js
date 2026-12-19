// Big movie art (NOD-560): the movie's wide TMDB backdrop picture behind Home's billboard, on
// computers and tablets, the way a streaming site shows it. Until it arrives (or when TMDB has
// none, or on a phone) the billboard looks as it always did: the poster, blurred.
//
// It runs after each draw (ui/app/app.js) and when the billboard moves (ui/billboard.js):
//   1. each billboard pick on screen, and the one after it, gets its movie's backdrop path
//      from one of 64 small files (logic/backdrops.js says which), each loaded once per visit
//   2. the picture goes into the pick's empty .hero-backdrop box and fades in once it has arrived.
//      The box is the page's own (ui/app/tab-parts.js leaves its insides alone), so a redraw
//      keeps the picture instead of blinking it.
//
// If you do this: load the backdrop files before Home is drawn, or for every pick at once
// Then this happens: the first screen waits on pictures nobody is looking at yet.
import { shardOf, backdropUrl } from "../logic/backdrops.js";

// The folder build.mjs published the 64 files in ("" when they weren't there: no art).
const DIR = typeof __ART_DIR__ === "string" ? __ART_DIR__ : "";

// Computers and tablets only. A phone's billboard is tall and narrow: a wide picture would be
// cut down to a sliver, and it saves the phone ~200 KB a pick.
const wideScreen = () => typeof matchMedia === "function" && matchMedia("(min-width:760px)").matches;
const getJson = (url) => Promise.resolve()
  .then(() => fetch(url, { credentials: "same-origin" })) // no fetch (old browser): no art, no crash
  .then((res) => (res.ok ? res.json() : {}))
  .catch(() => ({}));

// The boxes worth filling now: a lone hero, the pick showing and the one coming next.
function boxesNow(root) {
  const out = [...root.querySelectorAll(".hero:not(.bb-slide) .hero-backdrop")];
  const slides = [...root.querySelectorAll(".bb-slide")];
  const at = slides.findIndex((s) => s.classList.contains("on"));
  if (at >= 0) for (const s of [slides[at], slides[(at + 1) % slides.length]]) out.push(s.querySelector(".hero-backdrop"));
  return out.filter((box) => box && !box.firstElementChild);
}

//   dir   where the 64 files are; wide () => true on a computer; load (url) => the file's contents
export function createMovieArt({ dir, wide, load }) {
  const files = new Map(); // file number -> Promise of { id: path or null }, each loaded once per visit
  const arrived = new Set(); // pictures already shown once: a redraw shows them at once, no fade
  const fileFor = (id) => {
    const n = shardOf(id);
    if (!files.has(n)) files.set(n, load(`${dir}${n}.json`));
    return files.get(n);
  };
  const put = (box, url) => {
    if (!url || !box.isConnected || box.firstElementChild) return;
    const img = box.ownerDocument.createElement("img");
    img.alt = "";
    img.decoding = "async";
    if (arrived.has(url)) img.className = "art-in art-now";
    else {
      img.addEventListener("load", () => {
        arrived.add(url);
        img.classList.add("art-in");
      }, { once: true });
      // A picture that won't load is taken away: the blurred poster is still behind it.
      img.addEventListener("error", () => img.remove(), { once: true });
    }
    img.src = url;
    box.append(img);
  };
  // Fills the billboard's empty art boxes. The promise is for tests; the page doesn't wait on it.
  return (root) => {
    if (!dir || !wide()) return Promise.resolve();
    return Promise.all(boxesNow(root).map(async (box) => {
      const id = box.dataset.id;
      const paths = await fileFor(id);
      put(box, backdropUrl(paths && typeof paths === "object" && Object.hasOwn(paths, id) ? paths[id] : null));
    }));
  };
}

const fill = createMovieArt({ dir: DIR, wide: wideScreen, load: getJson });
export const fillMovieArt = (root = document) => fill(root);
