// How much of src the tests really run, the screens included (STANDARDS.md Tests 8).
//
//   node scripts/src-coverage.mjs <the same words you'd give "node">   run the tests, count, gate
//   node scripts/src-coverage.mjs --shard-out <file> <words for node>  run one shard, save its count
//   node scripts/src-coverage.mjs --merge <folder>                     add up the shards' counts, gate
//   node scripts/src-coverage.mjs --count-only                         count the last run again
//
// On GitHub (test.yml) the suite is dealt over 4 machines (`--test-shard`). Each machine saves a
// small count (which lines of src its tests ran, and V8's block records for the folders Node's
// own gate covers); the gate job adds the 4 counts up. No single machine can gate: it ran only a
// quarter of the tests.
//
// Why Node's own coverage report isn't enough: 43 test files open the whole built page in
// jsdom. That page runs the PACKED code (dist/site/assets/app.<fingerprint>.js), so Node's report
// gives src/ui no credit for any of it. This script reads the raw record V8 keeps
// (NODE_V8_COVERAGE) and uses the map the build writes (.cache/coverage/app.js.map) to walk
// from the packed code back to the line in src.
//
// A line counts when it holds code (not a comment, not a blank). It is "run" when any test ran
// it, either from the file itself (a test imported it) or from the packed code (a page test).
// Code that no file uses is left out of the packed code by esbuild; the second map
// (app-whole.js.map) still lists it, so it shows up here as not run.
//
// Two gates. Tests 8 (tests/coverage-known.json): the whole of src must stay at or above
// "overallMin", and a file under 70% must be listed there and stay at or above its listed number.
// Tests 7: src/logic, src/store and src/shared at 95% of lines, 85% of branches and 90% of functions,
// counted the way Node's own coverage table counts them (its method is copied below, so the
// numbers match what `--test-coverage-lines` used to check before the suite was split).
//
// If you do this: raise a file to 73% or more and leave it in coverage-known.json
// Then this happens: the run fails and tells you to take it off the list. The list only shrinks.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// esbuild is only needed to find the code lines of a file the packed code leaves out. The gate
// job on GitHub adds up the shards' counts without installing anything, so it may be missing.
const esbuild = await import("esbuild").catch(() => null);

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const FILE_MIN = 70;
// A page test's timers don't fire the same on every machine, so a file's number moves a point
// or so from run to run. A listed file is told to leave the list only once it is clearly over.
const LEAVE_MARGIN = 3;
// Tests 7: Node's own gate, for these folders only: these for the folders together, and no file
// under NODE_FILE_MIN of its lines.
//
// If you do this: leave a file in these folders to be run only by tests of other files (store.js
// loads src/store/movie-info.js) and by the page tests
// Then this happens: Node counts only what tests that import it ran (page tests run the packed
// copy), so it can sit under 80% and fail the gate. Give it a test of its own, like
// tests/store/movie-info.test.js.
export const NODE_GATE = { lines: 95, branches: 85, functions: 90 };
export const NODE_FILE_MIN = 80;
export const NODE_FOLDERS = ["src/logic/", "src/store/", "src/shared/"];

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
  if (!esbuild) throw new Error("npm ci first: esbuild is needed to count a file the packed code leaves out");
  const { map } = esbuild.transformSync(text, { minify: true, sourcemap: "external", sourcefile: "x.js", format: "esm" });
  return new Set(spots(JSON.parse(map)).map((s) => s[3]));
}

// Every .js file under src except the movie data, as "src/..." paths. root: a copy of the repo
// (the mutation check works in one) or this one.
export function srcFiles(root = ROOT, dir = join(root, "src"), out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (relative(root, path) !== join("src", "data")) srcFiles(root, path, out); }
    else if (name.endsWith(".js")) out.push(relative(root, path).split("\\").join("/"));
  }
  return out;
}

// --- the count ------------------------------------------------------------------------------
// v8Dir: the folder of raw records. packed: { url, text, map, wholeMap } or null (no page code).
export function count(v8Dir, packed, files = srcFiles(), root = ROOT) {
  const { code, ran } = lineSets(v8Dir, packed, files, root);
  return rowsFrom(files, code, ran);
}

// Which lines of each file hold code, and which of them a test ran: { code, ran }, file -> Set.
export function lineSets(v8Dir, packed, files = srcFiles(), root = ROOT) {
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
      } else if (urls.has(script.url.replace(/[?#].*$/, ""))) {
        // A test imported the file itself: a line was run unless it sits wholly in a never-ran stretch.
        // A test that wants a fresh copy imports "file.js?something"; that copy counts for file.js.
        const f = urls.get(script.url.replace(/[?#].*$/, "")), starts = lineStarts(texts.get(f)), gaps = neverRan(script);
        for (const line of code.get(f)) {
          const from = starts[line], to = (starts[line + 1] ?? texts.get(f).length + 1) - 1;
          if (!gaps.some(([a, b]) => a <= from && b >= to)) ran.get(f).add(line);
        }
      }
    }
  }
  return { code, ran };
}

// The table: one row per file, and the whole of src.
export function rowsFrom(files, code, ran) {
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

// --- Tests 7: Node's own way of counting, for src/logic, src/store and src/shared ---------------
// Copied from Node 22's lib/internal/test_runner/coverage.js (mergeCoverage, getLines,
// mapRangeToLines and summary), so the gate measures what `--test-coverage-lines=95` measured.
//
// The records are added up in a different order than Node's single run adds them (file by file
// on each machine, then machine by machine), so a total can differ from Node's own table by a few
// hundredths of a point (checked Dec 14: 97.62 / 89.15 / 92.89 here, 97.62 / 89.13 / 92.89 Node's).
//
// If you do this: "tidy" these functions into a different way of counting
// Then this happens: the 95/85/90 numbers stop meaning what they meant, and the gate moves.
const kIgnoreRegex = /\/\* node:coverage ignore next (?<count>\d+ )?\*\//;
const kStatusRegex = /\/\* node:coverage (?<status>enable|disable) \*\//;

// The records of every test process, for the gated folders, merged the way Node merges them.
export function nodeBlocks(v8Dir, root = ROOT, folders = NODE_FOLDERS) {
  const merged = new Map();
  for (const name of readdirSync(v8Dir).filter((n) => n.endsWith(".json")).sort()) {
    const scripts = [];
    for (const { url, functions } of JSON.parse(readFileSync(join(v8Dir, name), "utf8")).result) {
      if (!url.startsWith("file:") || url.includes("/node_modules/")) continue;
      const file = relative(root, fileURLToPath(url)).split("\\").join("/");
      if (folders.some((f) => file.startsWith(f))) scripts.push({ url: file, functions });
    }
    mergeScripts(merged, scripts);
  }
  return [...merged.values()];
}

export function mergeScripts(merged, scripts) {
  for (const script of scripts) {
    const old = merged.get(script.url);
    if (old === undefined) merged.set(script.url, script);
    else mergeFunctions(old, script);
  }
  return merged;
}

function mergeFunctions(oldScript, newScript) {
  for (const newFn of newScript.functions) {
    const oldFn = oldScript.functions.find((fn) => fn.functionName === newFn.functionName
      && fn.ranges?.[0].startOffset === newFn.ranges?.[0].startOffset && fn.ranges?.[0].endOffset === newFn.ranges?.[0].endOffset);
    if (!oldFn) { oldScript.functions.push(newFn); continue; }
    if (!newFn.isBlockCoverage) continue;
    if (oldFn.isBlockCoverage) mergeRanges(oldFn, newFn);
    else { oldFn.isBlockCoverage = true; oldFn.ranges = newFn.ranges; }
  }
}

function mergeRanges(oldFn, newFn) {
  const same = (a, b) => a.startOffset === b.startOffset && a.endOffset === b.endOffset;
  const holds = (a, b) => a.startOffset <= b.startOffset && a.endOffset >= b.endOffset;
  const out = new Set(oldFn.ranges.filter((r) => r.count > 0));
  for (const newRange of newFn.ranges) {
    let exact = false;
    for (const oldRange of oldFn.ranges) {
      if (same(newRange, oldRange)) { oldRange.count += newRange.count; out.add(oldRange); exact = true; break; }
      if (oldRange.count === 0 && newRange.count === 0) {
        if (holds(oldRange, newRange)) out.add(newRange);
        else if (holds(newRange, oldRange)) out.add(oldRange);
      }
    }
    if (newRange.count > 0 && !exact) out.add(newRange);
  }
  oldFn.ranges = [...out];
}

// A file's lines as Node sees them: offsets, a count (an empty line starts at 1), ignore marks.
function sourceLines(text) {
  let ignoreCount = 0, enabled = true, offset = 0;
  return text.split(/(?<=\r?\n)/u).map((src, i) => {
    const newline = /\r?\n$/u.exec(src)?.[0].length ?? 0;
    const line = { line: i + 1, startOffset: offset, endOffset: offset + src.length - newline, ignore: false };
    line.count = line.startOffset === line.endOffset ? 1 : 0;
    offset += src.length;
    if (ignoreCount > 0) { ignoreCount--; line.ignore = true; } else if (!enabled) line.ignore = true;
    if (!line.ignore) {
      const match = kIgnoreRegex.exec(src);
      if (match !== null) ignoreCount = Number.parseInt(match.groups?.count ?? 1, 10);
    }
    const status = kStatusRegex.exec(src)?.groups?.status;
    if (status) { ignoreCount = 0; enabled = status === "enable"; }
    return line;
  });
}

function mapRangeToLines({ startOffset, endOffset, count: hits }, lines) {
  const mapped = [];
  let ignored = 0, start = 0, end = lines.length, mid;
  while (start <= end) {
    mid = Math.floor((start + end) / 2);
    let line = lines[mid];
    if (startOffset >= line?.startOffset && startOffset <= line?.endOffset) {
      while (endOffset > line?.startOffset) {
        if (startOffset <= line.startOffset && endOffset >= line.endOffset) line.count = hits;
        mapped.push(line);
        if (line.ignore) ignored++;
        mid++;
        line = lines[mid];
      }
      break;
    } else if (startOffset >= line?.endOffset) start = mid + 1;
    else end = mid - 1;
  }
  return { lines: mapped, ignored };
}

const pctOf = (covered, total) => (total === 0 ? 100 : (covered / total) * 100);

// { files: [{ file, lines, branches, functions } as percents], totals: same } for the merged records.
export function nodeSummary(scripts, root = ROOT) {
  const files = [];
  const sum = { lines: [0, 0], branches: [0, 0], functions: [0, 0] }; // [covered, total]
  for (const { url, functions } of [...scripts].sort((a, b) => a.url.localeCompare(b.url))) {
    let text;
    try { text = readFileSync(join(root, url), "utf8"); } catch { continue; }
    const lines = sourceLines(text);
    const n = { lines: [0, lines.length], branches: [0, 0], functions: [0, 0] };
    functions.forEach(({ isBlockCoverage, ranges }, j) => {
      const mapped = ranges.map((range) => mapRangeToLines(range, lines));
      const covered = (k) => ranges[k].count !== 0 || mapped[k].ignored === mapped[k].lines.length;
      if (isBlockCoverage) ranges.forEach((_, k) => { n.branches[1]++; if (covered(k)) n.branches[0]++; });
      if (j > 0 && ranges.length > 0) { n.functions[1]++; if (covered(0)) n.functions[0]++; }
    });
    n.lines[0] = lines.filter((l) => l.count > 0 || l.ignore).length;
    for (const k of Object.keys(sum)) { sum[k][0] += n[k][0]; sum[k][1] += n[k][1]; }
    files.push({ file: url, ...Object.fromEntries(Object.entries(n).map(([k, [c, t]]) => [k, pctOf(c, t)])) });
  }
  return { files, totals: Object.fromEntries(Object.entries(sum).map(([k, [c, t]]) => [k, pctOf(c, t)])) };
}

export function nodeProblems(summary, gate = NODE_GATE, fileMin = NODE_FILE_MIN) {
  const together = Object.entries(gate).filter(([k, min]) => summary.totals[k] < min)
    .map(([k, min]) => `${NODE_FOLDERS.join(", ")}: ${summary.totals[k].toFixed(2)}% ${k.replace(/s$/, "")} coverage does not meet the floor of ${min}%`);
  const low = summary.files.filter((f) => f.lines < fileMin)
    .map((f) => `${f.file} is at ${f.lines.toFixed(1)}% of its lines, under ${fileMin}% (add tests that import it)`);
  return [...together, ...low];
}

// --- shards: each machine's small count, and adding the counts up -----------------------------
// The packed page code and its two maps, as the last `npm run build` in root left them.
export function packedCode(root = ROOT) {
  const dir = join(root, "dist/site/assets"), name = readdirSync(dir).find((n) => /^app\.[0-9a-f]+\.js$/.test(n));
  const map = (n) => JSON.parse(readFileSync(join(root, ".cache/coverage", n), "utf8"));
  return { url: pathToFileURL(join(dir, name)).href, text: readFileSync(join(dir, name), "utf8"), map: map("app.js.map"), wholeMap: map("app-whole.js.map") };
}

// One machine's count: { build, code, ran, node }. Plain JSON, a few hundred KB.
export function shardCount(v8Dir, packed, files = srcFiles(), root = ROOT) {
  const { code, ran } = lineSets(v8Dir, packed, files, root);
  const plain = (m) => Object.fromEntries([...m].map(([f, set]) => [f, [...set].sort((a, b) => a - b)]));
  return { build: packed ? createHash("sha256").update(packed.text).digest("hex") : null, code: plain(code), ran: plain(ran), node: nodeBlocks(v8Dir, root) };
}

// The shards' counts added up: { result (the Tests 8 table), node (the Tests 7 summary) }.
// Every shard built the same code (the build is repeatable), so their code lines must match.
export function addUp(shards, root = ROOT) {
  const [first] = shards;
  for (const s of shards) {
    if (s.build !== first.build || JSON.stringify(s.code) !== JSON.stringify(first.code)) throw new Error("the shards built different code: their counts can't be added up");
  }
  const files = Object.keys(first.code);
  const code = new Map(files.map((f) => [f, new Set(first.code[f])]));
  const ran = new Map(files.map((f) => [f, new Set(shards.flatMap((s) => s.ran[f] ?? []))]));
  const merged = new Map();
  for (const s of shards) mergeScripts(merged, s.node);
  return { result: rowsFrom(files, code, ran), node: nodeSummary([...merged.values()], root) };
}

// Prints both tables and returns the list of gate problems.
function report({ result, node }) {
  mkdirSync(join(ROOT, ".cache/coverage"), { recursive: true });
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
  const t = node.totals;
  console.log(`\n${NODE_FOLDERS.join(", ")} counted Node's way: ${t.lines.toFixed(2)}% of lines, ${t.branches.toFixed(2)}% of branches, ${t.functions.toFixed(2)}% of functions`);
  const lowest = [...node.files].sort((a, b) => a.lines - b.lines)[0];
  if (lowest) console.log(`  lowest file: ${lowest.file}, ${lowest.lines.toFixed(1)}% of its lines (the floor is ${NODE_FILE_MIN}%)`);
  const found = [
    ...problems(result, JSON.parse(readFileSync(join(ROOT, "tests/coverage-known.json"), "utf8"))).map((p) => `Tests 8: ${p}`),
    ...nodeProblems(node).map((p) => `Tests 7: ${p}`),
  ];
  if (found.length) console.error("\nCoverage gate:\n" + found.map((p) => `  - ${p}`).join("\n"));
  return found;
}

function main(args) {
  const take = (flag) => { const i = args.indexOf(flag); return i === -1 ? null : args.splice(i, 2)[1]; };
  const mergeDir = take("--merge"), shardOut = take("--shard-out");
  if (mergeDir) {
    const shards = readdirSync(mergeDir).filter((n) => n.endsWith(".json")).sort().map((n) => JSON.parse(readFileSync(join(mergeDir, n), "utf8")));
    if (!shards.length) { console.error(`no shard counts in ${mergeDir}`); process.exit(1); }
    console.log(`Adding up ${shards.length} shard counts.`);
    process.exit(report(addUp(shards)).length ? 1 : 0);
  }
  const v8Dir = join(ROOT, ".cache/coverage/v8");
  let failed = 0;
  if (!args.includes("--count-only")) {
    rmSync(v8Dir, { recursive: true, force: true });
    mkdirSync(v8Dir, { recursive: true });
    failed = spawnSync(process.execPath, args, { stdio: "inherit", cwd: ROOT, env: { ...process.env, NODE_V8_COVERAGE: v8Dir } }).status ?? 1;
  }
  const counted = shardCount(v8Dir, packedCode());
  if (shardOut) {
    mkdirSync(dirname(resolve(shardOut)), { recursive: true });
    writeFileSync(shardOut, JSON.stringify(counted));
    console.log(`Saved this shard's count to ${shardOut} (the gate job adds the shards up).`);
    process.exit(failed);
  }
  const found = report(addUp([counted])); // printed even when a test failed
  process.exit(failed || (found.length ? 1 : 0));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
