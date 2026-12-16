// The looks you can pick in Settings. The colours themselves live in styles/themes.css;
// this file is the list: each look's id, its name, and the few colours the picker needs
// to draw a small preview of it. Pure data, tested in tests/app/themes.test.js.
//
// If you do this: add a look here but not in styles/themes.css (or the other way round)
// Then this happens: the picker shows a card that changes nothing. A test catches it.
//
// "marquee" is the classic MovieMarkey look and the default. It has NO rules in
// themes.css on purpose: picking it removes the theme from the page, so the classic
// look can never be changed by a mistake in a theme.

export const DEFAULT_THEME = "marquee";

// bar: the header colour (also the colour phones tint their status bar with).
// bg / card / ink / accent / star: the ground, a panel, the text, buttons, highlights.
// strip: what runs along the bottom of the header ("bulbs", "line", "film" or "glow").
export const THEMES = [
  {
    id: "marquee", name: "Marquee", blurb: "The classic. A cinema at night, red marquee and gold bulbs.",
    bar: "#e8343e", bar2: "#b01e35", bg: "#140a10", card: "#2a1822", ink: "#fbeee4", accent: "#de2a35", star: "#ffd23f", strip: "bulbs",
  },
  {
    id: "midnight", name: "Midnight", blurb: "Pure black, one bold red. Lights off, movie on.",
    bar: "#000000", bar2: "#0b0b0b", bg: "#0a0a0a", card: "#232323", ink: "#f5f5f5", accent: "#e50914", star: "#f5c518", strip: "line",
  },
  {
    id: "noir", name: "Noir", blurb: "Black and white, like an old detective film. Posters get their colour back when you point at them.",
    bar: "#0c0c0d", bar2: "#161617", bg: "#101011", card: "#262628", ink: "#f2efe8", accent: "#b3121f", star: "#e9e2d0", strip: "film",
  },
  {
    id: "neon", name: "Neon", blurb: "An 80s arcade after dark. Hot pink, electric blue, deep purple.",
    bar: "#3a0f6b", bar2: "#1d0b45", bg: "#0e0820", card: "#24153f", ink: "#f4edff", accent: "#d81d84", star: "#41e8f5", strip: "glow",
  },
  {
    id: "emerald", name: "Emerald City", blurb: "A grand old picture palace. Deep green velvet and brass.",
    bar: "#0f6a4b", bar2: "#094533", bg: "#07130f", card: "#16302a", ink: "#f3efdf", accent: "#0d8259", star: "#e8c468", strip: "bulbs",
  },
];

const BY_ID = new Map(THEMES.map((t) => [t.id, t]));

// Anything that isn't a known look (old saves, tampered storage) becomes the classic one.
export const cleanTheme = (id) => (typeof id === "string" && BY_ID.has(id) ? id : DEFAULT_THEME);
export const themeById = (id) => BY_ID.get(cleanTheme(id));

// The look after this one, for the arrow keys in the picker. step is +1 or -1; it wraps round.
export function nextTheme(id, step = 1) {
  const i = THEMES.findIndex((t) => t.id === cleanTheme(id));
  return THEMES[(i + (step < 0 ? -1 : 1) + THEMES.length) % THEMES.length].id;
}
