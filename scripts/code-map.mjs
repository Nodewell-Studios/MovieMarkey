// Writes docs/code-map.md: every code file under src/ with the first sentence of its own top
// comment, grouped by folder. `npm run code-map` rewrites it; tests/code-map.test.js fails
// when it's out of date, so the map can't drift from the code the way the README's did.
//
// If you do this: add a file with no comment at the top
// Then this happens: the map says "(no description yet)" next to it. Write one line saying
// what the file is for, then run `npm run code-map`.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SKIP = /^src\/data\/waves\//; // one file per movie wave: described once, in src/data
// Page shells start with a doctype, not a comment, so their line is written here.
const PAGES = {
  "src/index.html": "The website's page shell: header, tabs and the empty spots the app fills (build.mjs adds the styles, code and fonts).",
  "src/public/u.html": "The public profile page's shell (moviemarkey.com/u.html#handle): build.mjs adds its own small styles and code.",
};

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
  let out = "# Code map\n\nEvery code file under `src/`, with the first sentence of its own top comment. Made by\n`npm run code-map` (scripts/code-map.mjs); `tests/code-map.test.js` fails when it's out of date.\nThe movie waves in `src/data/waves/` are left out.\n";
  let folder = "";
  for (const f of files) {
    const dir = f.slice(0, f.lastIndexOf("/"));
    if (dir !== folder) { out += `\n## ${dir}/\n\n`; folder = dir; }
    out += `- \`${f.slice(dir.length + 1)}\`: ${(PAGES[f] || firstLine(readFileSync(join(ROOT, f), "utf8"))).replace(/`/g, "'")}\n`;
  }
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  writeFileSync(join(ROOT, "docs/code-map.md"), codeMap());
  console.log("Wrote docs/code-map.md");
}
