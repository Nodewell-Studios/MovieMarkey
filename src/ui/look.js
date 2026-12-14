// v2: reads a movie's poster colours in the browser (logic/look.js turns them into a palette).
// Uses the tiny w92 poster, shrunk to 24x36, so it's fast. Each movie is read once per visit.
// TMDB's images allow this (they send Access-Control-Allow-Origin: *).
import { paletteFromPixels } from "../logic/look.js";

const looks = new Map();   // movieId -> palette, or null when it couldn't be read
const loading = new Set();

export const lookOf = (id) => looks.get(id) || null;

export function loadLook(id, posterPath, done) {
  if (looks.has(id) || loading.has(id) || typeof posterPath !== "string" || !/^\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(posterPath)) return;
  loading.add(id);
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    try {
      const c = document.createElement("canvas");
      c.width = 24;
      c.height = 36;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, 24, 36);
      looks.set(id, paletteFromPixels(g.getImageData(0, 0, 24, 36).data));
    } catch { looks.set(id, null); } // the card just keeps its normal colours
    loading.delete(id);
    done?.();
  };
  img.onerror = () => {
    looks.set(id, null);
    loading.delete(id);
  };
  img.src = `https://image.tmdb.org/t/p/w92${posterPath}`;
}
