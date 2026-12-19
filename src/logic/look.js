// A movie card that looks like its movie: colours sampled from the poster, and a title
// style picked from the genre. Pure functions, tested in tests/app/look.test.js.
//
// If you do this: use the poster's colours exactly as they come
// Then this happens: a white poster gives a white card with white text on it. So the
// background is always pushed dark and the accent always pushed bright enough to read.

import { LOOK_DARK_INK as DARK_INK, WHITE } from "../data/palette.js";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function toHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
const hsl = ({ h, s, l }) => `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;

// pixels: RGBA bytes (canvas getImageData().data) from a small copy of the poster.
// Returns { bg, glow, accent, onAccent } as CSS colours, or null if there's nothing to go on.
export function paletteFromPixels(pixels) {
  if (!pixels || pixels.length < 4) return null;
  const buckets = new Map(); // colours grouped coarsely, so near-identical shades count together
  let total = 0, sumH = 0, sumS = 0, sumL = 0, weightH = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const c = toHsl(pixels[i], pixels[i + 1], pixels[i + 2]);
    total += 1;
    sumS += c.s;
    sumL += c.l;
    // Average hue weighted by how colourful each pixel is (greys have no real hue).
    sumH += c.h * c.s;
    weightH += c.s;
    const key = `${Math.round(c.h / 20)}:${Math.round(c.s * 4)}:${Math.round(c.l * 4)}`;
    const b = buckets.get(key) || { n: 0, h: 0, s: 0, l: 0 };
    b.n += 1;
    b.h += c.h;
    b.s += c.s;
    b.l += c.l;
    buckets.set(key, b);
  }
  if (!total) return null;
  const avg = { h: weightH ? sumH / weightH : 0, s: sumS / total, l: sumL / total };

  // Accent: the hue family (12 slices of the colour wheel) that covers the most of the
  // poster, counting colourful pixels more. Pure black, white and greys don't count.
  const fams = new Map();
  for (const bk of buckets.values()) {
    const c = { h: bk.h / bk.n, s: bk.s / bk.n, l: bk.l / bk.n };
    if (c.l < 0.12 || c.l > 0.92 || c.s < 0.18) continue;
    const f = Math.round(c.h / 30) % 12;
    const w = bk.n * c.s;
    const fam = fams.get(f) || { w: 0, h: 0, s: 0, l: 0 };
    fam.w += w;
    fam.h += c.h * w;
    fam.s += c.s * w;
    fam.l += c.l * w;
    fams.set(f, fam);
  }
  let best = null;
  for (const fam of fams.values()) if (!best || fam.w > best.w) best = fam;
  if (best) best = { h: best.h / best.w, s: best.s / best.w, l: best.l / best.w, w: best.w };
  const grey = !best || best.w < total * 0.04; // under 4% colourful: treat as black and white
  const accent = grey
    ? { h: 355, s: 0.78, l: 0.56 }                                    // a near-colourless poster: MovieMarkey red
    : { h: best.h, s: clamp(best.s, 0.45, 0.85), l: clamp(best.l, 0.52, 0.66) };
  const bg = { h: grey ? accent.h : avg.h, s: clamp(avg.s * 0.6, 0.12, 0.38), l: 0.11 };
  const glow = { h: accent.h, s: clamp(accent.s * 0.8, 0.3, 0.7), l: 0.28 };
  // The words on the accent button: dark or white, whichever is easier to read on it,
  // measured the way the accessibility rules do (contrast must reach 4.5 to 1).
  // A middling colour suits neither, so it's lightened a step at a time until dark words pass.
  // If you do this: pick dark or white by lightness alone
  // Then this happens: mid blues and reds get white words at about 4.2 to 1, a bit too faint.
  let on = bestOn(accent);
  for (let i = 0; i < 12 && on.ratio < 4.5; i++) {
    accent.l = Math.min(0.8, accent.l + 0.02);
    on = bestOn(accent);
  }
  return { bg: hsl(bg), glow: hsl(glow), accent: hsl(accent), onAccent: on.ink };
}

// How bright DARK_INK is, worked out from the colour itself so the two can't drift apart.
const DARK_LUM = [1, 3, 5].map((i) => parseInt(DARK_INK.slice(i, i + 2),
  16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
// How bright a colour looks to the eye, 0 (black) to 1 (white): WCAG's "relative luminance".
function luminance({ h, s, l }) {
  const a = s * Math.min(l, 1 - l);
  const ch = (n) => {
    const k = (n + h / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(0) + 0.7152 * ch(8) + 0.0722 * ch(4);
}
// hsl() in CSS rounds to whole numbers, so measure the rounded colour: that is what gets drawn.
const rounded = (c) => ({ h: Math.round(c.h), s: Math.round(c.s * 100) / 100, l: Math.round(c.l * 100) / 100 });
export function bestOn(colour) {
  const L = luminance(rounded(colour));
  const white = 1.05 / (L + 0.05);
  const dark = (L + 0.05) / (DARK_LUM + 0.05);
  return dark >= white ? { ink: DARK_INK, ratio: dark } : { ink: WHITE, ratio: white };
}

// The title's style, from the movie's first (main) genre.
const STYLES = {
  tall: ["Horror", "Thriller", "Crime", "Mystery"],
  serif: ["Romance", "Drama", "History", "Biography", "Musical", "War", "Western"],
  wide: ["Sci-Fi", "Action", "Adventure", "Fantasy", "Sport"],
  round: ["Comedy", "Animation", "Family", "Documentary"],
};
export function titleStyle(genres) {
  const first = Array.isArray(genres) ? genres[0] : null;
  for (const [style, list] of Object.entries(STYLES)) if (list.includes(first)) return style;
  return "tall";
}
