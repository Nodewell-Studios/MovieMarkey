// How much of src the tests really run, the screens included (STANDARDS.md Tests 8).
//
//   node scripts/src-coverage.mjs <the same words you'd give "node">   run the tests, then count
//   node scripts/src-coverage.mjs --count-only                         count the last run again
//
// Why Node's own coverage report isn't enough: 43 test files open the whole built page in
// jsdom. That page runs the PACKED code (dist/v2/assets/app.<fingerprint>.js), so Node's report
// gives src/ui no credit for any of it. This script reads the raw record V8 keeps
// (NODE_V8_COVERAGE) and uses the map the build writes (.cache/coverage/app.js.map) to walk
// from the packed code back to the line in src.
//
// A line counts when it holds code (not a comment, not a blank). It is "run" when any test ran
// it, either from the file itself (a test imported it) or from the packed code (a page test).
// Code that no file uses is left out of the packed code by esbuild; the second map
// (app-whole.js.map) still lists it, so it shows up here as not run.
//
// The gate (tests/coverage-known.json): the whole of src must stay at or above "overallMin",
// and a file under 70% must be listed there and stay at or above its listed number.
//
// If you do this: raise a file to 73% or more and leave it in coverage-known.json
// Then this happens: the run fails and tells you to take it off the list. The list only shrinks.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const FILE_MIN = 70;
// A page test's timers don't fire the same on every machine, so a file's number moves a point
// or so from run to run. A listed file is told to leave the list only once it is clearly over.
const LEAVE_MARGIN = 3;

// --- reading a source map ------------------------------------------------------------------
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
// Every spot the map knows: [line in the packed code, column there, which source, line in it].
export function spots(map) {
  const out = [];
  let src = 0, line = 0, genLine = 0;
  for (const row of map.mappings.split(";")) {
    let col = 0;
    for (const part of row ? row.split(",") : []) {
      const nums = [];
      let value = 0, shift = 0;
      for (const ch of part) {
        const digit = B64.indexOf(ch);
        value += (digit & 31) << shift;
        if (digit & 32) { shift += 5; continue; }
        nums.push(value & 1 ? -(value >> 1) : value >> 1);
        value = 0; shift = 0;
      }
      col += nums[0];
      if (nums.length < 4) continue;
      src += nums[1]; line += nums[2];
      out.push([genLine, col, src, line]);
    }
    genLine++;
  }
  return out;
}

// Where each line of a text starts, so "line 3, column 10" becomes one number.
function lineStarts(text) {
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

// The stretches V8 says never ran: [start, end) positions in one script.
const neverRan = (script) => script.functions.flatMap((fn) => fn.ranges.filter((r) => r.count === 0).map((r) => [r.startOffset, r.endOffset]));

// --- which lines hold code -----------------------------------------------------------------
// For a file that isn't in the packed code: pack it alone and see which lines the map names.
function codeLinesAlone(text) {
  const { map } = transformSync(text, { minify: true, sourcemap: "external", sourcefile: "x.js", format: "esm" });
  return new Set(spots(JSON.parse(map)).map((s) => s[3]));
}

function srcFiles(dir = join(ROOT, "src"), out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (relative(ROOT, path) !== join("src", "data")) srcFiles(path, out); }
    else if (name.endsWith(".js")) out.push(relative(ROOT, path).split("\\").join("/"));
  }
  return out;
}

// --- the count ------------------------------------------------------------------------------
// v8Dir: the folder of raw records. packed: { url, text, map, wholeMap } or null (no page code).
export function count(v8Dir, packed, files = srcFiles(), root = ROOT) {
  const code = new Map(files.map((f) => [f, new Set()])); // file -> lines that hold code
  const ran = new Map(files.map((f) => [f, new Set()])); //  file -> lines a test ran
  let packedSpots = [], offsets = [];
  if (packed) {
    for (const [, , src, line] of spots(packed.wholeMap)) code.get(packed.wholeMap.sources[src])?.add(line);
    const starts = lineStarts(packed.text);
    packedSpots = spots(packed.map).filter((s) => code.has(packed.map.sources[s[2]]));
    for (const s of packedSpots) code.get(packed.map.sources[s[2]]).add(s[3]);
    offsets = packedSpots.map((s) => starts[s[0]] + s[1]);
  }
  const texts = new Map();
  for (const f of files) {
    texts.set(f, readFileSync(join(root, f), "utf8"));
    if (code.get(f).size === 0) code.set(f, codeLinesAlone(texts.get(f)));
  }
  const firstAtOrAfter = (n) => { let lo = 0, hi = offsets.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid] < n) lo = mid + 1; else hi = mid; } return lo; };
  const urls = new Map(files.map((f) => [pathToFileURL(join(root, f)).href, f]));

  for (const name of readdirSync(v8Dir).filter((n) => n.endsWith(".json"))) {
    for (const script of JSON.parse(readFileSync(join(v8Dir, name), "utf8")).result) {
      if (packed && script.url === packed.url) {
        // A page test ran the packed code: every spot outside a never-ran stretch was run.
        const dead = new Uint8Array(packedSpots.length);
        for (const [from, to] of neverRan(script)) dead.fill(1, firstAtOrAfter(from), firstAtOrAfter(to));
        packedSpots.forEach((s, i) => { if (!dead[i]) ran.get(packed.map.sources[s[2]]).add(s[3]); });
      } else if (urls.has(script.url)) {
        // A test imported the file itself: a line was run unless it sits wholly in a never-ran stretch.
        const f = urls.get(script.url), starts = lineStarts(texts.get(f)), gaps = neverRan(script);
        for (const line of code.get(f)) {
          const from = starts[line], to = (starts[line + 1] ?? texts.get(f).length + 1) - 1;
          if (!gaps.some(([a, b]) => a <= from && b >= to)) ran.get(f).add(line);
        }
      }
    }
  }
  const rows = files.map((f) => {
    const lines = [...code.get(f)].sort((a, b) => a - b), missed = lines.filter((l) => !ran.get(f).has(l)).map((l) => l + 1);
    return { file: f, lines: lines.length, run: lines.length - missed.length, pct: lines.length ? (100 * (lines.length - missed.length)) / lines.length : 100, missed };
  });
  const lines = rows.reduce((n, r) => n + r.lines, 0), run = rows.reduce((n, r) => n + r.run, 0);
  return { rows, lines, run, pct: lines ? (100 * run) / lines : 100 };
}

// What breaks the gate: [] when all is well. known = { overallMin, under70: { file: floor } }.
export function problems(result, known) {
  const out = [];
  if (result.pct < known.overallMin) out.push(`all of src is at ${result.pct.toFixed(1)}%, under the floor of ${known.overallMin}%`);
  for (const r of result.rows) {
    const floor = known.under70[r.file];
    if (r.pct < FILE_MIN && floor === undefined) out.push(`${r.file} is at ${r.pct.toFixed(1)}%, under ${FILE_MIN}% (add tests for it)`);
    else if (r.pct < FILE_MIN && r.pct < floor) out.push(`${r.file} fell to ${r.pct.toFixed(1)}%, under its listed ${floor}%`);
    else if (r.pct >= FILE_MIN + LEAVE_MARGIN && floor !== undefined) out.push(`${r.file} is at ${r.pct.toFixed(1)}% now: take it off the list in tests/coverage-known.json`);
  }
  for (const f of Object.keys(known.under70)) if (!result.rows.some((r) => r.file === f)) out.push(`${f} is listed in tests/coverage-known.json but is gone`);
  return out;
}

function packedCode() {
  const dir = join(ROOT, "dist/v2/assets"), name = readdirSync(dir).find((n) => /^app\.[0-9a-f]+\.js$/.test(n));
  const map = (n) => JSON.parse(readFileSync(join(ROOT, ".cache/coverage", n), "utf8"));
  return { url: pathToFileURL(join(dir, name)).href, text: readFileSync(join(dir, name), "utf8"), map: map("app.js.map"), wholeMap: map("app-whole.js.map") };
}

function main(args) {
  const v8Dir = join(ROOT, ".cache/coverage/v8");
  let failed = 0;
  if (!args.includes("--count-only")) {
    rmSync(v8Dir, { recursive: true, force: true });
    mkdirSync(v8Dir, { recursive: true });
    failed = spawnSync(process.execPath, args, { stdio: "inherit", cwd: ROOT, env: { ...process.env, NODE_V8_COVERAGE: v8Dir } }).status ?? 1;
  }
  const result = count(v8Dir, packedCode());
  writeFileSync(join(ROOT, ".cache/coverage/src-coverage.json"), JSON.stringify(result, null, 1));
  const folders = new Map();
  for (const r of result.rows) {
    const key = r.file.split("/").slice(0, 2).join("/").replace(/\/[^/]+\.js$/, ""), sum = folders.get(key) ?? { lines: 0, run: 0 };
    folders.set(key, { lines: sum.lines + r.lines, run: sum.run + r.run });
  }
  console.log("\nHow much of src the tests ran (lines that hold code; page tests count):");
  for (const [key, sum] of folders) console.log(`  ${key.padEnd(14)} ${((100 * sum.run) / sum.lines).toFixed(1).padStart(5)}%  of ${sum.lines} lines`);
  console.log(`  ${"all of src".padEnd(14)} ${result.pct.toFixed(1).padStart(5)}%  of ${result.lines} lines`);
  const low = result.rows.filter((r) => r.pct < FILE_MIN).sort((a, b) => a.pct - b.pct);
  if (low.length) console.log(`\nFiles under ${FILE_MIN}%:\n` + low.map((r) => `  ${r.pct.toFixed(1).padStart(5)}%  ${r.file}`).join("\n"));
  const found = problems(result, JSON.parse(readFileSync(join(ROOT, "tests/coverage-known.json"), "utf8")));
  if (found.length) console.error("\nCoverage gate (Tests 8):\n" + found.map((p) => `  - ${p}`).join("\n"));
  process.exit(failed || (found.length ? 1 : 0));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
