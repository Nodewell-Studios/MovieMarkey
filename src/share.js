// What a browser tab and a pasted link show for MovieMarkey: the tab icon, and the
// card (picture, name, one line) that iMessage, Discord, X and the rest draw.
// Also what a phone needs to put MovieMarkey on its home screen like an app.
// build.mjs puts these tags into the website's <head> (v2 only; the Claude artifact
// has no address to share). The pictures live in site/ and are drawn by
// scripts/share-art.mjs.

// The site's public address. Chat apps fetch the preview picture from their own
// servers, so that ONE link must be a full address; a relative path shows a blank card.
// If the address ever changes again, change this line and nothing else here.
export const SITE_URL = "https://moviemarkey.com/";

export const SHARE = {
  title: "MovieMarkey",
  // The same pitch as the sign-in screen.
  description: "Track what you've watched, mark what you want to see, and swap picks with friends.",
  // The same pitch as printed on the preview picture, one beat per line.
  cardLines: ["Track what you've watched.", "Mark what you want to see.", "Swap picks with friends."],
  imageAlt: "Markey, a smiling red bookmark, beside the name MovieMarkey on a dark cinema background",
};

// The tab icon. Relative paths, so it works at any address the site is served from.
export const ICON_TAGS = `<link rel="icon" href="favicon.svg" type="image/svg+xml">
<link rel="icon" href="favicon.png" type="image/png" sizes="48x48">
<link rel="apple-touch-icon" href="apple-touch-icon.png">`;

// "Add to Home Screen": MovieMarkey on a phone's home screen with Markey as its icon,
// opening full screen like an app. The phone reads the name, colours and icons from
// site/manifest.webmanifest, which this tag points at. Every path in that file is
// relative too, so it works at moviemarkey.com and at the old github.io address alike.
//
// If you do this: start a path in the manifest with "/" (say "/icon-192.png")
// Then this happens: at the github.io address the phone looks one folder too high,
// finds no icon, and the installed app opens a "page not found".
//
// There is no service worker (the piece that makes a site work offline), on purpose.
// If you do this: add one that saves the page on the phone
// Then this happens: people can keep seeing an old MovieMarkey after a new one is published.
export const INSTALL_TAG = `<link rel="manifest" href="manifest.webmanifest">`;

// The colour of the phone's bar above the page (clock, battery). It is the red at the
// very top of the header (--red in styles/base.css), so the two read as one marquee.
// The manifest carries the same colour; tests/install.test.js checks all three agree.
export const THEME_COLOR = "#de2a35";

// A head start on the two other places the page talks to: the database (your movies) and
// TMDB's picture server (posters). "preconnect" opens the line while the page is still
// being read, so the first poster and your saved movies arrive a little sooner.
import { SUPABASE_URL } from "./v2/config.js";
export const SPEED_TAGS = `<link rel="preconnect" href="${SUPABASE_URL}" crossorigin>
<link rel="preconnect" href="https://image.tmdb.org">`;

const attr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

export function shareTags() {
  const image = `${SITE_URL}og.png`;
  return `${ICON_TAGS}
${INSTALL_TAG}
<meta name="theme-color" content="${THEME_COLOR}">
<meta name="description" content="${attr(SHARE.description)}">
<link rel="canonical" href="${SITE_URL}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${attr(SHARE.title)}">
<meta property="og:title" content="${attr(SHARE.title)}">
<meta property="og:description" content="${attr(SHARE.description)}">
<meta property="og:url" content="${SITE_URL}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${attr(SHARE.imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${attr(SHARE.title)}">
<meta name="twitter:description" content="${attr(SHARE.description)}">
<meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${attr(SHARE.imageAlt)}">
${SPEED_TAGS}`;
}
