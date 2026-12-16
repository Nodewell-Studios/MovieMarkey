// The coverage counter (scripts/src-coverage.mjs) on a tiny pretend project: does it see which
// lines a page test ran inside packed code, which lines a plain import ran, and code that
// nothing uses? And does its gate only let the list of low files shrink?
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { buildSync } from "esbuild";
import { count, problems, shardCount, addUp, nodeBlocks, nodeSummary, nodeProblems } from "../../scripts/src-coverage.mjs";

const FILES = {
  // The page's code: uses one function of b.js, and nothing of c.js's spare().
  "src/a.js": 'import { used, unused } from "./b.js";\nimport { kept } from "./c.js";\ndocument.body.textContent = used(2) + kept();\nwindow.later = () => unused(3);\n',
  "src/b.js": 'export function used(n) {\n  return "n" + n;\n}\n\n// a comment line\nexport function unused(n) {\n  if (n > 2) {\n    return "big";\n  }\n  return "small";\n}\n',
  "src/c.js": 'export function kept() {\n  return "k";\n}\nexport function spare() {\n  return "nobody imports me";\n}\n',
  // Not in the page at all: a test imports it and calls one of its two functions.
  "src/d.js": 'export function called() {\n  return 1;\n}\nexport function notCalled() {\n  return 2;\n}\n',
  "src/e.js": 'export const never = () => "no test loads this file";\n',
};

function pretendProject() {
  const root = mkdtempSync(join(tmpdir(), "mm-cov-"));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "v8"));
  for (const [name, text] of Object.entries(FILES)) writeFileSync(join(root, name), text);
  const pack = (treeShaking) => buildSync({ absWorkingDir: root, entryPoints: ["src/a.js"], bundle: true, format: "iife", minify: true, write: false, sourcemap: "external", outfile: "app.js",
    treeShaking }).outputFiles;
  const out = pack(true);
  const text = out.find((f) => f.path.endsWith(".js")).text;
  const mapOf = (files) => JSON.parse(files.find((f) => f.path.endsWith(".map")).text);
  writeFileSync(join(root, "app.js"), text);
  const packed = { url: pathToFileURL(join(root, "app.js")).href, text, map: mapOf(out), wholeMap: mapOf(pack(false)) };
  // One "test run": the packed code inside a jsdom page (named by its last line, as
  // tests/built-page.js does), and d.js imported the plain way.
  const jsdom = pathToFileURL(createRequire(import.meta.url).resolve("jsdom")).href;
  const pageRun = `import { JSDOM } from ${JSON.stringify(jsdom)};
import { readFileSync } from "node:fs";
const js = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const dom = new JSDOM("<body><script>" + js + "\\n//# sourceURL=${packed.url}</script></body>", { runScripts: "dangerously" });
if (dom.window.document.body.textContent !== "n2k") throw new Error("the page code did not run");
`;
  const plainRun = 'import { called } from "./src/d.js";\ncalled();\n';
  // One process doing both (one machine), and the same two jobs as two processes in two
  // folders (two shards on two machines).
  const runInto = (dir, script, code) => {
    writeFileSync(join(root, script), code);
    mkdirSync(join(root, dir), { recursive: true });
    const run = spawnSync(process.execPath, [script], { cwd: root, env: { ...process.env, NODE_V8_COVERAGE: join(root, dir) }, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
  };
  runInto("v8", "run.mjs", plainRun + pageRun);
  runInto("v8-page", "page-only.mjs", pageRun);
  runInto("v8-plain", "plain-only.mjs", plainRun);
  return { root, packed };
}

const { root, packed } = pretendProject();
const result = count(join(root, "v8"), packed, Object.keys(FILES), root);
const row = (file) => result.rows.find((r) => r.file === file);

test("a page test's run of the packed code is walked back to the lines in src", () => {
  // Line 9 is a lone "}" that packing drops, so it isn't counted as code at all.
  assert.deepEqual(row("src/b.js").missed, [6, 7, 8, 10, 11], "unused() never ran: all of it is missed, used() is not");
  assert.equal(row("src/a.js").missed.length, 0);
});

test("a comment or a blank line is not counted as code", () => {
  const lines = readFileSync(join(root, "src/b.js"), "utf8").split("\n");
  assert.ok(row("src/b.js").lines < lines.length - 1, "the blank and the comment are left out");
});

test("code that nothing uses is shown as not run, though the packed code leaves it out", () => {
  assert.deepEqual(row("src/c.js").missed, [4, 5, 6], "spare() is dropped from the packed code, and no test ran it");
});

test("a file a test imports the plain way is counted from that run", () => {
  assert.deepEqual(row("src/d.js").missed, [5, 6], "notCalled()'s body is missed, called() is not");
});

test("a fresh copy a test imports with ?something counts for the file itself", () => {
  writeFileSync(join(root, "fresh.mjs"), 'const { notCalled } = await import("./src/d.js?fresh");\nnotCalled();\n');
  const run = spawnSync(process.execPath, ["fresh.mjs"], { cwd: root, env: { ...process.env, NODE_V8_COVERAGE: join(root, "v8-fresh") }, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const fresh = count(join(root, "v8-fresh"), null, Object.keys(FILES), root).rows.find((r) => r.file === "src/d.js");
  assert.deepEqual(fresh.missed, [2, 3], "the copy ran notCalled() only, so called()'s body is the missed part");
});

test("a file no test loads counts as 0%", () => {
  assert.equal(row("src/e.js").run, 0);
  assert.ok(row("src/e.js").lines > 0);
});

test("the gate: a low file must be listed, may not fall under its number, and leaves the list at 70%", () => {
  const made = (pct) => ({ pct: 80, rows: [{ file: "src/x.js", pct }] });
  assert.deepEqual(problems(made(90), { overallMin: 80, under70: {} }), []);
  assert.match(problems(made(50), { overallMin: 80, under70: {} })[0], /under 70%/);
  assert.deepEqual(problems(made(50), { overallMin: 80, under70: { "src/x.js": 50 } }), []);
  assert.match(problems(made(40), { overallMin: 80, under70: { "src/x.js": 50 } })[0], /fell to 40/);
  assert.match(problems(made(75), { overallMin: 80, under70: { "src/x.js": 50 } })[0], /take it off the list/);
  assert.match(problems(made(90), { overallMin: 85, under70: {} })[0], /under the floor of 85%/);
  assert.match(problems({ pct: 90, rows: [] }, { overallMin: 80, under70: { "src/gone.js": 10 } })[0], /is gone/);
});

test("shards add up: two machines' counts give the same table as one run", () => {
  const files = Object.keys(FILES);
  const page = shardCount(join(root, "v8-page"), packed, files, root), plain = shardCount(join(root, "v8-plain"), packed, files, root);
  const { result: both } = addUp([page, plain], root);
  assert.deepEqual(both.rows, result.rows);
  assert.deepEqual(both.rows.find((r) => r.file === "src/b.js").missed, [6, 7, 8, 10, 11], "a line no shard ran stays not run");
  assert.ok(page.ran["src/d.js"].length === 0 && both.rows.find((r) => r.file === "src/d.js").run > 0, "a line only the other shard ran counts");
  assert.throws(() => addUp([page, { ...plain, build: "something else" }], root), /built different code/);
});

// The Tests 7 gate used to be Node's own (--test-coverage-lines=95 ...). Split over machines,
// no machine sees all the tests, so scripts/src-coverage.mjs counts the same way from the
// raw records. Here two test files each run part of a file, and the numbers must match Node's.
test("Tests 7 numbers: the add-up counts lines, branches and functions the way Node's table does", () => {
  const dir = mkdtempSync(join(tmpdir(), "mm-node-cov-"));
  mkdirSync(join(dir, "src/logic"), { recursive: true });
  writeFileSync(join(dir, "package.json"), '{ "type": "module" }');
  writeFileSync(join(dir, "src/logic/f.js"), [
    "export function size(n) {",
    "  if (n > 10) return 'big';",
    "  if (n > 5) {",
    "    return 'middle';",
    "  }",
    "  return 'small';",
    "}",
    "",
    "export function never() {",
    "  return (n) => n * 2;",
    "}",
    "export const both = (a, b) => (a && b ? 'yes' : 'no');",
    "",
  ].join("\n"));
  writeFileSync(join(dir, "one.test.js"), "import { test } from 'node:test';\nimport { size, both } from './src/logic/f.js';\ntest('one', () => { size(20); both(1, 0); });\n");
  writeFileSync(join(dir, "two.test.js"), "import { test } from 'node:test';\nimport { size } from './src/logic/f.js';\ntest('two', () => { size(7); });\n");
  const v8 = join(dir, "v8");
  // Without NODE_TEST_CONTEXT: inside a test, a second `node --test` would report to this one
  // instead of printing its own table.
  const env = { ...process.env, NODE_V8_COVERAGE: v8 };
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "--experimental-test-coverage", "--test-coverage-include=src/logic/**", "one.test.js", "two.test.js"],
    { cwd: dir, env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const node = run.stdout.match(/all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/);
  assert.ok(node, "Node printed its table");
  const ours = nodeSummary(nodeBlocks(v8, dir), dir).totals;
  assert.deepEqual([ours.lines, ours.branches, ours.functions].map((n) => n.toFixed(2)), node.slice(1, 4));
  assert.ok(ours.lines < 100 && ours.functions < 100, "never() was not run, so the file is not at 100%");
});

// Tests 7's floor per file: the folders together can be over 95% while one file sits far under.
test("Tests 7: the gate also fails any one file in logic, store or shared under 80% of its lines", () => {
  const summary = (files) => ({ totals: { lines: 99, branches: 99, functions: 99 }, files });
  const file = (name, lines) => ({ file: name, lines, branches: 100, functions: 100 });
  assert.deepEqual(nodeProblems(summary([file("src/store/a.js", 80), file("src/logic/b.js", 100)])), []);
  assert.deepEqual(nodeProblems(summary([file("src/store/a.js", 79.94), file("src/logic/b.js", 100)])),
    ["src/store/a.js is at 79.9% of its lines, under 80% (add tests that import it)"]);
  const both = nodeProblems({ totals: { lines: 94, branches: 99, functions: 99 }, files: [file("src/shared/c.js", 12)] });
  assert.equal(both.length, 2, "the folders' floor and the file's floor are each named");
});
