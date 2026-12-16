// Writes docs/code-map.md: every code file under src/ with the first sentence of its own top
// comment, grouped by folder. `npm run code-map` rewrites it; tests/checks/code-map.test.js fails
// when it's out of date, so the map can't drift from the code the way the README's did.
// At the end it lists the features spread over many files (FEATURES below), which a test file
// may be named after.
//
// If you do this: add a file with no comment at the top
// Then this happens: the map says "(no description yet)" next to it. Write one line saying
// what the file is for, then run `npm run code-map`.
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SKIP = /^src\/data\/waves\//; // one file per movie wave: described once, in src/data
// Page shells start with a doctype, not a comment, so their line is written here.
const PAGES = {
  "src/index.html": "The website's page shell: header, tabs and the empty spots the app fills (build.mjs adds the styles, code and fonts).",
  "src/public/u.html": "The public profile page's shell (moviemarkey.com/u.html#handle): build.mjs adds its own small styles and code.",
};

// Features spread over many files, so no one file name says where they are. A test file may be
// named after one of these (STANDARDS Tests 4): `name` is the word or words in the test's name.
//
// If you do this: list a file here that doesn't exist (or later moves)
// Then this happens: `npm run code-map` stops with the missing file's name, so the map never
// sends anyone to a file that isn't there.
export const FEATURES = [
  { name: "a11y", what: "Accessibility: MovieMarkey works by keyboard and screen reader, with strong colour contrast (STANDARDS 6).",
    files: ["src/ui/settings/panel-focus.js", "src/styles/base.css"] },
  { name: "blank-canvas", what: "\"Blank canvas?\": skip Home's quick start for good, after a confirm.", files: ["src/ui/taste-actions.js", "src/ui/views/home.js"] },
  { name: "empty-states", what: "One look for empty spots and pages that can't show, and the first-moment toasts.", files: ["src/ui/dom.js", "src/logic/first-moments.js"] },
  { name: "for-you", what: "For You: the picks made for you from your ratings and your friends' (never AI).", files: ["src/logic/for-you/recommend.js", "src/logic/for-you/recommend-facts.js"] },
  { name: "install", what: "Add to Home Screen: MovieMarkey installs on a phone like an app.", files: ["src/share.js", "site/manifest.webmanifest", "site/sw.js"] },
  { name: "more-like-this", what: "The \"More like this\" row inside a movie's page.", files: ["src/logic/for-you/rows.js", "src/ui/movie-page/sheet-later.js"] },
  { name: "movie-page", what: "A movie's page, the sheet that opens when you tap a poster.", files: ["src/ui/movie-page/sheet.js", "src/ui/movie-page/sheet-events.js", "src/styles/sheet.css"] },
  { name: "onboarding", what: "A brand new person's first picks, from the quick start.", files: ["src/data/quick-start.js", "src/logic/for-you/recommend.js"] },
  { name: "one-red", what: "One red button per screen: red means the main thing to do there.", files: ["src/styles/components.css"] },
  { name: "phone", what: "Phones: Back closes a movie, nothing is wider than the screen, and only a pinch zooms.", files: ["src/ui/closing.js", "src/ui/app/chrome.js"] },
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(join(ROOT, dir)).sort()) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel));
    else if (/\.(js|mjs|css|html)$/.test(name) && !SKIP.test(rel)) out.push(rel);
  }
  return out;
}

// The first sentence of the file's opening comment (// lines, /* */ or <!-- -->).
export function firstLine(text) {
  const lines = text.split("\n");
  const words = [];
  let inBlock = false; // inside a /* ... */ comment, where a line needn't start with a marker
  for (const raw of lines) {
    const l = raw.trim();
    if (!words.length && !l) continue;
    const m = l.match(/^(?:\/\/+|\/\*+|\*+|<!--)\s?(.*?)(?:\*\/|-->)?$/) || (inBlock && l.match(/^()(.*?)(?:\*\/)?$/));
    const said = m && (m[2] ?? m[1]);
    if (!m || !said?.trim()) break;
    if (l.startsWith("/*")) inBlock = true;
    words.push(said.trim());
    if (/\*\/$|-->$/.test(l) || /[.!?](\s|$)/.test(said)) break;
  }
  const all = words.join(" ").replace(/\s+/g, " ");
  const end = all.search(/[.!?](\s|$)/);
  const one = (end > 0 ? all.slice(0, end + 1) : all).trim();
  return one.length > 180 ? `${one.slice(0, 177).replace(/\s+\S*$/, "")}...` : one || "(no description yet)";
}

export function codeMap() {
  const dirOf = (f) => f.slice(0, f.lastIndexOf("/"));
  const files = walk("src").sort((a, b) => dirOf(a).localeCompare(dirOf(b)) || a.localeCompare(b));
  let out = "# Code map\n\nEvery code file under `src/`, with the first sentence of its own top comment. Made by\n"
    + "`npm run code-map` (scripts/code-map.mjs); `tests/checks/code-map.test.js` fails when it's out of date.\nThe movie waves in `src/data/waves/` are left out.\n";
  let folder = "";
  for (const f of files) {
    const dir = f.slice(0, f.lastIndexOf("/"));
    if (dir !== folder) { out += `\n## ${dir}/\n\n`; folder = dir; }
    out += `- \`${f.slice(dir.length + 1)}\`: ${(PAGES[f] || firstLine(readFileSync(join(ROOT, f), "utf8"))).replace(/`/g, "'")}\n`;
  }
  out += "\n## Features spread over many files\n\nA test file named after one of these checks it (STANDARDS Tests 4).\n\n";
  for (const { name, what, files: where } of FEATURES) {
    const gone = where.filter((f) => !existsSync(join(ROOT, f)));
    if (gone.length) throw new Error(`FEATURES in scripts/code-map.mjs names files that don't exist: ${gone.join(", ")}`);
    out += `- \`${name}\`: ${what} In ${where.map((f) => `\`${f}\``).join(", ")}.\n`;
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  writeFileSync(join(ROOT, "docs/code-map.md"), codeMap());
  console.log("Wrote docs/code-map.md");
}
