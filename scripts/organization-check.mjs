// Organization checks (STANDARDS 11 and 12): is the repo easy to find your way around, and is the
// code split up cleanly? Each function takes plain lists and texts and returns what breaks a
// rule, so tests/checks/organization-check.test.js can feed it small made-up repos, and
// tests/checks/standards.test.js runs it on the real one with its KNOWN_GAPS ratchet.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, posix } from "node:path";

// The layers of src, lowest first. A file may import its own layer or a lower one, never a higher
// one, so the low layers can be tested without a screen or a database. shared is the code the website
// shares with the server functions (TMDB, rate limits, two-step).
export const LAYERS = ["data", "logic", "shared", "store", "ui"];
export const RULES = { maxFilesPerFolder: 50, copiedLines: 6, copiedChars: 200 };
// Names that say when a thing was made instead of what it is.
const DATED = /(^|[-_.])(v\d+|old|temp|tmp|final|copy|backup|draft)([-_.]|$)/i;

// Every file under dir (a path from root), as "dir/sub/name".
export function walk(root, dir) {
  const out = [];
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) out.push(...walk(root, rel));
    else out.push(rel);
  }
  return out;
}

// The layer a src file belongs to ("src/ui/views/home.js" -> "ui"), or "" for an entry page or
// a file outside src (they may import anything).
export function layerOf(path) {
  const top = path.split("/")[1];
  return path.startsWith("src/") && LAYERS.includes(top) ? top : "";
}

// file -> the src files it imports, as paths from the repo root (only "./" and "../" imports).
export function importsOf(texts) {
  const out = {};
  const pattern = /(?:import|export)[^"'`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  for (const [file, text] of Object.entries(texts)) {
    const found = [...text.matchAll(pattern)].map((m) => m[1] || m[2]).filter((s) => s.startsWith("."));
    out[file] = found.map((s) => posix.normalize(posix.join(dirname(file), s)));
  }
  return out;
}

// Code organization 1: imports that point up the layers, counted per importing file.
export function layerBreaks(imports) {
  const out = {};
  for (const [file, targets] of Object.entries(imports)) {
    const from = LAYERS.indexOf(layerOf(file));
    if (from < 0) continue;
    for (const target of targets) if (LAYERS.indexOf(layerOf(target)) > from) out[file] = (out[file] || 0) + 1;
  }
  return out;
}

// Code organization 2: import loops, each as "a > b > a".
export function importLoops(imports) {
  const done = new Set(), path = [], loops = [];
  const visit = (file) => {
    done.add(file);
    path.push(file);
    for (const next of imports[file] || []) {
      const at = path.indexOf(next);
      if (at >= 0) loops.push([...path.slice(at), next].join(" > "));
      else if (!done.has(next) && imports[next]) visit(next);
    }
    path.pop();
  };
  for (const file of Object.keys(imports)) if (!done.has(file)) visit(file);
  return loops;
}

// Code organization 3: pairs of files that share a run of RULES.copiedLines code lines.
// Blank lines, comments, imports and lines of only brackets don't count, and a run must hold at
// least RULES.copiedChars characters, so a row of short lines like `break;` isn't "copied code".
//
// If you do this: count a run of closing brackets or imports as copied code
// Then this happens: every pair of files with the same imports is "copied", and the check is noise.
export function copiedBlocks(texts) {
  const firstSeen = new Map(), pairs = new Set();
  for (const [file, text] of Object.entries(texts)) {
    const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//") && !l.startsWith("*") && !l.startsWith("/*") && !l.startsWith("import ") && !/^[})\];,]+$/.test(l));
    for (let i = 0; i + RULES.copiedLines <= lines.length; i++) {
      const run = lines.slice(i, i + RULES.copiedLines).join("\n");
      if (run.length < RULES.copiedChars) continue;
      const other = firstSeen.get(run);
      if (other === undefined) firstSeen.set(run, file);
      else if (other !== file) pairs.add([other, file].sort().join(" + "));
    }
  }
  return [...pairs].sort();
}

// Code organization 4: src/logic decides and never touches the page, the device or the network.
// Returns the lines (outside comments) that do.
export function pageTouches(text) {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/\/\/.*$/, ""));
  return code.filter((l) => /\b(document|window|localStorage|sessionStorage|navigator)\s*\.|\bfetch\s*\(/.test(l)).length;
}

// Organization 2: files and folders named after a version, a draft or a copy. A folder is named
// once ("src/shared/"), not once for every file in it.
export function datedNames(paths) {
  const out = new Set();
  for (const p of paths) {
    const parts = p.split("/");
    const at = parts.findIndex((part) => DATED.test(part.replace(/\.[^.]+$/, "").replace(/\.test$/, "")));
    if (at >= 0) out.add(parts.slice(0, at + 1).join("/") + (at < parts.length - 1 ? "/" : ""));
  }
  return [...out].sort();
}

// Organization 3: folders holding more than RULES.maxFilesPerFolder files of their own.
export function crowdedFolders(paths) {
  const count = {};
  for (const p of paths) count[dirname(p)] = (count[dirname(p)] || 0) + 1;
  return Object.fromEntries(Object.entries(count).filter(([, n]) => n > RULES.maxFilesPerFolder));
}

// Organization 4: two files with the same name in the same src layer (ui/series/series-pieces.js and
// ui/views/series.js), as "layer/name". The same name in two layers is fine: that's one
// feature's logic and its screen.
export function sameLayerTwins(paths) {
  const seen = new Map(), twins = new Set();
  for (const p of paths.filter(layerOf)) {
    const key = `${layerOf(p)}/${p.split("/").at(-1)}`;
    if (seen.has(key) && seen.get(key) !== p) twins.add(key);
    seen.set(key, p);
  }
  return [...twins].sort();
}

// Reads every file in a list as { path: text }.
export const readAll = (root, paths) => Object.fromEntries(paths.map((p) => [p, readFileSync(join(root, p), "utf8")]));

// Organization 5: a feature is found by its name. Each name (a feature from the code map's list,
// or a feature folder in src such as "movie-page") needs a test file whose name holds it as whole
// words, the way Tests 4 reads names; the code map then names its code. Returns the names no test
// file is named after.
//
// If you do this: add a feature folder src/ui/watch-party/ with no watch-party test
// Then this happens: standards.test.js "Organization 5" names "watch-party".
export function unfoundFeatures(names, testFiles) {
  const words = testFiles.map((f) => f.split("/").pop().replace(/\.test\.js$/, "").split("-"));
  const holds = (w, want) => w.some((_, i) => want.every((part, k) => w[i + k] === part));
  return [...new Set(names)].filter((n) => !words.some((w) => holds(w, n.split("-")))).sort();
}
