// The share card's paint box: its fonts and colours, small canvas tools, Markey and one poster.
// ui/share-card/share-card-draw.js lays the card out from these. Split out so neither file passes 400 lines.
import { genreColour } from "../dom.js";
import { INK, MUTED, GOLD, RED, RED_D, WHITE, MARKEY, SHARE_CARD } from "../../data/palette.js";
export const DISP = '"Big Shoulders Display", Impact, "Arial Narrow", sans-serif';
export const BODY = '"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
// The card's colours are the classic look's, from data/palette.js (one list for all code).
export { INK, MUTED, GOLD, RED, RED_D };

// ---- small tools -------------------------------------------------------------
export const setFont = (g, weight, size, family) => {
  g.font = `${weight} ${Math.max(1, Math.round(size * 10) / 10)}px ${family}`;
};
export const widthOf = (g, text) => g.measureText(text).width;

function hexToRgb(hex) {
  const h = /^#?([0-9a-f]{6})$/i.exec(hex || "")?.[1] || "e0313f";
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
export const alpha = (hex, a) => {
  const [r, gr, b] = hexToRgb(hex);
  return `rgba(${r},${gr},${b},${a})`;
};
// A colour mixed toward black: darken("#ff0000", 0.5) is a half-dark red.
const darken = (hex, by) => {
  const [r, gr, b] = hexToRgb(hex).map((c) => Math.round(c * (1 - by)));
  return `rgb(${r},${gr},${b})`;
};

export function roundRect(g, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

// The biggest size (between min and max) at which the text fits the width.
export function fitSize(g, text, weight, family, maxW, max, min) {
  setFont(g, weight, max, family);
  const w = widthOf(g, text);
  return w <= maxW ? max : Math.max(min, Math.floor((max * maxW) / w));
}
// Cuts a line that is too long and ends it with "…".
export function clip(g, text, maxW) {
  if (widthOf(g, text) <= maxW) return text;
  let t = text;
  while (t.length > 1 && widthOf(g, `${t}…`) > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}
// Breaks text into lines that fit the width (at most maxLines; the last one is cut with "…").
function wrap(g, text, maxW, maxLines) {
  const lines = [];
  let line = "";
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (!line || widthOf(g, next) <= maxW) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines[maxLines - 1] = `${lines[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`;
    lines.length = maxLines;
  }
  return lines.map((l) => clip(g, l, maxW));
}
// SPACED OUT CAPITALS, drawn letter by letter (not every browser can space letters on a canvas).
export function spacedWidth(g, text, gap) {
  return [...text].reduce((n, ch) => n + widthOf(g, ch) + gap, -gap);
}
export function spaced(g, text, x, y, gap, align = "left") {
  const total = spacedWidth(g, text, gap);
  let at = align === "right" ? x - total : align === "center" ? x - total / 2 : x;
  g.textAlign = "left";
  for (const ch of text) {
    g.fillText(ch, at, y);
    at += widthOf(g, ch) + gap;
  }
  return total;
}

function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

// ---- Markey ----------------------------------------------------------------
// The same bookmark as dom.js markey("happy"), painted instead of written as SVG.
export function paintMarkey(g, x, y, height) {
  if (typeof Path2D !== "function") return; // only the tests' pretend canvas lacks this
  const k = height / 100;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineCap = "round";
  g.strokeStyle = RED_D;
  g.lineWidth = 5;
  g.stroke(new Path2D("M10 66q-8 2-8-6"));
  g.stroke(new Path2D("M70 66q8 2 8-8"));
  g.fillStyle = RED;
  g.fill(new Path2D("M18 4h44a8 8 0 0 1 8 8v80L40 74 10 92V12a8 8 0 0 1 8-8z"));
  g.fillStyle = RED_D;
  g.fill(new Path2D("M52 4h10a8 8 0 0 1 8 8v80L52 81z"));
  g.fillStyle = GOLD;
  roundRect(g, 22, 4, 36, 9, 2);
  g.fill();
  g.fillStyle = "rgba(255,122,136,.7)";
  for (const cx of [25, 55]) {
    g.beginPath();
    g.arc(cx, 47, 4, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = MARKEY.eye;
  for (const cx of [31, 49]) {
    g.beginPath();
    g.arc(cx, 38, 4.2, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = WHITE;
  for (const cx of [32.5, 50.5]) {
    g.beginPath();
    g.arc(cx, 36.5, 1.4, 0, Math.PI * 2);
    g.fill();
  }
  const mouth = new Path2D("M33 48q7 7 14 0");
  g.fillStyle = MARKEY.mouth;
  g.fill(mouth);
  g.strokeStyle = MARKEY.eye;
  g.lineWidth = 2.6;
  g.stroke(mouth);
  g.restore();
}

// ---- one poster ------------------------------------------------------------
// With a real picture (the website): the picture, cropped to fill. Without one: the same
// drawn poster the site shows, made from the movie's genre colours.
export function paintPoster(g, p, x, y, w, h, image) {
  const r = w * 0.06;
  g.save();
  g.shadowColor = "rgba(0,0,0,.55)";
  g.shadowBlur = w * 0.12;
  g.shadowOffsetY = w * 0.04;
  g.fillStyle = SHARE_CARD.poster;
  roundRect(g, x, y, w, h, r);
  g.fill();
  g.restore();

  g.save();
  roundRect(g, x, y, w, h, r);
  g.clip();
  if (image) {
    const iw = image.naturalWidth || image.width || 2;
    const ih = image.naturalHeight || image.height || 3;
    const scale = Math.max(w / iw, h / ih);
    const sw = w / scale;
    const sh = h / scale;
    g.drawImage(image, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
  } else {
    const a = genreColour(p.genres?.[0]);
    const b = genreColour(p.genres?.[1] || p.genres?.[0]);
    const hsh = hash(p.id);
    const px = x + w * (0.2 + (hsh % 60) / 100);
    const py = y + h * (0.15 + ((hsh >> 5) % 50) / 100);
    let fill = g.createLinearGradient(x, y, x + w * 0.4, y + h);
    fill.addColorStop(0.1, a);
    fill.addColorStop(1, darken(b, 0.45));
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
    if (hsh % 3 === 0) { // a ring
      g.strokeStyle = "rgba(255,255,255,.18)";
      g.lineWidth = w * 0.06;
      g.beginPath();
      g.arc(px, py, w * 0.32, 0, Math.PI * 2);
      g.stroke();
    } else if (hsh % 3 === 1) { // slanted stripes
      g.strokeStyle = "rgba(255,255,255,.07)";
      g.lineWidth = w * 0.045;
      for (let i = -h; i < w + h; i += w * 0.13) {
        g.beginPath();
        g.moveTo(x + i, y + h);
        g.lineTo(x + i + h * 0.53, y);
        g.stroke();
      }
    } else { // a soft light
      fill = g.createRadialGradient(px, py, 0, px, py, w * 0.6);
      fill.addColorStop(0, "rgba(255,243,200,.66)");
      fill.addColorStop(0.5, "rgba(255,243,200,.13)");
      fill.addColorStop(1, "rgba(255,243,200,0)");
      g.fillStyle = fill;
      g.fillRect(x, y, w, h);
    }
    fill = g.createLinearGradient(0, y + h * 0.35, 0, y + h);
    fill.addColorStop(0, "rgba(0,0,0,0)");
    fill.addColorStop(1, "rgba(0,0,0,.6)");
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);

    const title = String(p.title || "").toUpperCase();
    const size = w * (title.length > 34 ? 0.1 : title.length > 16 ? 0.125 : 0.155);
    const pad = w * 0.08;
    setFont(g, 800, size, DISP);
    const lines = wrap(g, title, w - pad * 2, 5);
    const yearSize = w * 0.085;
    let ty = y + h - pad - (p.year ? yearSize * 1.35 : 0) - (lines.length - 1) * size * 0.96;
    g.fillStyle = WHITE;
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    for (const line of lines) {
      g.fillText(line, x + pad, ty);
      ty += size * 0.96;
    }
    if (p.year) {
      setFont(g, 500, yearSize, BODY);
      g.fillStyle = "rgba(255,255,255,.85)";
      g.fillText(String(p.year), x + pad, y + h - pad);
    }
  }
  g.restore();
  g.strokeStyle = "rgba(255,255,255,.14)";
  g.lineWidth = Math.max(1, w * 0.008);
  roundRect(g, x, y, w, h, r);
  g.stroke();
}

// 4.5 -> "★★★★½"
export const starText = (r) => "★".repeat(Math.floor(r)) + (r % 1 ? "½" : "");
