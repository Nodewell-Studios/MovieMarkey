// Badge art: every badge is a little metal pin, drawn here as SVG (no image files).
//
// A badge picture is two layers:
//   the frame  one shape per tier, each fancier than the last:
//              bronze  a plain round pin
//              silver  a coin with a ridged edge
//              gold    a pin in a laurel wreath
//              platinum a pin on an eight-point starburst
//              diamond  a cut gem with sparkles
//   the icon   a small drawing in the middle (a clock for hours, a heart for Romance...),
//              stamped in the same metal as the frame, on dark enamel.
//
// To give a new badge art, it only needs { tier, icon }:
//   badgeArt({ tier: "gold", icon: "trophy" })
// If it has no `icon`, the icon is picked from its id family ("hours-24" -> "hours").
// Any icon name not in ICONS falls back to a star, so a typo never breaks a page.
//
// If you do this: use objectBoundingBox gradients on the icon strokes
// Then this happens: straight lines (a "-" or "|") have no height or width, and the
// browser draws nothing at all. That's why the icon gradients use userSpaceOnUse.

export const TIERS = ["bronze", "silver", "gold", "platinum", "diamond"];
// One more frame that isn't on the ladder: the red enamel pin of a Certified Original.
export const ORIGINAL = "original";

// Light, middle, dark, middle again: the shine runs top-left to bottom-right.
const METALS = {
  bronze: ["#f6c79f", "#c8834d", "#6e3c1c", "#d9955c"],
  silver: ["#ffffff", "#c9ced6", "#6f757e", "#e4e7ec"],
  gold: ["#fff3c2", "#f5b83d", "#9a5f0c", "#ffd76e"],
  platinum: ["#effffe", "#8fe3e0", "#2f7d7a", "#c8f5f3"],
  diamond: ["#f2f9ff", "#9bd2ff", "#a07cff", "#f0c4ff"],
  original: ["#fff3c2", "#f5b83d", "#9a5f0c", "#ffd76e"], // the gold rim
};

const r1 = (n) => Math.round(n * 10) / 10;
// Points of a star or a ridged edge: n tips, outer radius R, inner radius r.
export function starPoints(n, R, r, cx = 32, cy = 32, turn = -90) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const rad = ((turn + (i * 180) / n) * Math.PI) / 180;
    const len = i % 2 ? r : R;
    pts.push(`${r1(cx + len * Math.cos(rad))},${r1(cy + len * Math.sin(rad))}`);
  }
  return pts.join(" ");
}
const polyN = (n, R, cx = 32, cy = 32, turn = -90 + 180 / n) =>
  Array.from({ length: n }, (_, i) => {
    const rad = ((turn + (i * 360) / n) * Math.PI) / 180;
    return `${r1(cx + R * Math.cos(rad))},${r1(cy + R * Math.sin(rad))}`;
  }).join(" ");

// ---- gradients, added to the page once ----
export const DEFS_ID = "badge-art-defs";
export function badgeDefs() {
  const grads = [...TIERS, ORIGINAL].map((t) => {
    const [a, b, c, d] = METALS[t];
    const stops = `<stop offset="0" stop-color="${a}"/><stop offset=".45" stop-color="${b}"/><stop offset=".8" stop-color="${c}"/><stop offset="1" stop-color="${d}"/>`;
    return `<linearGradient id="bm-${t}" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient>
      <linearGradient id="bm-i-${t}" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22"><stop offset="0" stop-color="${a}"/><stop offset=".55" stop-color="${b}"/><stop offset="1" stop-color="${d}"/></linearGradient>`;
  }).join("");
  return `<svg id="${DEFS_ID}" aria-hidden="true" focusable="false" style="position:absolute;width:0;height:0;overflow:hidden"><defs>${grads}
    <radialGradient id="bm-enamel" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="#2c2a30"/><stop offset="1" stop-color="#08080a"/></radialGradient>
    <radialGradient id="bm-red" cx=".5" cy=".35" r=".75"><stop offset="0" stop-color="#ff4a57"/><stop offset=".55" stop-color="#e0313f"/><stop offset="1" stop-color="#7d0f1a"/></radialGradient>
    <linearGradient id="bm-shine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>
  </defs></svg>`;
}
// The gradients live in one hidden <svg> on the page, so a wall of 200 badges doesn't
// carry 200 copies of them. Safe to call as often as you like.
export function ensureBadgeDefs(doc = typeof document !== "undefined" ? document : null) {
  if (!doc?.body || doc.getElementById(DEFS_ID)) return;
  doc.body.insertAdjacentHTML("afterbegin", badgeDefs());
}

// ---- frames (64 x 64, the icon sits in the middle 22 x 22) ----
const RIM = 'fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1"';
const ENAMEL = (shape, fill = "bm-enamel") => shape.replace("/>", ` fill="url(#${fill})"/>`);

// Each frame: the metal shape (drawn twice: metal, then a shine on top) and the enamel well.
const FRAMES = {
  bronze: () => ({
    metal: `<circle cx="32" cy="32" r="27"/>`,
    well: `<circle cx="32" cy="32" r="20.5"/>`,
    extra: "",
  }),
  silver: () => ({
    metal: `<polygon points="${starPoints(28, 29.5, 26.8)}"/>`,
    well: `<circle cx="32" cy="32" r="20"/>`,
    extra: `<circle cx="32" cy="32" r="23.2" fill="none" stroke="#000" stroke-opacity=".3" stroke-width=".8"/>`,
  }),
  gold: () => {
    // Laurel leaves up both sides, open at the top, tied at the bottom.
    const leaves = [];
    for (let i = 0; i < 7; i++) {
      for (const side of [-1, 1]) {
        const deg = 90 + side * (28 + i * 19);
        const rad = (deg * Math.PI) / 180;
        const x = r1(32 + 27.2 * Math.cos(rad)), y = r1(32 + 27.2 * Math.sin(rad));
        leaves.push(`<ellipse cx="${x}" cy="${y}" rx="4.1" ry="1.7" transform="rotate(${r1(deg + 90 + side * 28)} ${x} ${y})"/>`);
      }
    }
    return {
      metal: `<g>${leaves.join("")}<circle cx="32" cy="32" r="23.5"/><path d="M27 55l5-4 5 4-1 4-4-2.5-4 2.5z"/></g>`,
      well: `<circle cx="32" cy="32" r="19"/>`,
      extra: `<circle cx="32" cy="32" r="21.2" fill="none" stroke="#000" stroke-opacity=".3" stroke-width=".8"/>`,
    };
  },
  platinum: () => ({
    metal: `<g><polygon points="${starPoints(8, 31, 22, 32, 32, -90)}"/><circle cx="32" cy="32" r="23.5"/></g>`,
    well: `<circle cx="32" cy="32" r="19.5"/>`,
    extra: `<circle cx="32" cy="32" r="21.6" fill="none" stroke="#000" stroke-opacity=".3" stroke-width=".8"/>
      <polygon points="${starPoints(8, 29, 24.5, 32, 32, -90)}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".6"/>`,
  }),
  // Certified Original: a gold scalloped rim around red enamel, with a thin inner ring.
  original: () => ({
    metal: `<polygon points="${starPoints(20, 30.5, 27.6)}"/><circle cx="32" cy="32" r="26"/>`,
    well: `<circle cx="32" cy="32" r="21"/>`,
    extra: `<circle cx="32" cy="32" r="23.4" fill="none" stroke="#000" stroke-opacity=".3" stroke-width=".8"/>
      <circle cx="32" cy="32" r="19" fill="none" stroke="#ffd76e" stroke-opacity=".55" stroke-width=".6" stroke-dasharray="1.2 1.6"/>`,
  }),
  diamond: () => {
    const outer = polyN(8, 30), inner = polyN(8, 22.5);
    const o = outer.split(" "), n = inner.split(" ");
    const facets = o.map((p, i) => `M${p}L${n[i]}`).join("");
    const sparkle = (x, y, s) => `<polygon points="${starPoints(4, s, s * 0.28, x, y)}" fill="#fff"/>`;
    return {
      metal: `<polygon points="${outer}"/>`,
      well: `<polygon points="${polyN(8, 20.5)}"/>`,
      extra: `<path d="${facets}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width=".7"/>
        <polygon points="${inner}" fill="none" stroke="#000" stroke-opacity=".3" stroke-width=".8"/>
        ${sparkle(53, 9, 5)}${sparkle(9, 51, 3.6)}`,
    };
  },
};

// ---- icons (24 x 24, drawn with lines; `F` marks parts that are filled) ----
const F = (s) => s.replace(/\/>/g, ' fill="url(#I)" stroke="none"/>');
const star5 = (cx, cy, R) => `<polygon points="${starPoints(5, R, R * 0.42, cx, cy)}"/>`;
const bust = `<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.5 3.6-7 8-7s8 2.5 8 7"/>`;
const mask = `<path d="M4 4h16v7a8 8 0 0 1-16 0z"/>`;

export const ICONS = {
  star: F(star5(12, 12.6, 10)),
  hours: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>`,
  watched: `<rect x="3" y="10" width="18" height="11" rx="1.5"/><path d="M3.5 9.5 20 5.5l-.8-3L2.7 6.5z"/><path d="M7.5 5.5l2 3M12.5 4.3l2 3M17 3.2l1.8 2.9"/>`,
  marked: `<path d="M6 3h12v18l-6-4.5L6 21z"/>`,
  "from-list": `<path d="M3.5 6l2 2 3.5-3.5M3.5 13l2 2 3.5-3.5M12.5 7h8M12.5 14h8M4.5 20h3M12.5 20h8"/>`,
  rated: F(star5(12, 12.6, 10)),
  reviews: `<path d="M4 20l1-4.5L15.5 5l3.5 3.5L8.5 19z"/><path d="M13.5 7l3.5 3.5M3.5 21.5h17"/>`,
  "five-stars": F(star5(12, 9.5, 8.5) + [4, 8, 12, 16, 20].map((x) => `<circle cx="${x}" cy="21" r="1.4"/>`).join("")),
  "half-star": `${star5(12, 12.6, 10)}${F('<path d="M12 2.6 9.6 9.4 2.5 9.5 8.1 14 6.1 20.7 12 16.7z"/>')}`,
  "full-range": `<path d="M5 20v-3M9.5 20v-6M14 20v-10M18.5 20V5" stroke-width="2.8"/>`,
  // genres
  action: F(`<polygon points="${starPoints(9, 10.5, 5, 12, 12)}"/>`),
  adventure: `<path d="M2 20l7-12 4 6 3-4 6 10z"/><path d="M9 8V2.5l4 1.5-4 1.5"/>`,
  animation: `<circle cx="12" cy="12" r="9"/>${F('<ellipse cx="9" cy="10" rx="1.3" ry="2"/><ellipse cx="15" cy="10" rx="1.3" ry="2"/>')}<path d="M7.5 14q4.5 4.5 9 0"/>`,
  biography: `<path d="M12 6C9.5 4 6 4 3 5v14c3-1 6.5-1 9 1 2.5-2 6-2 9-1V5c-3-1-6.5-1-9 1zM12 6v14"/>`,
  comedy: `${mask}<path d="M7.5 9q1.5-1.5 3 0M13.5 9q1.5-1.5 3 0M8 13q4 4 8 0"/>`,
  crime: `<circle cx="6.5" cy="15.5" r="4.5"/><circle cx="17.5" cy="15.5" r="4.5"/><path d="M6.5 11V6.5h11V11"/>`,
  documentary: `<rect x="2" y="7" width="13" height="10" rx="2"/><path d="M15 11l6-3.5v9L15 13"/>${F('<circle cx="6" cy="10.5" r="1.3"/>')}`,
  drama: `${mask}<path d="M7.5 8.5l3 1M16.5 8.5l-3 1M8.5 15.5q3.5-3 7 0"/>`,
  family: `<path d="M3 11l9-7 9 7M5.5 9.5V20h13V9.5M10 20v-5h4v5"/>`,
  fantasy: `<path d="M4 20 14.5 9.5" stroke-width="2.6"/>${F(star5(17.5, 6.5, 5))}`,
  history: `<path d="M3.5 21h17M5 18h14M6.5 18v-8M10 18v-8M14 18v-8M17.5 18v-8M3.5 10h17L12 3.5z"/>`,
  horror: `<path d="M5 21V11a7 7 0 0 1 14 0v10l-2.3-2-2.3 2-2.4-2-2.3 2-2.4-2z"/>${F('<circle cx="9.5" cy="11" r="1.4"/><circle cx="14.5" cy="11" r="1.4"/>')}`,
  musical: `<path d="M9 18V5l10-2.5v13"/>${F('<circle cx="6.5" cy="18" r="2.7"/><circle cx="16.5" cy="15.5" r="2.7"/>')}`,
  mystery: `<circle cx="10" cy="10" r="6.2"/><path d="M14.6 14.6 21 21" stroke-width="2.8"/>`,
  romance: F('<path d="M12 20.5S3 15 3 9a4.5 4.5 0 0 1 9-1.5A4.5 4.5 0 0 1 21 9c0 6-9 11.5-9 11.5z"/>'),
  "sci-fi": `<circle cx="12" cy="12" r="5.5"/><ellipse cx="12" cy="12" rx="10.5" ry="3.6" transform="rotate(-22 12 12)"/>`,
  sport: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3.2 2.5 3.2 15.5 0 18M12 3c-3.2 2.5-3.2 15.5 0 18"/>`,
  thriller: `<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/>${F('<circle cx="12" cy="12" r="3"/>')}`,
  war: `<path d="M5 4l12 12M19 4 7 16M14 19l5-5M5 14l5 5M3.5 20.5l2.5-2.5M20.5 20.5 18 18"/>`,
  western: F(`<polygon points="${starPoints(6, 10, 5.2, 12, 12)}"/>`) + `<circle cx="12" cy="12" r="2.2" stroke="#0a0a0c" stroke-width="1.4"/>`,
  // the rest
  "genres-tried": `<path d="M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5"/>`,
  "decades-tried": `<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>`,
  director: `<path d="M3 10v4h3l9 5V5L6 10z"/><path d="M18.5 9q2 3 0 6"/>`,
  actor: `${bust}${F(star5(19.5, 4.5, 3.6))}`,
  classics: `<circle cx="12" cy="12" r="9"/>${F([0, 72, 144, 216, 288].map((d) => {
    const a = ((d - 90) * Math.PI) / 180;
    return `<circle cx="${r1(12 + 4.6 * Math.cos(a))}" cy="${r1(12 + 4.6 * Math.sin(a))}" r="1.9"/>`;
  }).join("") + '<circle cx="12" cy="12" r="1"/>')}`,
  new: F(`<polygon points="${starPoints(4, 10, 2.6, 11, 13)}"/><polygon points="${starPoints(4, 4.5, 1.2, 19.5, 4.5)}"/>`),
  epic: `<path d="M6 3h12M6 21h12M7.5 3c0 6 9 6 9 9s-9 3-9 9M16.5 3c0 6-9 6-9 9s9 3 9 9"/>`,
  short: F('<path d="M13.5 2 4 14h7l-1 8 9.5-12h-7z"/>'),
  "hidden-gem": `<path d="M7 4h10l4 5-9 12L3 9zM3 9h18M9.5 4 8 9l4 12 4-12-1.5-5"/>`,
  "same-day": `<rect x="2.5" y="6" width="14" height="9" rx="1.5" transform="rotate(-12 9.5 10.5)"/><rect x="7.5" y="10" width="14" height="9" rx="1.5"/><path d="M12 10v9" stroke-dasharray="1.5 1.5"/>`,
  streak: F('<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 1.5-5 3-6 0 2 1 3.5 2.5 3.5C11 8 10.5 5 12 2z"/>'),
  weekend: `<path d="M5 10.5l2 10.5h10l2-10.5zM9.5 10.5l.5 10.5M14.5 10.5 14 21"/>${F('<circle cx="7.5" cy="8" r="2.6"/><circle cx="12" cy="6.3" r="3"/><circle cx="16.5" cy="8" r="2.6"/>')}`,
  friends: `<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.8 3-6 7-6s7 2.2 7 6"/><circle cx="17" cy="8.5" r="2.8"/><path d="M17.5 13.5c2.7.3 4.5 2.4 4.5 5.5"/>`,
  match: `<circle cx="9" cy="12" r="6.3"/><circle cx="15" cy="12" r="6.3"/>`,
  bio: `<path d="M3.5 4.5h17v11.5H10L5 20v-4H3.5z"/><path d="M7.5 8.5h9M7.5 12h6"/>`,
  favs: `<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>`,
  // a ticket stub with OG on it (Certified Original)
  original: `<path d="M2 6.5h20v3.6a2.2 2.2 0 0 0 0 4.4v3H2v-3a2.2 2.2 0 0 0 0-4.4z"/><text x="12" y="15.2" text-anchor="middle" font-size="7.6" font-weight="900" stroke="none" fill="url(#I)">OG</text>`,
  showcase: `<path d="M7 3.5h10V9a5 5 0 0 1-10 0zM7 5.5H4V7a3.5 3.5 0 0 0 3.5 3.5M17 5.5h3V7a3.5 3.5 0 0 1-3.5 3.5M12 14v4M8 21h8M9.5 18h5"/>`,
};
ICONS.trophy = ICONS.showcase;
ICONS.series = ICONS.trophy; // a finished series (NOD-449)

// "hours-24" -> "hours", "genre-sci-fi-5" -> "sci-fi", "decade-1980s-10" -> "decade".
export function iconKey(a = {}) {
  if (a.icon) return a.icon;
  const fam = String(a.id || "").replace(/-\d+$/, "");
  if (fam.startsWith("genre-")) return fam.slice(6);
  if (fam.startsWith("series-")) return "series";
  if (/^decade-\d{4}s$/.test(fam)) return "decade";
  return fam;
}

// A decade badge shows its decade, small "19" over a big "80s".
function decadeMark(id) {
  const m = /^decade-(\d\d)(\d\d)s/.exec(id || "");
  if (!m) return null;
  return `<text x="12" y="9" text-anchor="middle" font-size="7" font-weight="800" stroke="none" fill="url(#I)">${m[1]}</text>
    <text x="12" y="21" text-anchor="middle" font-size="12" font-weight="900" letter-spacing="-.5" stroke="none" fill="url(#I)">${m[2]}s</text>`;
}

// The whole badge as an <svg>. a: { tier, id?, icon? }.
export function badgeArt(a = {}) {
  const tier = TIERS.includes(a.tier) || a.tier === ORIGINAL ? a.tier : "bronze";
  const key = iconKey(a);
  const { metal, well, extra } = FRAMES[tier]();
  const art = key === "decade" ? decadeMark(a.id) : null;
  const icon = (art || ICONS[key] || ICONS.star).replaceAll("url(#I)", `url(#bm-i-${tier})`);
  ensureBadgeDefs();
  return `<svg class="bm bm-${tier}" viewBox="0 0 64 64" aria-hidden="true" focusable="false" data-icon="${art ? "decade" : ICONS[key] ? key : "star"}">
    <g fill="url(#bm-${tier})">${metal}</g><g fill="url(#bm-shine)">${metal}</g><g ${RIM}>${metal}</g>
    ${ENAMEL(well, tier === ORIGINAL ? "bm-red" : "bm-enamel")}${extra}
    <g transform="translate(20 20)" fill="none" stroke="url(#bm-i-${tier})" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" font-family="system-ui,sans-serif">${icon}</g>
  </svg>`;
}
