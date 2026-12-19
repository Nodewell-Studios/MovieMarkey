// Every colour the CODE paints with, in one named list (STANDARDS 4.1). The style sheets keep
// theirs in styles/themes.css; this file is only for the places CSS can't reach: canvas
// drawings (the share card, confetti), colours sent outside the page (the phone's status
// bar, the QR code's black and white), and colours a person picks (genre, accent).
//
// If you do this: write "#e8343e" straight into a .js file anywhere else
// Then this happens: tests/checks/styles-looks.test.js (4.1) fails and names the file.
// Add a name here (or use one already here) and import it instead.
//
// If you do this: change a colour here
// Then this happens: every drawing that uses it changes too. Where a colour must match the
// style sheets (RED, GOLD, INK, MUTED match --red/--gold/--ink/--muted in themes.css) change both.
//
// Data layer: this file imports nothing, so logic/, ui/ and public/ may all use it.

// ---- Plain light and dark ---------------------------------------------------
export const WHITE = "#ffffff";
const BLACK = "#000000";
const CREAM = "#fff7e6";
const INK_DARK = "#1b0b10"; // dark words on gold, Markey's eyes and mouth outline

// ---- The classic Marquee look (the same values as themes.css :root) ---------
export const INK = "#fbeee4";
export const MUTED = "#d6bcc6";
export const GOLD = "#ffd23f";
export const RED = "#e8343e"; // the marquee header's bright top
export const RED_D = "#b01e35"; // its darker bottom
export const BUTTON_RED = "#de2a35"; // --red: buttons, and the phone's status bar on the classic look

// The colour each look tints the phone's status bar with (logic/themes.js, ui/settings/prefs.js).
export const STATUS_BAR = {
  marquee: RED, midnight: BLACK, noir: "#0c0c0d", neon: "#3a0f6b", emerald: "#0f6a4b",
};

// ---- Markey, the bookmark mascot (ui/dom.js markey(), the share card) --------
export const MARKEY = {
  body: RED, side: RED_D, band: GOLD, eye: INK_DARK, shine: WHITE,
  mouth: "#7a1020", edge: "#ff8a95", cheek: "#ff7a88", shadow: BLACK,
};

// ---- Genres: one colour each, the same everywhere (ui/dom.js genreColour) ----
export const GENRE_COLOURS = {
  Action: "#e8343e", Adventure: "#f07c1f", Animation: "#16a9c4", Biography: "#8a6fe0",
  Comedy: "#f2b705", Crime: "#5f7590", Documentary: "#6f9a58", Drama: "#a8395e",
  Family: "#2fb57a", Fantasy: "#8f4fd8", History: "#9c6b3f", Horror: "#9a1b30",
  Musical: "#f0569b", Mystery: "#3a5ea0", Romance: "#f0475e", "Sci-Fi": "#2164d4",
  Sport: "#1f9e5c", Thriller: "#45568c", War: "#767d3e", Western: "#b8652c",
};
export const GENRE_NONE = "#6b4a57"; // a genre with no colour of its own
export const GENRE_OTHER = "#7c6470"; // "Other" in the Stats charts: a quiet grey-pink that is nobody's genre colour

// Age ratings in the Stats charts, mildest (pale gold) to strongest (dark red).
export const AGE_COLOURS = {
  G: "#ffe9a3", PG: GOLD, "PG-13": "#f08a2e", R: RED, "NC-17": "#9a1b30", NR: GENRE_OTHER,
};

// ---- Profile accents: the eight a person can pick for their Taste page ------
// (Taste, a friend's Taste, the public profile and the share card all use this one list.)
export const ACCENT_COLOURS = {
  red: "#f2525e", gold: "#f5b83d", orange: "#ff8a3d", green: "#3ecf7a",
  teal: "#2bc4c4", blue: "#4f8cff", purple: "#9b6bff", pink: "#ff5fa2",
};

// ---- The movie page's own colours (logic/look.js) ---------------------------
export const LOOK_DARK_INK = "#160b10"; // dark words on a bright poster colour

// ---- The share card (ui/share-card/*.js) -------------------------------------
export const SHARE_CARD = {
  skyTop: "#1d0d16", skyBottom: "#0c0508", // the night-sky background
  strip: "#7d1224", bulb: "#ffe7a3", // the marquee's bulb strip
  name: CREAM, year: "#ffe3e6", // MovieMarkey's name, and the year beside it
  poster: "#1f1119", // behind a poster while it loads
  accent: "#e0313f", // when no accent was picked
};

// ---- QR codes (logic/qr.js): plain black squares on white, the way every camera reads best ----
export const QR = { light: "#fff", dark: "#000" };

// ---- Popcorn confetti (ui/confetti.js) ---------------------------------------
export const POPCORN = { butter: "#ffe08a", plain: "#fff8ea" };

// ---- Google's own "G" (ui/sign-in/signin-options.js): its brand colours, never themed ----
export const GOOGLE_G = { red: "#EA4335", blue: "#4285F4", yellow: "#FBBC05", green: "#34A853" };
