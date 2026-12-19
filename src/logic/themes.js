// The looks you can pick in Settings. The colours themselves live in styles/themes.css;
// this file is the list: each look's id, its name and its words. Pure data, tested in
// tests/app/themes.test.js.
//
// If you do this: add a look here but not in styles/themes.css (or the other way round)
// Then this happens: the picker shows a card that changes nothing. A test catches it.
//
// "marquee" is the classic MovieMarkey look and the default. It has NO page rules in
// themes.css on purpose (only its small card in the picker is named there): picking it
// removes the theme from the page, so the classic look can never be changed by a mistake
// in a theme.

import { STATUS_BAR } from "../data/palette.js";

export const DEFAULT_THEME = "marquee";

// The colours themselves are in styles/themes.css (the picker's small previews are painted
// there too, from each card's data-skin). bar: the colour phones tint their status bar
// with (data/palette.js). strip: what runs along the bottom of the header in the preview
// ("bulbs", "line", "film" or "glow").
export const THEMES = [
  { id: "marquee", name: "Marquee", blurb: "The classic. A cinema at night, red marquee and gold bulbs.", strip: "bulbs" },
  { id: "midnight", name: "Midnight", blurb: "Pure black, one bold red. Lights off, movie on.", strip: "line" },
  {
    id: "noir", name: "Noir", blurb: "Black and white, like an old detective film. Posters get their colour back when you point at them.",
    strip: "film",
  },
  { id: "neon", name: "Neon", blurb: "An 80s arcade after dark. Hot pink, electric blue, deep purple.", strip: "glow" },
  { id: "emerald", name: "Emerald City", blurb: "A grand old picture palace. Deep green velvet and brass.", strip: "bulbs" },
].map((t) => ({ ...t, bar: STATUS_BAR[t.id] }));

const BY_ID = new Map(THEMES.map((t) => [t.id, t]));

// Anything that isn't a known look (old saves, tampered storage) becomes the classic one.
export const cleanTheme = (id) => (typeof id === "string" && BY_ID.has(id) ? id : DEFAULT_THEME);
export const themeById = (id) => BY_ID.get(cleanTheme(id));

// The look after this one, for the arrow keys in the picker. step is +1 or -1; it wraps round.
export function nextTheme(id, step = 1) {
  const i = THEMES.findIndex((t) => t.id === cleanTheme(id));
  return THEMES[(i + (step < 0 ? -1 : 1) + THEMES.length) % THEMES.length].id;
}
