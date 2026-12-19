// The share card's frame (ui/share-card/share-card-draw.js paints the rest inside it): the night-sky
// background, the marquee header with MovieMarkey's name, and the footer. Also each shape's
// sizes, which the layout uses too. Split out so ui/share-card/share-card-draw.js stays under 400 lines.
import { DISP, BODY, MUTED, GOLD, RED, RED_D, setFont, alpha, spaced, paintMarkey } from "./share-card-paint.js";
import { SHARE_CARD as C } from "../../data/palette.js";

// Per shape: the header and footer heights, the side padding, and how much of each part fits.
export const SPEC = {
  story: { head: 250, foot: 190, pad: 72, vpad: 44, brand: 58, brandY: 176, genres: 5, tiles: 4, tileCols: 2 },
  square: { head: 118, foot: 78, pad: 64, vpad: 34, brand: 50, brandY: 56, genres: 3, tiles: 2, tileCols: 2 },
  wide: { head: 74, foot: 50, pad: 48, vpad: 26, brand: 34, brandY: 34, genres: 3, tiles: 2, tileCols: 2 },
};

// ---- the frame: background, marquee header, footer ----------------------------------
export function paintFrame(g, card, shape, W, H, accent) {
  const spec = SPEC[shape];
  // Night sky, with a glow in your accent colour and a second, deeper one.
  let fill = g.createLinearGradient(0, 0, 0, H);
  fill.addColorStop(0, C.skyTop);
  fill.addColorStop(1, C.skyBottom);
  g.fillStyle = fill;
  g.fillRect(0, 0, W, H);
  const big = Math.max(W, H);
  fill = g.createRadialGradient(W * 0.92, spec.head + H * 0.1, 0, W * 0.92, spec.head + H * 0.1, big * 0.62);
  fill.addColorStop(0, alpha(accent, 0.4));
  fill.addColorStop(0.55, alpha(accent, 0.09));
  fill.addColorStop(1, alpha(accent, 0));
  g.fillStyle = fill;
  g.fillRect(0, 0, W, H);
  fill = g.createRadialGradient(W * 0.02, H * 0.96, 0, W * 0.02, H * 0.96, big * 0.55);
  fill.addColorStop(0, "rgba(176,30,53,.42)");
  fill.addColorStop(1, "rgba(176,30,53,0)");
  g.fillStyle = fill;
  g.fillRect(0, 0, W, H);

  // The marquee: the site's red header band with its row of bulbs.
  const bulbs = Math.round(spec.brand * 0.36);
  fill = g.createLinearGradient(0, 0, 0, spec.head - bulbs);
  fill.addColorStop(0, RED);
  fill.addColorStop(1, RED_D);
  g.fillStyle = fill;
  g.fillRect(0, 0, W, spec.head - bulbs);
  g.fillStyle = C.strip;
  g.fillRect(0, spec.head - bulbs, W, bulbs);
  const step = bulbs * 1.8;
  const count = Math.floor(W / step);
  const start = (W - (count - 1) * step) / 2;
  for (let i = 0; i < count; i += 1) {
    const bx = start + i * step;
    const by = spec.head - bulbs / 2;
    g.fillStyle = "rgba(255,210,63,.33)";
    g.beginPath();
    g.arc(bx, by, bulbs * 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = C.bulb;
    g.beginPath();
    g.arc(bx, by, bulbs * 0.26, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "rgba(0,0,0,.4)";
  g.fillRect(0, spec.head, W, Math.max(2, bulbs * 0.14));

  // Markey and the name, and on the right what the card covers.
  const mh = spec.brand * 1.5;
  paintMarkey(g, spec.pad, spec.brandY - mh * 0.52, mh);
  setFont(g, 900, spec.brand * 1.16, DISP);
  g.save();
  g.shadowColor = "rgba(255,210,63,.4)";
  g.shadowBlur = spec.brand * 0.4;
  g.fillStyle = C.name;
  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillText("MovieMarkey", spec.pad + mh * 0.8 + spec.brand * 0.26, spec.brandY + spec.brand * 0.4);
  g.restore();
  setFont(g, 700, spec.brand * 0.44, BODY);
  g.fillStyle = C.year;
  g.textBaseline = "alphabetic";
  spaced(g, card.year != null ? String(card.year) : "ALL TIME", W - spec.pad, spec.brandY + spec.brand * 0.17, spec.brand * 0.07, "right");

  // Footer: where to find it.
  const fy = H - spec.foot;
  g.fillStyle = "rgba(255,255,255,.12)";
  g.fillRect(spec.pad, fy, W - spec.pad * 2, 2);
  const site = Math.min(40, spec.foot * 0.34);
  setFont(g, 700, site, BODY);
  g.fillStyle = GOLD;
  g.textBaseline = "alphabetic";
  const sy = fy + Math.min(spec.foot * 0.5, site * 1.9) + site * 0.36;
  spaced(g, card.site.toUpperCase(), spec.pad, sy, site * 0.14);
  setFont(g, 500, site * 0.74, BODY);
  g.fillStyle = MUTED;
  g.textAlign = "right";
  g.fillText("Track it. Rate it. Swap picks.", W - spec.pad, sy);
  g.textAlign = "left";
}
