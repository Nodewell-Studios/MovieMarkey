// Paints the share card onto a canvas (NOD-435). What goes on the card is decided by
// logic/share-card.js (buildShareCard); this file only draws what that returns, so a part
// you switched off is never here to draw.
//
// A canvas is a blank picture you paint on with code: "fill this box", "write this word
// here". Unlike the rest of the site (HTML that the browser lays out for us), nothing on
// a canvas places itself, so this file measures every block first and then paints it.
//
// How the layout works: each part of the card is a "block" that knows its height and how
// to paint itself. A shape (story, square, wide) is those blocks stacked or set side by
// side. Then the whole card is tried at a big size and shrunk a little at a time until
// everything fits. Switch a part off and the rest grows to fill the room.
//
// If you do this: give every block a fixed place on the card
// Then this happens: switching off "Top genres" leaves a hole in the middle of the picture.
import { genreColour } from "./dom.js";
import { CARD_SHAPES } from "../logic/share-card.js";
import { DISP, BODY, INK, MUTED, GOLD, RED, RED_D, setFont, widthOf, alpha, roundRect, fitSize, clip, spacedWidth, spaced, paintMarkey, paintPoster, starText } from "./share-card-paint.js";

// The fonts the card is drawn with. The page loads them before painting (a canvas can't
// wait for a font the way HTML does: it would paint in a stand-in font and stay that way).
export const CARD_FONTS = [`900 80px ${DISP}`, `800 80px ${DISP}`, `700 30px ${BODY}`, `500 30px ${BODY}`];

// Per shape: the header and footer heights, the side padding, and how much of each part fits.
const SPEC = {
  story: { head: 250, foot: 190, pad: 72, vpad: 44, brand: 58, brandY: 176, genres: 5, tiles: 4, tileCols: 2 },
  square: { head: 118, foot: 78, pad: 64, vpad: 34, brand: 50, brandY: 56, genres: 3, tiles: 2, tileCols: 2 },
  wide: { head: 74, foot: 50, pad: 48, vpad: 26, brand: 34, brandY: 34, genres: 3, tiles: 2, tileCols: 2 },
};


// ---- the blocks ----------------------------------------------------------------
// Each returns { h, draw(x, y, H) }: how tall it is at this width and size, and how to
// paint itself with its top-left corner at x, y. H is the room it was given (h or more).

// A small heading: an accent bar and SPACED CAPITALS.
function headingH(s) { return 28 * s + 20 * s; }
function paintHeading(g, text, x, y, s, accent) {
  const size = 26 * s;
  g.fillStyle = accent;
  roundRect(g, x, y + size * 0.08, 7 * s, size * 0.86, 3 * s); g.fill();
  setFont(g, 700, size, BODY);
  g.fillStyle = MUTED; g.textBaseline = "alphabetic";
  spaced(g, text.toUpperCase(), x + 20 * s, y + size * 0.84, 3.2 * s);
}

function titleBlock(g, card, w, s, accent) {
  const eyebrow = 34 * s;
  const title = card.title.toUpperCase();
  const max = 150 * s;
  const min = 92 * s;
  setFont(g, 900, max, DISP);
  let lines = [title];
  let size = fitSize(g, title, 900, DISP, w, max, 1);
  if (size < min) { // too small on one line: break it near the middle
    const words = title.split(" ");
    let best = null;
    for (let i = 1; i < words.length; i += 1) {
      const pair = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      const longest = Math.max(...pair.map((l) => l.length));
      if (!best || longest < best.longest) best = { pair, longest };
    }
    if (best) {
      lines = best.pair;
      size = Math.min(...lines.map((l) => fitSize(g, l, 900, DISP, w, max, 1)));
    }
  }
  const lineH = size * 0.9;
  const pill = card.style ? 30 * s : 0;
  const pillH = pill ? pill * 1.9 + 22 * s : 0;
  const top = eyebrow * 1.42; // the name line and the air under it
  const h = top + lines.length * lineH + size * 0.04 + pillH;
  return {
    h,
    draw(x, y) {
      setFont(g, 700, eyebrow, BODY);
      g.fillStyle = accent; g.textBaseline = "alphabetic";
      spaced(g, card.owner, x, y + eyebrow * 0.82, 5 * s);
      g.fillStyle = INK; g.textAlign = "left";
      setFont(g, 900, size, DISP);
      let ty = y + top + size * 0.78;
      for (const line of lines) { g.fillText(line, x, ty); ty += lineH; }
      if (pill) {
        const py = y + h - pill * 1.9;
        setFont(g, 700, pill * 0.8, BODY);
        const text = card.style.toUpperCase();
        const tw = spacedWidth(g, text, 2.4 * s);
        roundRect(g, x, py, tw + pill * 1.6, pill * 1.9, pill);
        g.fillStyle = alpha(accent, 0.16); g.fill();
        g.strokeStyle = alpha(accent, 0.9); g.lineWidth = 2 * s; g.stroke();
        g.fillStyle = INK;
        spaced(g, text, x + pill * 0.8, py + pill * 1.24, 2.4 * s);
      }
    },
  };
}

function numbersBlock(g, card, w, s) {
  const n = card.numbers.length;
  if (!n) return null;
  const gap = 36 * s;
  const colW = (w - gap * (n - 1)) / n;
  const big = Math.min(132 * s, ...card.numbers.map((c) => fitSize(g, `${c.value}${c.star ? "★" : ""}`, 900, DISP, colW * (c.star ? 0.86 : 0.98), 132 * s, 1)));
  const label = 27 * s;
  const h = big * 0.8 + 16 * s + label;
  return {
    h,
    draw(x, y) {
      card.numbers.forEach((c, i) => {
        const cx = x + i * (colW + gap);
        if (i) { g.fillStyle = "rgba(255,255,255,.14)"; g.fillRect(cx - gap / 2 - s, y + 6 * s, 2 * s, h - 12 * s); }
        setFont(g, 900, big, DISP);
        g.fillStyle = GOLD; g.textAlign = "left"; g.textBaseline = "alphabetic";
        g.fillText(c.value, cx, y + big * 0.78);
        if (c.star) {
          const vw = widthOf(g, c.value);
          setFont(g, 700, big * 0.46, BODY);
          g.fillText("★", cx + vw + big * 0.06, y + big * 0.74);
        }
        setFont(g, 700, label, BODY);
        g.fillStyle = MUTED;
        spaced(g, c.label.toUpperCase(), cx, y + h - label * 0.12, 3 * s);
      });
    },
  };
}

function postersBlock(g, card, w, s, accent, images) {
  const items = card.posters?.items || [];
  if (!items.length) return null;
  const gap = 24 * s;
  const pw = Math.min((w - gap * 3) / 4, 232 * s);
  const ph = pw * 1.5;
  const stars = items.some((p) => p.stars != null);
  const starSize = Math.min(30 * s, pw * 0.15);
  const h = headingH(s) + ph + (stars ? starSize * 1.55 : 0);
  return {
    h,
    draw(x, y) {
      paintHeading(g, card.posters.label, x, y, s, accent);
      // Four posters fill the row edge to edge; fewer sit from the left at the same size.
      const step = items.length === 4 ? (w - pw) / 3 : pw + gap;
      items.forEach((p, i) => {
        const px = x + i * step;
        const py = y + headingH(s);
        paintPoster(g, p, px, py, pw, ph, images.get(p.id) || null);
        if (p.stars != null) {
          setFont(g, 700, starSize, BODY);
          g.fillStyle = GOLD; g.textAlign = "center"; g.textBaseline = "alphabetic";
          g.fillText(starText(p.stars), px + pw / 2, py + ph + starSize * 1.25);
        }
      });
      g.textAlign = "left";
    },
  };
}

function genresBlock(g, card, w, s, accent, maxRows) {
  const rows = card.genres.slice(0, maxRows);
  if (!rows.length) return null;
  const rowH = 58 * s;
  const size = 32 * s;
  const h = headingH(s) + rows.length * rowH - (rowH - size * 1.1);
  return {
    h,
    draw(x, y) {
      paintHeading(g, rows.length === 1 ? "Top genre" : "Top genres", x, y, s, accent);
      setFont(g, 700, size, BODY);
      const nameW = Math.min(w * 0.36, Math.max(...rows.map((r) => widthOf(g, r.name)))) + 24 * s;
      const pctW = widthOf(g, "100%") + 8 * s;
      const trackX = x + nameW;
      const trackW = Math.max(10, w - nameW - pctW);
      const most = Math.max(...rows.map((r) => r.share), 0.0001);
      rows.forEach((r, i) => {
        const base = y + headingH(s) + i * rowH + size * 0.84;
        setFont(g, 700, size, BODY);
        g.fillStyle = INK; g.textAlign = "left"; g.textBaseline = "alphabetic";
        g.fillText(clip(g, r.name, nameW - 16 * s), x, base);
        const barH = 20 * s;
        const by = base - size * 0.36 - barH / 2;
        g.fillStyle = "rgba(255,255,255,.08)";
        roundRect(g, trackX, by, trackW, barH, barH / 2); g.fill();
        g.fillStyle = genreColour(r.name);
        roundRect(g, trackX, by, Math.max(barH, trackW * (r.share / most)), barH, barH / 2); g.fill();
        g.fillStyle = MUTED; g.textAlign = "right";
        setFont(g, 700, size * 0.9, BODY);
        g.fillText(r.percent, x + w, base);
      });
      g.textAlign = "left";
    },
  };
}

function tilesBlock(g, card, w, s, cols, max) {
  const tiles = card.tiles.slice(0, max);
  if (!tiles.length) return null;
  const perRow = Math.min(cols, tiles.length);
  const gap = 20 * s;
  const colW = (w - gap * (perRow - 1)) / perRow;
  const th = 150 * s;
  const rows = Math.ceil(tiles.length / perRow);
  return {
    h: rows * th + (rows - 1) * gap,
    draw(x, y) {
      tiles.forEach((t, i) => {
        // An odd one out on the last row takes the whole row, so no empty corner is left.
        const alone = perRow > 1 && i === tiles.length - 1 && i % perRow === 0;
        const tw = alone ? w : colW;
        const tx = x + (i % perRow) * (tw + gap);
        const ty = y + Math.floor(i / perRow) * (th + gap);
        const pad = 24 * s;
        roundRect(g, tx, ty, tw, th, 20 * s);
        g.fillStyle = "rgba(255,255,255,.055)"; g.fill();
        g.strokeStyle = "rgba(255,255,255,.13)"; g.lineWidth = 2 * s; g.stroke();
        g.textAlign = "left"; g.textBaseline = "alphabetic";
        setFont(g, 700, 21 * s, BODY);
        g.fillStyle = MUTED;
        spaced(g, clip(g, t.label.toUpperCase(), (tw - pad * 2) * 0.8), tx + pad, ty + pad + 18 * s, 2.4 * s);
        const size = fitSize(g, t.value.toUpperCase(), 800, DISP, tw - pad * 2, 56 * s, 34 * s);
        setFont(g, 800, size, DISP);
        g.fillStyle = INK;
        g.fillText(clip(g, t.value.toUpperCase(), tw - pad * 2), tx + pad, ty + pad + 18 * s + 16 * s + 56 * s * 0.76);
        setFont(g, 500, 23 * s, BODY);
        g.fillStyle = MUTED;
        g.fillText(clip(g, t.note || "", tw - pad * 2), tx + pad, ty + th - pad + 2 * s);
      });
    },
  };
}

// Blocks on top of each other. Spare room is shared out as gaps (up to a limit, so a
// nearly empty card doesn't fly apart), and what's left over centres the pile.
function stack(blocks, s, { minGap = 30, maxGap = 84 } = {}) {
  const list = blocks.filter(Boolean);
  if (!list.length) return null;
  const inner = list.reduce((n, b) => n + b.h, 0);
  const h = inner + (list.length - 1) * minGap * s;
  return {
    h,
    draw(x, y, H = h) {
      const gap = list.length > 1 ? Math.min(maxGap * s, Math.max(minGap * s, (H - inner) / (list.length - 1))) : 0;
      let at = y + Math.max(0, (H - inner - gap * (list.length - 1)) / 2);
      for (const b of list) { b.draw(x, at, b.h); at += b.h + gap; }
    },
  };
}

// Blocks side by side. make: [(width) => block or null, share of the width].
function columns(w, s, makers, gapPx = 44) {
  const live = makers.filter(([make]) => make(100)); // which sides have anything to show
  if (!live.length) return null;
  const gap = gapPx * s;
  const total = live.reduce((n, [, share]) => n + share, 0);
  const room = w - gap * (live.length - 1);
  const cols = live.map(([make, share]) => { const cw = room * (share / total); return { cw, block: make(cw) }; });
  const h = Math.max(...cols.map((c) => c.block.h));
  return {
    h,
    draw(x, y, H = h) {
      let at = x;
      for (const c of cols) { c.block.draw(at, y, H); at += c.cw + gap; }
    },
  };
}

function layout(g, card, shape, w, s, accent, images) {
  const spec = SPEC[shape];
  const title = (cw) => titleBlock(g, card, cw, s, accent);
  const numbers = (cw) => numbersBlock(g, card, cw, s);
  const posters = (cw) => postersBlock(g, card, cw, s, accent, images);
  const genres = (cw) => genresBlock(g, card, cw, s, accent, spec.genres);
  const tiles = (cw, cols = spec.tileCols) => tilesBlock(g, card, cw, s, cols, spec.tiles);
  if (shape === "wide") {
    return columns(w, s, [
      [(cw) => stack([title(cw), numbers(cw), genres(cw)], s, { maxGap: 60 }), 1],
      [(cw) => stack([posters(cw), tiles(cw)], s, { maxGap: 60 }), 1.12],
    ], 56);
  }
  if (shape === "square") {
    return stack([title(w), numbers(w), columns(w, s, [[posters, 1.45], [genres, 1]]), tiles(w)], s);
  }
  return stack([title(w), numbers(w), posters(w), genres(w), tiles(w)], s);
}

// ---- the frame: background, marquee header, footer ----------------------------------
function paintFrame(g, card, shape, W, H, accent) {
  const spec = SPEC[shape];
  // Night sky, with a glow in your accent colour and a second, deeper one.
  let fill = g.createLinearGradient(0, 0, 0, H);
  fill.addColorStop(0, "#1d0d16"); fill.addColorStop(1, "#0c0508");
  g.fillStyle = fill; g.fillRect(0, 0, W, H);
  const big = Math.max(W, H);
  fill = g.createRadialGradient(W * 0.92, spec.head + H * 0.1, 0, W * 0.92, spec.head + H * 0.1, big * 0.62);
  fill.addColorStop(0, alpha(accent, 0.4)); fill.addColorStop(0.55, alpha(accent, 0.09)); fill.addColorStop(1, alpha(accent, 0));
  g.fillStyle = fill; g.fillRect(0, 0, W, H);
  fill = g.createRadialGradient(W * 0.02, H * 0.96, 0, W * 0.02, H * 0.96, big * 0.55);
  fill.addColorStop(0, "rgba(176,30,53,.42)"); fill.addColorStop(1, "rgba(176,30,53,0)");
  g.fillStyle = fill; g.fillRect(0, 0, W, H);

  // The marquee: the site's red header band with its row of bulbs.
  const bulbs = Math.round(spec.brand * 0.36);
  fill = g.createLinearGradient(0, 0, 0, spec.head - bulbs);
  fill.addColorStop(0, RED); fill.addColorStop(1, RED_D);
  g.fillStyle = fill; g.fillRect(0, 0, W, spec.head - bulbs);
  g.fillStyle = "#7d1224"; g.fillRect(0, spec.head - bulbs, W, bulbs);
  const step = bulbs * 1.8;
  const count = Math.floor(W / step);
  const start = (W - (count - 1) * step) / 2;
  for (let i = 0; i < count; i += 1) {
    const bx = start + i * step;
    const by = spec.head - bulbs / 2;
    g.fillStyle = "rgba(255,210,63,.33)"; g.beginPath(); g.arc(bx, by, bulbs * 0.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffe7a3"; g.beginPath(); g.arc(bx, by, bulbs * 0.26, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(0, spec.head, W, Math.max(2, bulbs * 0.14));

  // Markey and the name, and on the right what the card covers.
  const mh = spec.brand * 1.5;
  paintMarkey(g, spec.pad, spec.brandY - mh * 0.52, mh);
  setFont(g, 900, spec.brand * 1.16, DISP);
  g.save();
  g.shadowColor = "rgba(255,210,63,.4)"; g.shadowBlur = spec.brand * 0.4;
  g.fillStyle = "#fff7e6"; g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.fillText("MovieMarkey", spec.pad + mh * 0.8 + spec.brand * 0.26, spec.brandY + spec.brand * 0.4);
  g.restore();
  setFont(g, 700, spec.brand * 0.44, BODY);
  g.fillStyle = "#ffe3e6"; g.textBaseline = "alphabetic";
  spaced(g, card.year != null ? String(card.year) : "ALL TIME", W - spec.pad, spec.brandY + spec.brand * 0.17, spec.brand * 0.07, "right");

  // Footer: where to find it.
  const fy = H - spec.foot;
  g.fillStyle = "rgba(255,255,255,.12)"; g.fillRect(spec.pad, fy, W - spec.pad * 2, 2);
  const site = Math.min(40, spec.foot * 0.34);
  setFont(g, 700, site, BODY);
  g.fillStyle = GOLD; g.textBaseline = "alphabetic";
  const sy = fy + Math.min(spec.foot * 0.5, site * 1.9) + site * 0.36;
  spaced(g, card.site.toUpperCase(), spec.pad, sy, site * 0.14);
  setFont(g, 500, site * 0.74, BODY);
  g.fillStyle = MUTED; g.textAlign = "right";
  g.fillText("Track it. Rate it. Swap picks.", W - spec.pad, sy);
  g.textAlign = "left";
}

// Paints the whole card. g: a canvas's 2D pen (canvas.getContext("2d")), on a canvas of the
// shape's size. images: Map of movie id -> a loaded poster picture (missing = drawn poster).
// Returns the size it settled on (1 = full size), for the tests.
export function drawShareCard(g, card, { shape = "story", accent = "#e0313f", images = new Map() } = {}) {
  const key = CARD_SHAPES[shape] ? shape : "story";
  const { w: W, h: H } = CARD_SHAPES[key];
  const spec = SPEC[key];
  g.save();
  paintFrame(g, card, key, W, H, accent);
  const cw = W - spec.pad * 2;
  const room = H - spec.head - spec.foot - spec.vpad * 2;
  let s = 1.4;
  let root = layout(g, card, key, cw, s, accent, images);
  while (root && root.h > room && s > 0.4) { s = Math.round((s - 0.025) * 1000) / 1000; root = layout(g, card, key, cw, s, accent, images); }
  if (root) root.draw(spec.pad, spec.head + spec.vpad, room);
  g.restore();
  return s;
}
