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
import { count, problems } from "../scripts/src-coverage.mjs";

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
  const pack = (treeShaking) => buildSync({ absWorkingDir: root, entryPoints: ["src/a.js"], bundle: true, format: "iife", minify: true, write: false, sourcemap: "external", outfile: "app.js", treeShaking }).outputFiles;
  const out = pack(true);
  const text = out.find((f) => f.path.endsWith(".js")).text;
  const mapOf = (files) => JSON.parse(files.find((f) => f.path.endsWith(".map")).text);
  writeFileSync(join(root, "app.js"), text);
  const packed = { url: pathToFileURL(join(root, "app.js")).href, text, map: mapOf(out), wholeMap: mapOf(pack(false)) };
  // One "test run": the packed code inside a jsdom page (named by its last line, as
  // tests/built-page.js does), and d.js imported the plain way.
  const jsdom = pathToFileURL(createRequire(import.meta.url).resolve("jsdom")).href;
  writeFileSync(join(root, "run.mjs"), `import { JSDOM } from ${JSON.stringify(jsdom)};
import { readFileSync } from "node:fs";
import { called } from "./src/d.js";
called();
const js = readFileSync(new URL("./app.js", import.meta.url), "utf8");
const dom = new JSDOM("<body><script>" + js + "\\n//# sourceURL=${packed.url}</script></body>", { runScripts: "dangerously" });
if (dom.window.document.body.textContent !== "n2k") throw new Error("the page code did not run");
`);
  const run = spawnSync(process.execPath, ["run.mjs"], { cwd: root, env: { ...process.env, NODE_V8_COVERAGE: join(root, "v8") }, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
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
