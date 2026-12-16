// STANDARDS.md, checked by a machine. Each test below is one rule from STANDARDS.md.
// Nothing here needs the internet or a browser, so it runs in seconds.
//
// KNOWN_GAPS is the list of rule breaks we already know about (from the Dec 14 cold
// reviews). It works like a ratchet: it can only shrink.
//
// If you do this: break a rule in a new place (a new 420-line file, 9px text, a new
// database rule with a bare auth.uid())
// Then this happens: this test fails and names the place. Fix it; don't add it to KNOWN_GAPS.
//
// If you do this: fix a known gap (split app.js under 400 lines, drop the challenges tables)
// Then this happens: this test fails too, saying "is fixed: take it out of KNOWN_GAPS".
// Delete that line, so the gap can never quietly come back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import * as org from "../../scripts/organization-check.mjs";
import * as gh from "../../scripts/github-check.mjs";
import { uncoveredKeys, unpinnedFunctions, unlistedFunctions } from "../../scripts/database-check.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const readCss = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, ""); // comments don't count
function walk(dir, keep) {
  const out = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel, keep));
    else if (keep(rel)) out.push(rel);
  }
  return out;
}

const KNOWN_GAPS = {
  // Code 1: files over 400 lines, with the most lines each may have until it's split.
  longFiles: {},
  // Visual 2: how many font sizes under 12 px each CSS file may still hold (clamp() minimums count).
  tinyText: {},
  // Visual 1: raw hex colours outside themes.css that aren't a var() fallback (most allowed, total).
  // Visual 2: different literal font-size values across all CSS (most allowed). 0: every
  // font-size is a variable from themes.css (8 text sizes, headline and poster-title sizes).
  fontSizeCount: 0,
  // Security 2 / Performance: database rules that call auth.uid() once per row ("table.policy").
  slowPolicies: [],
  // Security 10: write rights signed-in people still have on shared or checked data.
  openWrites: ["people doc update"], // 2nd review H1 and M1
  // Code 3: lines per file that still name removed features (challenges).
  removedFeatureCode: {},
  // Code 10: lines per file that still handle an older database or the old Claude version.
  oldCode: {},
  // Docs 2: README's Database list stops at this migration (2nd review M11). "" once it's current.
  readmeStopsAt: "",
  // Security 9: workflows whose checkout keeps GitHub's write key.
  workflowsKeepingToken: [],
  // Performance 10: published pictures over 150 KB.
  bigImages: [],
  // Code 1: lines over 200 characters in src (most allowed, total). None left (NOD-528).
  longLines: {},
  // Code 11: type errors and code checker problems in the server functions. The total of KNOWN in
  // scripts/check-functions.mjs, so adding a line there to hide a new problem fails here. All 43
  // were fixed in one batch (NOD-528): none may come back.
  functionProblems: 0,
  // Code 1: files over 30 KB, with the most KB each may weigh until it's split.
  bigFiles: {},
  // Tests 6 and 10: `todo` tests per file (each is a written-down bug waiting for its fix).
  todoTests: {},
  // Tests 10: workflows that run the tests a second time to get past a flaky one.
  retryWorkflows: [],
  // Server functions no test runs yet.
  unrunFunctions: [],
  // Coverage of all of src, the screens included (scripts/src-coverage.mjs, counted in
  // `npm run test:coverage`). The low files and their floors are in tests/coverage-known.json;
  // here is how far that list is from A+: files still under 70%, and whole points the floor
  // for all of src is under 90%.
  lowCoverage: {},
  // Organization 2: names that say when a thing was made ("v2", "old", "copy"). None left (NOD-540).
  datedNames: [],
  // Organization 3: folders over 50 files of their own. None left: logic, ui and tests were split
  // into feature folders (NOD-540).
  crowdedFolders: [],
  // Organization 4: two files with one name in one layer. None left (NOD-540).
  sameLayerTwins: [],
  // Code organization 1: imports that point up the layers, per file (data reaching into logic).
  layerBreaks: {},
  // Code organization 3: pairs of files sharing a run of 6 code lines.
  copiedBlocks: [],
};

// A ratchet check: `found` must equal what KNOWN_GAPS allows, no more and no less.
function ratchet(name, found, allowed) {
  const extra = Object.keys(found).filter((k) => !(k in allowed) || found[k] > allowed[k]);
  const fixed = Object.keys(allowed).filter((k) => !(k in found) || found[k] < allowed[k]);
  assert.deepEqual(extra.map((k) => `${k}: ${found[k]}`), [], `${name}: new rule breaks (fix them, don't list them)`);
  assert.deepEqual(fixed.map((k) => `${k}: now ${found[k] ?? "fixed"}`), [], `${name}: these are fixed or better: lower or take them out of KNOWN_GAPS`);
}
const asCounts = (list) => Object.fromEntries(list.map((k) => [k, 1]));

const CODE = walk("src", (p) => /\.(js|css|html)$/.test(p) && !p.startsWith("src/data/"));
// The server functions' own files (their _shared folder is a copy of src, which is counted already).
const FUNCTION_CODE = walk("supabase/functions", (p) => p.endsWith(".ts") && !p.includes("/_shared/"));
const CSS = [...walk("src/styles", (p) => p.endsWith(".css")), ...walk("site", (p) => p.endsWith(".css"))];

test("Code 1: no file over 400 lines", () => {
  const found = {};
  for (const f of CODE) {
    const lines = read(f).split("\n").length - (read(f).endsWith("\n") ? 1 : 0);
    if (lines > 400) found[f] = lines;
  }
  ratchet("files over 400 lines", found, KNOWN_GAPS.longFiles);
});

test("Code 1: no line over 200 characters, no file over 30 KB", () => {
  let long = 0;
  const big = {};
  // npm run lint holds tests/, scripts/ and the top-level files to the same 200 (eslint.config.js).
  for (const f of [...CODE, ...FUNCTION_CODE]) {
    long += read(f).split("\n").filter((line) => line.length > 200).length;
    const kb = Math.ceil(statSync(join(ROOT, f)).size / 1024);
    if (kb > 30) big[f] = kb;
  }
  ratchet("lines over 200 characters", long ? { total: long } : {}, KNOWN_GAPS.longLines);
  ratchet("files over 30 KB", big, KNOWN_GAPS.bigFiles);
});

// Code 7: a trap comment comes in two lines, an "If you do..." line and a "Then this..." line
// under it in the same comment. A machine can check the pair, not whether a trap was missed. Every folder with code or database rules is read: src, tests, scripts, supabase, site,
// the workflows and the top-level build files.
test("Code 7: every trap comment has both lines", () => {
  const files = [
    ...["src", "tests", "scripts", "supabase", "site", ".github/workflows"].flatMap((d) => walk(d, (p) => /\.(js|mjs|ts|css|html|sql|yml)$/.test(p))),
    "build.mjs", "eslint.config.js",
  ];
  const IF = "If you do this" + ":", THEN = /Then this (happens|must happen too)/;
  const lonely = [];
  let pairs = 0;
  for (const f of files) {
    const comment = (t) => t.startsWith("//") || t.startsWith("/*") || t.startsWith("*") || t.startsWith("<!--") ||
      (f.endsWith(".sql") && t.startsWith("--")) || (f.endsWith(".yml") && t.startsWith("#"));
    let inBlock = false, open = 0;
    read(f).split("\n").forEach((line, i) => {
      const t = line.trim(), inComment = inBlock || comment(t);
      if (!inBlock && /^(\/\*|<!--)/.test(t) && !/\*\/|-->/.test(t)) inBlock = true;
      else if (inBlock && /\*\/|-->/.test(t)) inBlock = false;
      if (!inComment) {
        if (open) lonely.push(`${f}:${open} has no "Then this happens" line under it`);
        open = 0;
        return;
      }
      if (t.includes(IF)) {
        if (open) lonely.push(`${f}:${open} has no "Then this happens" line under it`);
        open = i + 1;
      }
      if (THEN.test(t)) {
        if (open) pairs++;
        else lonely.push(`${f}:${i + 1} has no "If you do this" line above it`);
        open = 0;
      }
    });
    if (open) lonely.push(`${f}:${open} has no "Then this happens" line under it`);
  }
  assert.deepEqual(lonely, [], "a trap comment needs both lines, in one comment, with no code or blank line between");
  assert.ok(pairs > 400, `found only ${pairs} trap comments: is the reader still finding them?`);
});

// Code 5: a cap is a named number. The checker refuses a bare one where caps are written
// (.slice(0, 280), .limit(50)); a small count (.slice(0, 3): the first 3 to show) is let through.
test("Code 5: the checker refuses a bare number as a cap", async () => {
  const { ESLint } = await import("eslint");
  const code = ["export const a = (x) => x.slice(0, 280);", "export const b = (x) => x.slice(0, 3);",
    "export const c = (q) => q.limit(50);", "export const d = (x, n) => x.slice(0, n);", "export const e = (x) => x.slice(0, 10);"].join("\n") + "\n";
  const [result] = await new ESLint({ cwd: ROOT }).lintText(code, { filePath: join(ROOT, "src/logic/cap-check.js") });
  const caps = result.messages.filter((m) => m.ruleId === "no-restricted-syntax");
  assert.deepEqual(caps.map((m) => m.line), [1, 3, 5], "280, 50 and 10 are caps; 3 and a named n are not");
  assert.ok(caps.every((m) => m.message.includes("src/logic/limits.js")), "the message says where caps live");
});

// The code checker holds Code 1 (line length, one statement a line), Code 8 (function size and
// paths) and Code 9 (a comment can't switch a rule off). This pins its settings. Nothing is let
// off any more (the last breaks, in src/logic/for-you/recommend.js, were fixed in NOD-528), so there is no
// eslint-suppressions.json: making one to hide a break fails here.
test("Code 1, 8 and 9: the checker limits every line and function, and no comment can switch a rule off", async () => {
  const config = (await import(join(ROOT, "eslint.config.js"))).default;
  const options = config.map((c) => c.linterOptions).filter(Boolean);
  assert.ok(options.some((o) => o.noInlineConfig === true), "eslint.config.js sets noInlineConfig: true, so an eslint-disable comment does nothing (and the checker warns about it)");
  assert.ok(options.every((o) => o.noInlineConfig !== false), "no block of eslint.config.js may switch noInlineConfig back off");
  const src = config.filter((c) => c.files?.includes("src/**/*.js") && c.rules);
  const rule = (name) => src.map((c) => c.rules[name]).filter(Boolean).at(-1);
  assert.deepEqual(rule("max-lines-per-function"), ["error", { max: 120, skipBlankLines: true, skipComments: true, IIFEs: true }], "src: no function over 120 lines");
  assert.deepEqual(rule("complexity"), ["error", 30], "src: no function with more than 30 paths");
  assert.deepEqual(rule("max-len"), ["error", { code: 200 }], "src: no line over 200 characters");
  assert.deepEqual(rule("max-statements-per-line"), ["error", { max: 1 }], "src: one statement per line");
  assert.match(read("package.json"), /"lint": "eslint \. --max-warnings 0"/, "npm run lint fails on any warning");
  assert.ok(!existsSync(join(ROOT, "eslint-suppressions.json")), "eslint-suppressions.json lets breaks off: fix them instead");
});

const TESTS = walk("tests", (p) => p.endsWith(".js"));
const WORKFLOWS = readdirSync(join(ROOT, ".github/workflows")).filter((n) => n.endsWith(".yml"));

// Tests 4: each test file's name holds, as whole words, the name of a code file or folder (src,
// scripts, server functions, migrations, workflows, site, docs or a top-level file), or a feature
// the code map lists under "Features spread over many files". "taps" alone isn't "tap-events".
//
// If you do this: name a test after the session or the issue that wrote it ("night-fixes")
// Then this happens: this test fails. Name it after what it checks (a file, or a feature from
// docs/code-map.md); for a new feature spread over many files, add it to FEATURES in
// scripts/code-map.mjs and run `npm run code-map`.
test("Tests 4: each test file is named after the file or feature it checks", () => {
  const names = new Set();
  const add = (p) => names.add(p.split("/").pop().replace(/\.[a-z]+$/, "").replace(/^\d+_/, "").replace(/_/g, "-").toLowerCase());
  const code = (p) => /\.(js|mjs|ts|css|html|sql|yml|md|webmanifest|brs|xml)$/.test(p);
  for (const dir of ["src", "scripts", "supabase", "site", "docs", ".github/workflows", "roku"]) {
    add(dir);
    for (const f of walk(dir, code)) {
      add(f);
      for (let d = f.slice(0, f.lastIndexOf("/")); d.includes("/"); d = d.slice(0, d.lastIndexOf("/"))) add(d);
    }
  }
  readdirSync(ROOT).filter((n) => code(n)).forEach(add);
  const map = read("docs/code-map.md"), features = map.slice(map.indexOf("\n## Features spread over many files"));
  const listed = [...features.matchAll(/^- `([a-z0-9-]+)`:/gm)].map((m) => m[1]);
  assert.ok(listed.length >= 5, "docs/code-map.md lists the features spread over many files");
  listed.forEach((f) => names.add(f));
  const holds = (words, name) => {
    const want = name.split("-");
    return words.some((_, i) => want.every((w, k) => words[i + k] === w));
  };
  const unnamed = walk("tests", (p) => p.endsWith(".test.js") && !p.startsWith("tests/browser/")).map((p) => p.split("/").pop())
    .filter((n) => ![...names].some((name) => holds(n.replace(/\.test\.js$/, "").split("-"), name)));
  assert.deepEqual(unnamed, [], "these test files name no code file, folder or feature from the code map");
});

test("Tests 5: a commit on a pull request starts one test run, not two", () => {
  const yml = read(".github/workflows/test.yml");
  assert.match(yml, /\n {2}pull_request:/, "test.yml runs on pull requests");
  assert.match(yml, /\n {2}push:\n {4}branches: \[main\]/, "test.yml runs on pushes to main only, or every pull request commit is tested twice");
  const triggers = yml.match(/\non:\n((?: {2}.*\n|\s*\n)+)/)[1];
  assert.deepEqual([...triggers.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).sort(), ["pull_request", "push", "schedule", "workflow_dispatch"],
    "Tests starts on pull requests, pushes to main, the clock and by hand (the catch-up), nothing else (a second start runs a commit twice)");
  // The clock (Tests 11, Titus's yes Dec 14 2026): every 6 hours on main, and those runs never publish.
  assert.match(triggers, /\n {2}schedule:\n {4}- cron: "\d+ \*\/6 \* \* \*"/, "the extra runs on main come every 6 hours");
  assert.match(read(".github/workflows/pages.yml"), /github\.event\.workflow_run\.event == 'push'/, "only a run started by a push publishes, never a run on the clock");
});

// The suite is dealt over N machines (test.yml's shard job). Each test file must run on exactly
// one of them, nothing may be retried or allowed to fail quietly, and the gate job must add the
// machines' coverage up and time the whole run.
test("Tests 5: the suite runs once, dealt over the shard machines, and the run is timed", () => {
  const yml = read(".github/workflows/test.yml");
  const shards = (yml.match(/\n\s+shard: \[([\d, ]+)\]/) || [])[1]?.split(",").map(Number);
  const n = Number((yml.match(/--test-shard=\$\{\{ matrix\.shard \}\}\/(\d+)/) || [])[1]);
  assert.ok(shards && n, "test.yml deals the suite with --test-shard=${{ matrix.shard }}/N over a shard list");
  assert.deepEqual(shards, Array.from({ length: n }, (_, i) => i + 1), `the shard list must be 1 to ${n}, each once, or some test files never run (or run twice)`);
  assert.equal((yml.match(/"tests\/!\(browser\)\/\*\.test\.js"/g) || []).length, 1, "the suite is started in one place only");
  assert.doesNotMatch(yml, /continue-on-error|retry|\|\|\s*(npm|node)/, "nothing in Tests may be retried or allowed to fail quietly");
  assert.match(yml, /\n {4}needs: \[checks, shard, browser\]/, "the gate job waits for every other job, so its clock covers the whole suite");
  assert.match(yml, /node scripts\/src-coverage\.mjs --merge /, "the gate job adds up the shards' coverage");
  assert.match(yml, /node scripts\/suite-time\.mjs/, "the gate job times the whole run");
  // The lock on main needs `gate`, and GitHub counts a skipped check as passed (NOD-537).
  const gate = (yml.match(/\n {2}gate:\n((?: {4}.*\n| {6,}.*\n)+)/) || [])[1] || "";
  assert.match(gate, /^ {4}if: always\(\)$/m, "the gate job runs even when a job before it failed");
  const first = (gate.match(/\n {4}steps:\n {6}(?:#.*\n {6})*- (.*\n(?: {8}.*\n)*)/) || [])[1] || "";
  for (const result of ["failure", "cancelled", "skipped"]) assert.ok(first.includes(`contains(needs.*.result, '${result}')`), `the gate's first step fails when a job before it ended "${result}"`);
  assert.match(first, /\n {8}run: exit 1\n/, "and that first step fails the gate");
});

test("Tests 5: over 6 minutes fails a pull request; on main it only warns (a red main stops publishing)", async () => {
  const { verdict, LIMIT } = await import("../../scripts/suite-time.mjs");
  assert.equal(LIMIT, 360);
  assert.equal(verdict(200, "pull_request").level, "ok");
  assert.equal(verdict(280, "pull_request").level, "warn");
  assert.equal(verdict(361, "pull_request").level, "fail");
  assert.equal(verdict(361, "push").level, "warn");
  assert.match(verdict(361, "pull_request").text, /6:01/);
});

test("Tests 11: a read-only workflow counts main's last 30 Tests runs, outside Tests", () => {
  const yml = read(".github/workflows/main-green.yml");
  assert.match(yml, /workflow_run:\n\s+workflows: \[Tests\]/, "it runs after each Tests run");
  assert.match(yml, /branches: \[main\]/);
  assert.match(yml, /\n {2}schedule:/, "and once a day");
  assert.match(yml, /\npermissions:\n {2}actions: read\n/, "it may only read");
  assert.doesNotMatch(yml, /actions\/checkout|npm (run )?test|node --test/, "it checks nothing out and runs no tests");
  assert.match(yml, /per_page=60/);
  assert.match(yml, /\[:30\]/, "it looks at exactly the last 30 runs");
  assert.doesNotMatch(read(".github/workflows/pages.yml"), /Main stays green/, "publishing must not wait on it");
});

// Tests 11: each new test runs 3 more times on its pull request, beside Tests (Titus's yes, Dec 14
// 2026). Its own rules are tested in repeat-new-tests.test.js.
test("Tests 11: each new test runs 3 more times on its pull request", () => {
  const yml = read(".github/workflows/new-tests.yml");
  assert.match(yml, /\nname: New tests run 3 times\n/);
  assert.match(yml, /\non:\n {2}pull_request:[^\n]*\n(?! {4}paths)/, "it starts on every pull request, so the lock on main can require it (GitHub 8)");
  assert.match(yml, /grep -q '\^tests\/' <<< "\$changed"/, "it only does the work when the pull request touches tests/");
  assert.match(yml, /fetch-depth: 0/, "it needs the history to see which tests are new");
  assert.match(yml, /run: npm run test:repeat -- --base "origin\/\$BASE"/);
  assert.doesNotMatch(yml, /continue-on-error|\|\|/, "nothing lets it pass quietly");
  assert.equal(JSON.parse(read("package.json")).scripts["test:repeat"], "node scripts/repeat-new-tests.mjs");
});

test("Tests 6 and 10: no todo test and no skipped test", () => {
  const todo = {};
  const skipped = [];
  // These two hold todo and skip on purpose: as words to find, and as code the checker must refuse.
  for (const f of TESTS.filter((p) => p !== "tests/checks/standards.test.js" && p !== "tests/checks/standards-parked-tests.test.js")) {
    const src = read(f);
    const n = (src.match(/^\s*todo:/gm) || []).length + (src.match(/\btest\.todo\(/g) || []).length;
    if (n) todo[f] = n;
    if (/\b(test|it|describe)\.skip\(|^\s*skip:/m.test(src)) skipped.push(f);
  }
  ratchet("todo tests", todo, KNOWN_GAPS.todoTests);
  assert.deepEqual(skipped, [], "a skipped test checks nothing: fix it or delete it");
});

// The gate lives in scripts/src-coverage.mjs since the suite was split over machines: Node's own
// --test-coverage-lines can only see one machine's quarter of the tests.
test("Tests 7: coverage is a gate (95% of lines, 85% of branches, 90% of functions, 80% for each file)", async () => {
  const { NODE_GATE, NODE_FOLDERS, NODE_FILE_MIN } = await import("../../scripts/src-coverage.mjs");
  assert.deepEqual(NODE_GATE, { lines: 95, branches: 85, functions: 90 }, "the floors STANDARDS Tests 7 names");
  assert.equal(NODE_FILE_MIN, 80, "no file in logic, store or shared may be under 80% of its lines");
  assert.deepEqual(NODE_FOLDERS, ["src/logic/", "src/store/", "src/shared/"]);
  assert.match(JSON.parse(read("package.json")).scripts["test:coverage"], /node scripts\/src-coverage\.mjs --test /, "npm run test:coverage runs the gate");
});

// Every wait in the tests comes from tests/wait.js; the code checker refuses a timer anywhere
// else in tests/ (eslint.config.js). This pins both, so neither can quietly loosen.
test("Tests 9: a test waits for a thing, never for a time (no fixed wait over 100 ms)", async () => {
  const helpers = await import("../wait.js");
  assert.deepEqual(Object.keys(helpers).sort(), ["PAUSE_LIMIT", "fakeClock", "gone", "pause", "shown", "timeoutForFakes", "until"], "tests/wait.js is the one place waits come from");
  assert.equal(helpers.PAUSE_LIMIT, 100);
  assert.throws(() => helpers.pause(101), /never for a time/, "pause() refuses anything over 100 ms");
  const lint = read("eslint.config.js");
  for (const bit of ['files: ["tests/**/*.js"]', 'ignores: ["tests/wait.js"]', '"no-restricted-globals"', '"no-restricted-syntax"', '"no-restricted-imports"',
    "setTimeout|setInterval|setImmediate|waitForTimeout"]) {
    assert.ok(lint.includes(bit), `the code checker's timer ban for tests needs ${bit}`);
  }
  // A number written straight into a wait or into a fake's timer, over 100 ms.
  const long = [];
  for (const f of TESTS) {
    if (f === "tests/wait.js" || f === "tests/checks/standards.test.js") continue; // the helpers, and this check's own words
    for (const [hit, ms] of read(f).matchAll(/\b(?:wait|pause|sleep|waitForTimeout|timeoutForFakes\(\s*[\w.]+\s*,)\s*\(?\s*(\d+)\s*\)/g)) if (Number(ms) > 100) long.push(`${f}: ${hit}`);
    if (/(?<![\w.])(?:wait|sleep)\(/.test(read(f))) long.push(`${f}: a wait() of its own`);
  }
  assert.deepEqual(long, []);
});

test("Tests 10: no workflow runs the tests twice to get past a flaky one", () => {
  const found = WORKFLOWS.filter((f) => /npm (run )?test\S*\s*\|\|\s*npm (run )?test/.test(read(`.github/workflows/${f}`)));
  ratchet("workflows that retry the tests", asCounts(found), asCounts(KNOWN_GAPS.retryWorkflows));
});

// STANDARDS Tests 12: the mutation check runs on every pull request that touches tests/, beside
// Tests, and nothing lets it pass quietly. Its own rules are tested in mutation-check.test.js.
test("Tests 12: a new test must be able to fail (the mutation check)", () => {
  const yml = read(".github/workflows/mutation.yml");
  assert.match(yml, /\nname: Mutation check\n/);
  assert.match(yml, /\non:\n {2}pull_request:[^\n]*\n(?! {4}paths)/, "it starts on every pull request, so the lock on main can require it (GitHub 8)");
  assert.match(yml, /grep -q '\^tests\/' <<< "\$changed"/, "it only does the work when the pull request touches tests/");
  assert.match(yml, /fetch-depth: 0/, "it needs the history to see what the pull request added or changed");
  assert.match(yml, /run: npm run test:mutants -- --base "origin\/\$BASE"/);
  assert.doesNotMatch(yml, /continue-on-error|\|\|/, "nothing lets it pass quietly");
  assert.equal(JSON.parse(read("package.json")).scripts["test:mutants"], "node scripts/mutation-check.mjs");
});

// STANDARDS Tests 13: the visible change check runs on every pull request that changes the
// website's code. Its own workings are tested in visible-check.test.js.
test("Tests 13: screens are compared with main's on every code change", () => {
  const yml = read(".github/workflows/visible.yml");
  assert.match(yml, /\nname: Visible change check\n/);
  assert.match(yml, /\non:\n {2}pull_request:\n(?! {4}paths)/, "it starts on every pull request, so the lock on main can require it (GitHub 8)");
  assert.match(yml, /grep -qE '\^\(src\/\|build\\\.mjs\$\|package[^']*visible\\\.yml\$\)' <<< "\$changed"/,
    "it only compares screens when the website's code (or the check) changed");
  assert.match(yml, /fetch-depth: 0/, "main's code is built from the history");
  assert.match(yml, /run: npm run test:visible -- --base "origin\/\$BASE"/);
  // A screen that differs needs a "Visible change:" line in the description (Titus, Dec 14 2026):
  // the description reaches the check as data, and editing it runs the check again.
  assert.match(yml, /\n {4}types: \[opened, synchronize, reopened, edited\]\n/, "editing the description runs it again");
  assert.match(yml, /\n {10}PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}\n/, "the description is handed over in an env var, never pasted into the script");
  assert.doesNotMatch(yml, /run:.*github\.event\.pull_request\.body/, "a description pasted into a script could run as code");
  assert.doesNotMatch(yml, /continue-on-error|\|\|/);
  assert.equal(JSON.parse(read("package.json")).scripts["test:visible"], "node scripts/visible-check.mjs");
});

// The count itself runs on GitHub in `npm run test:coverage` (it needs the whole suite). This
// checks the gate is wired in, and that its list of known low files only shrinks.
test("Tests 8: the screens count too (all of src is counted, with a list that only shrinks)", () => {
  const script = JSON.parse(read("package.json")).scripts["test:coverage"];
  assert.match(script, /node scripts\/src-coverage\.mjs --test /, "test:coverage must run the tests through scripts/src-coverage.mjs");
  const known = JSON.parse(read("tests/coverage-known.json"));
  for (const [file, floor] of Object.entries(known.under70)) {
    assert.ok(existsSync(join(ROOT, file)), `${file} is in tests/coverage-known.json but is gone`);
    assert.ok(floor < 70, `${file} is listed at ${floor}%: a file at 70% or more comes off the list`);
  }
  const found = {};
  if (Object.keys(known.under70).length) found["files under 70%"] = Object.keys(known.under70).length;
  if (known.overallMin < 90) found["points under 90% overall"] = 90 - known.overallMin;
  ratchet("coverage of all of src", found, KNOWN_GAPS.lowCoverage);
});

// If you add a folder under supabase/functions and no test in tests/server/server-functions.test.js
// loads it by name, then this fails: code that guards people's data must be run by a test,
// not only read by one.
test("Tests 2: every server function has a test that runs it", () => {
  const tests = read("tests/server/server-functions.test.js");
  assert.match(tests, /loadFunction\(/, "server-functions.test.js must load the real function files");
  const folders = readdirSync(join(ROOT, "supabase/functions")).filter((n) => !n.startsWith("_"));
  const found = folders.filter((n) => !tests.includes(`"${n}"`));
  ratchet("server functions no test runs", asCounts(found), asCounts(KNOWN_GAPS.unrunFunctions));
});

// The size in a `font:` shorthand ("font:800 clamp(28px,3vw,46px)/1 var(--disp)"): the part
// before the "/" line height, without the weight and style words. "" when it's a variable.
// A size built from a variable ("min(var(--fs-xl), ...)") counts as named.
const shorthandSize = (v) => { const head = v.split("/")[0]; return head.includes("var(--fs-") ? "" : (head.match(/(clamp|min|max)\([^)]*\)|\d*\.?\d+(px|rem|em|vw)\b/) || [""])[0]; };
const FONT_SHORTHAND = /(?:^|[;{\s])font\s*:\s*([^;}]+)/g;

// font-size values in px or rem (a clamp() or min() counts by its smallest number), and the
// size inside every font: shorthand too (a 9px drawn-poster title hid there, Dec 14).
function tinySizes(css) {
  let n = 0;
  const values = [...[...css.matchAll(/font-size\s*:\s*([^;}]+)/g)].map(([, v]) => v), ...[...css.matchAll(FONT_SHORTHAND)].map(([, v]) => shorthandSize(v))];
  for (const value of values) {
    const sizes = [...value.matchAll(/(\d*\.?\d+)(px|rem)\b/g)].map(([, num, unit]) => Number(num) * (unit === "rem" ? 16 : 1));
    if (sizes.length && Math.min(...sizes) < 12) n++;
  }
  return n;
}

test("Visual 2: no text under 12 px (clamp minimums included)", () => {
  const found = {};
  for (const f of CSS) { const n = tinySizes(readCss(f)); if (n) found[f] = n; }
  ratchet("font sizes under 12 px", found, KNOWN_GAPS.tinyText);
});

test("Visual 1: colours come from theme variables", () => {
  let n = 0;
  for (const f of CSS.filter((p) => !p.endsWith("themes.css") && p.startsWith("src/"))) {
    // Take out every var(--name, #fallback) first; what's left is a raw colour.
    const bare = readCss(f).replace(/var\(--[\w-]+\s*,[^()]*(\([^()]*\)[^()]*)*\)/g, "");
    n += (bare.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length;
  }
  ratchet("raw hex colours", n ? { total: n } : {}, KNOWN_GAPS.rawHex ? { total: KNOWN_GAPS.rawHex } : {});
});

test("Visual 2: a small set of font sizes", () => {
  const values = new Set();
  for (const f of CSS.filter((p) => p.startsWith("src/"))) {
    for (const [, v] of readCss(f).matchAll(/font-size\s*:\s*([^;}]+)/g)) {
      const t = v.trim();
      if (!t.startsWith("var(") && !/^(inherit|1em|100%)$/.test(t)) values.add(t);
    }
  }
  ratchet("different font sizes", values.size ? { total: values.size } : {}, KNOWN_GAPS.fontSizeCount ? { total: KNOWN_GAPS.fontSizeCount } : {});
});

test("Visual 2: headline sizes in font: shorthands come from size variables too", () => {
  const values = new Set();
  for (const f of CSS.filter((p) => p.startsWith("src/"))) {
    for (const [, v] of readCss(f).matchAll(FONT_SHORTHAND)) { const t = shorthandSize(v); if (t) values.add(t); }
  }
  ratchet("different sizes in font: shorthands", values.size ? { total: values.size } : {}, KNOWN_GAPS.shorthandSizeCount ? { total: KNOWN_GAPS.shorthandSizeCount } : {});
});

test("Code 3: removed features leave no code behind", () => {
  const found = {};
  for (const f of CODE) {
    const n = read(f).split("\n").filter((l) => /\bchallenge(s|_members)\b/i.test(l) && !/RETIRED/.test(l)).length;
    if (n) found[f] = n;
  }
  ratchet("lines naming removed features", found, KNOWN_GAPS.removedFeatureCode);
});

// Markey's AI was switched off for good (the site stays free to run, and For You never uses AI),
// so its code went too (Dec 14 2026, NOD-528). It is in git history if it's ever wanted.
//
// If you do this: bring an AI button or an AI server function back
// Then this happens: this test fails. Bringing AI back is Titus's call (it costs money to run).
test("Code 3: Markey's switched-off AI left no code behind", () => {
  for (const gone of ["src/ai", "src/ui/markey-actions.js", "src/shared/markey-server.js", "supabase/functions/markey"]) {
    assert.equal(existsSync(join(ROOT, gone)), false, `${gone} is back`);
  }
  const found = {};
  for (const f of CODE) {
    const n = read(f).split("\n").filter((l) => /"(ask-markey|write-summary|get-details|add-lookup|pick-add)"|aiReady|AI_LIMITS|canUseAi|\/ai\//.test(l)).length;
    if (n) found[f] = n;
  }
  assert.deepEqual(found, {}, "lines still wired to Markey's AI");
});

test("Code 4: one build (the old v1 Claude page and its database are gone)", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.deepEqual(Object.keys(pkg.scripts).filter((k) => /^build/.test(k)), ["build"], "one build script");
  assert.doesNotMatch(read("build.mjs"), /--v2|__V2__|fonts\.googleapis/, "build.mjs makes the website only");
  for (const gone of ["src/store/adapters/claude-db.js", "src/store/adapters/browser.js", "src/store/connect-v2.js", "src/store/auth-v2.js", "src/ai/claude-off.js"]) {
    assert.equal(existsSync(join(ROOT, gone)), false, `${gone} is back`);
  }
  for (const f of walk("tests", (p) => p.endsWith(".js"))) {
    assert.doesNotMatch(read(f), /dist\/index\.html/, `${f} opens the old v1 page`);
  }
});

// The live database has every migration in supabase/migrations, and the site has one version, so
// code for "this table isn't there yet" or "this is the Claude artifact" can never run (Dec 14
// 2026, NOD-528).
//
// If you do this: catch "no such table" (PGRST205) to carry on without a new migration
// Then this happens: this test fails. Apply the migration first (Titus's yes, through the
// Supabase connector), then ship the code that needs it.
test("Code 10: no code for an older database or the old Claude version", () => {
  // Unused files, exports and packages: knip, beside the code checker on every pull request.
  // The files the server functions copy (scripts/sync-shared.mjs) are entries: their exports are
  // used by code knip doesn't read.
  assert.equal(JSON.parse(read("package.json")).scripts.knip, "knip");
  assert.match(read(".github/workflows/test.yml"), /\n {6}- run: npm run lint\n {6}- run: npm run knip\n/, "knip runs in the checks job");
  const knip = JSON.parse(read("knip.json")), shared = read("scripts/sync-shared.mjs").match(/const FILES = \[([^\]]+)\]/)[1].match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
  for (const f of ["src/ui/app/app.js", "src/public/u.js", "src/tv/tv-home.js", ...shared]) assert.ok(knip.entry.includes(f), `knip.json names ${f} as an entry`);
  assert.deepEqual(knip.ignoreDependencies, ["axe-core", "deno"], "only axe-core, which a test loads by its file path, and deno, which scripts/check-functions.mjs runs by its path");

  const OLD = /\bstate\.platform\b|\bplatform: "(web|claude)"|mode === "local"|"(PGRST20\d|42P01|42883|42703)"|\b[Bb]efore (migration )?0\d{3} (is applied|isn't)/;
  const found = {};
  // The server functions count too (their _shared folder is a copy of src, already counted).
  for (const f of [...CODE, ...FUNCTION_CODE]) {
    const n = read(f).split("\n").filter((l) => OLD.test(l)).length;
    if (n) found[f] = n;
  }
  ratchet("lines for an older database or the Claude version", found, KNOWN_GAPS.oldCode);
});

// Code 2 and 11: the code checker runs on every pull request: ESLint on the site, Deno's checker
// and type check on the server functions. Both run in test.yml's checks job, which nothing skips,
// and the gate job waits for it, so a red checker turns the whole Tests run red.
test("Code 2 and 11: the code checker runs on every pull request, on the site and the server functions", async () => {
  const yml = read(".github/workflows/test.yml");
  assert.match(yml, /\non:\n(?: {2}.*\n| {4}.*\n)*? {2}pull_request:/, "Tests starts on every pull request");
  const checks = (yml.match(/\n {2}checks:\n((?: {4}.*\n| {6,}.*\n)+)/) || [])[1];
  assert.ok(checks, "test.yml has a checks job");
  assert.doesNotMatch(checks, /^\s+if:|continue-on-error/m, "nothing skips the checks job or one of its steps, or lets it fail quietly");
  for (const run of ["npm run lint", "npm run check:functions"]) assert.ok(checks.includes(`\n      - run: ${run}\n`), `the checks job runs ${run}`);
  assert.match(yml, /\n {4}needs: \[checks, /, "the gate job waits for the checks job");
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts.lint, "eslint . --max-warnings 0", "ESLint reads the whole repo and allows no warning");
  assert.equal(pkg.scripts["check:functions"], "node scripts/check-functions.mjs");
  const config = (await import(join(ROOT, "eslint.config.js"))).default;
  const skipped = config.filter((c) => Object.keys(c).join() === "ignores").flatMap((c) => c.ignores);
  assert.ok(!skipped.some((g) => /^(src|tests|scripts)\b|^\*\*/.test(g)), `ESLint must read src, tests and scripts (it skips ${skipped.join(", ")})`);
  assert.ok(skipped.includes("supabase/**"), "the server functions are TypeScript for Deno: check:functions reads them, not ESLint");
});

// The server functions are TypeScript on Deno, so ESLint and the Node tests can't read them:
// npm run check:functions runs Deno's type check and code checker on them (Dec 14 2026, NOD-528).
//
// If you do this: add a problem to KNOWN in scripts/check-functions.mjs to make the check pass
// Then this happens: this test fails, since KNOWN only ever shrinks. Fix the problem instead.
test("Code 11: the server functions' known problems only shrink", async () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts["check:functions"], "node scripts/check-functions.mjs");
  assert.match(pkg.devDependencies.deno, /^\d+\.\d+\.\d+$/, "deno is pinned to one exact version");
  assert.match(read(".github/workflows/test.yml"), /\n {6}- run: npm run knip\n {6}- run: npm run check:functions\n/, "the checks job runs it");
  const { KNOWN, MADE, total } = await import("../../scripts/check-functions.mjs");
  assert.equal(total(KNOWN), KNOWN_GAPS.functionProblems,
    total(KNOWN) < KNOWN_GAPS.functionProblems ? "fixed: lower KNOWN_GAPS.functionProblems" : "KNOWN only shrinks: fix the new problem instead");
  // Only the files npm run functions:shared makes are skipped: hand-written function code never is.
  assert.deepEqual(MADE, ["supabase/functions/_shared", "supabase/functions/tv/logic.js", "supabase/functions/catalog-fill/catalog.js"]);
});

test("Docs 2: migrations are numbered 0001, 0002 ... with no gaps, and the README names the newest", () => {
  const files = readdirSync(join(ROOT, "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
  files.forEach((f, i) => assert.match(f, new RegExp(`^${String(i + 1).padStart(4, "0")}_`), `migration ${i + 1} is missing or doubled (found ${f})`));
  const newest = files.at(-1).slice(0, 4);
  const current = read("README.md").includes(newest);
  if (KNOWN_GAPS.readmeStopsAt) assert.ok(!current, "README's migration list is current now: set readmeStopsAt to \"\" in KNOWN_GAPS");
  else assert.ok(current, `README's Database list stops before ${newest}: add the new migrations to it`);
});

test("Docs 1: every `npm run` in the docs exists", () => {
  const scripts = JSON.parse(read("package.json")).scripts;
  const docs = ["README.md", ...walk("docs", (p) => p.endsWith(".md")), ...walk("supabase/functions", (p) => p.endsWith(".ts"))];
  const bad = [];
  for (const f of docs) for (const [, s] of read(f).matchAll(/npm run ([\w:-]+)/g)) if (!scripts[s]) bad.push(`${f}: npm run ${s}`);
  assert.deepEqual(bad, [], "these docs name npm scripts that don't exist");
});

test("Grading: every guarded tag in STANDARDS.md names a test file that exists", () => {
  const std = read("STANDARDS.md");
  const tags = [...std.matchAll(/\(guarded[^)]*\)/g)].map(([whole]) => whole);
  assert.ok(tags.length > 10, "STANDARDS.md should mark its guarded rules");
  const bad = [];
  for (const whole of tags) {
    const files = whole.match(/[\w-]+\.test\.js/g) || [];
    if (!files.length) bad.push(`${whole} names no test file`);
    const there = new Set(walk("tests", (p) => p.endsWith(".test.js")).map((p) => p.split("/").pop()));
    for (const f of files) if (!there.has(f)) bad.push(`${whole}: no test file ${f}`);
  }
  assert.deepEqual(bad, [], "a rule claims a guard that isn't there");
});

test("Docs 1: STANDARDS.md names no removed feature", () => {
  assert.doesNotMatch(read("STANDARDS.md"), /\b(Swipe|Guess the movie|Guess banner|Challenges? (tab|page)|tier list|bracket)\b/i);
});

test("Security 9: no workflow keeps GitHub's write key after checkout", () => {
  const found = [];
  for (const f of readdirSync(join(ROOT, ".github/workflows")).filter((n) => n.endsWith(".yml"))) {
    const steps = read(`.github/workflows/${f}`).split(/\n\s*- /);
    if (steps.some((s) => s.includes("actions/checkout") && !/persist-credentials:\s*false/.test(s))) found.push(f);
  }
  ratchet("workflows keeping the write key", asCounts(found), asCounts(KNOWN_GAPS.workflowsKeepingToken));
});

// GitHub 2, 4 and 5 read the workflow files as text: a job is a line with two spaces, a name and a
// colon under `jobs:`.
const WORKFLOW_TEXTS = WORKFLOWS.map((n) => [n, read(`.github/workflows/${n}`)]);

test("GitHub 2: Dependabot checks the npm packages and the Actions every week", () => {
  const weekly = gh.weeklyUpdates(read(".github/dependabot.yml"));
  assert.deepEqual(["npm", "github-actions"].filter((kind) => !weekly.includes(kind)), [], "Dependabot doesn't check these every week");
});

test("GitHub 4: every workflow names its rights, and every job has a time limit", () => {
  assert.deepEqual(WORKFLOW_TEXTS.filter(([, t]) => !gh.namesRights(t)).map(([n]) => n), [], "workflows without `permissions:` at the top");
  assert.deepEqual(WORKFLOW_TEXTS.flatMap(([n, t]) => gh.jobsWithoutLimit(t).map((job) => `${n} ${job}`)), [], "jobs without `timeout-minutes:`");
  assert.ok(WORKFLOW_TEXTS.every(([, t]) => gh.jobsOf(t).length > 0), "every workflow has jobs");
});

test("GitHub 5: no workflow pushes to main", () => {
  assert.deepEqual(WORKFLOW_TEXTS.flatMap(([n, t]) => gh.pushesToMain(t).map((line) => `${n}: ${line}`)), [], "write to the bot's own branch instead");
});

// GitHub 8: a check that only starts for some paths never reports on the other pull requests, so
// the lock on main can't require it. The For You lab is for information only and never blocks.
const INFO_ONLY = ["for-you-lab.yml"];
test("GitHub 8: every pull request check starts on every pull request", () => {
  const onPullRequests = WORKFLOW_TEXTS.filter(([n, t]) => /^ {2}pull_request\b/m.test(t) && !INFO_ONLY.includes(n));
  assert.ok(onPullRequests.length >= 5, "Tests, Visible change, Mutation, New tests and Tidy all run on pull requests");
  assert.deepEqual(onPullRequests.filter(([, t]) => gh.startsOnlyForSomePaths(t)).map(([n]) => n), [], "check the paths inside the job instead (see visible.yml)");
  assert.deepEqual(INFO_ONLY.filter((n) => !gh.startsOnlyForSomePaths(read(`.github/workflows/${n}`))), [], "the exception only exists while the lab is path-filtered");
});

test("GitHub 6 and 7: the tidy check runs daily and on every pull request's description", () => {
  const yml = read(".github/workflows/tidy.yml");
  assert.match(yml, /\n {4}types: \[opened, synchronize, reopened, edited\]\n/, "editing the description runs it again");
  assert.match(yml, /\n {4}- cron: /, "it looks at the branches every day");
  assert.match(yml, /\n {10}PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}\n/, "the description is handed over in an env var");
  assert.match(yml, /run: node scripts\/github-tidy\.mjs pr-text\n/);
  assert.match(yml, /run: node scripts\/github-tidy\.mjs tidy\n/);
  assert.doesNotMatch(yml, /continue-on-error|\|\|/, "nothing lets it pass quietly");
  // The check counts the same days STANDARDS GitHub 6 and 7 name.
  const rules = read("STANDARDS.md").match(/^## 14\. GitHub[\s\S]*?(?=^## )/m)[0];
  assert.match(rules, /older than 14 days/);
  assert.match(rules, /open for over 7 days/);
  const now = Date.UTC(2026, 11, 31);
  const hour = 60 * 60 * 1000;
  const at = (days, extra) => now - days * 24 * hour - extra;
  const lines = gh.untidy([{ name: "b14", at: at(14, -hour) }, { name: "b15", at: at(14, hour) }],
    [{ number: 1, head: "x", updatedAt: at(7, -hour) }, { number: 2, head: "y", updatedAt: at(7, hour) }], now);
  assert.deepEqual(lines.map((l) => l.split(":")[0]), ["branch b15", "pull request #2"]);
});

test("Performance 10: no published picture over 150 KB", () => {
  const found = walk("site", (p) => /\.(png|jpe?g|webp|gif)$/.test(p)).filter((p) => statSync(join(ROOT, p)).size > 150 * 1024);
  ratchet("pictures over 150 KB", asCounts(found), asCounts(KNOWN_GAPS.bigImages));
});

// ---- Organization and Code organization (STANDARDS 11 and 12, scripts/organization-check.mjs) ----
const SRC_FILES = walk("src", (p) => /\.(js|css|html)$/.test(p) && !p.startsWith("src/data/waves/"));
const SRC_JS = org.readAll(ROOT, SRC_FILES.filter((p) => p.endsWith(".js")));
const SRC_IMPORTS = org.importsOf(SRC_JS);
// The folders a person browses. The movie waves and the migrations are lists that grow by design.
const BROWSED = ["src", "scripts", "site", "tests", "docs", "supabase", "roku", ".github"]
  .flatMap((d) => walk(d, () => true))
  .filter((p) => !p.startsWith("src/data/waves/") && !p.startsWith("supabase/migrations/") && !p.startsWith("supabase/functions/_shared/"));
// Organization 6: what may sit at the top of the repo. A new entry here is a choice, not an accident.
// The second line is what tools make and .gitignore keeps out of git.
const ROOT_ENTRIES = [".env.example", ".git", ".github", ".gitignore", "CLAUDE.md", "README.md", "STANDARDS.md", "build.mjs", "docs",
  "eslint-suppressions.json", "eslint.config.js", "knip.json", "package-lock.json", "package.json", "roku", "scripts", "site", "src", "supabase", "tests", "waves",
  ".env", ".cache", "dist", "node_modules", "public", "shard-coverage"];

test("Organization 1: README's map names every top folder and doc, and every src file says what it's for", () => {
  const readme = read("README.md"), map = read("docs/code-map.md");
  const folders = ROOT_ENTRIES.slice(0, ROOT_ENTRIES.indexOf(".env")).filter((n) => !n.startsWith(".") && existsSync(join(ROOT, n)) && statSync(join(ROOT, n)).isDirectory());
  assert.deepEqual(folders.filter((d) => !new RegExp(`^${d}/`, "m").test(readme)), [], "README's map doesn't name these folders");
  const docs = readdirSync(join(ROOT, "docs")).filter((n) => n.endsWith(".md"));
  assert.deepEqual(docs.filter((d) => !readme.includes(d)), [], "README's map doesn't name these docs");
  assert.doesNotMatch(map, /\(no description yet\)/, "a src file has no top comment saying what it's for");
});

test("Organization 2: no file or folder is named after a version, a draft or a copy", () => {
  ratchet("dated names", asCounts(org.datedNames(BROWSED)), asCounts(KNOWN_GAPS.datedNames));
});

test("Organization 3: no folder holds more than 50 files of its own", () => {
  ratchet("crowded folders", asCounts(Object.keys(org.crowdedFolders(BROWSED))), asCounts(KNOWN_GAPS.crowdedFolders));
});

test("Organization 5: every feature in the code map and every feature folder in src has a test named after it", () => {
  const map = read("docs/code-map.md"), features = map.slice(map.indexOf("\n## Features spread over many files"));
  const names = [...features.matchAll(/^- `([a-z0-9-]+)`:/gm)].map((m) => m[1]);
  const folders = ["src/ui", "src/logic"].flatMap((d) => readdirSync(join(ROOT, d), { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== "views").map((e) => e.name));
  assert.ok(names.length >= 5 && folders.length >= 5, "the code map lists features and src has feature folders");
  assert.deepEqual(org.unfoundFeatures([...names, ...folders], walk("tests", (p) => p.endsWith(".test.js"))), [], "add a test file named after each of these");
});

test("Organization 4: one name, one file in each layer of src", () => {
  ratchet("same name twice in a layer", asCounts(org.sameLayerTwins(SRC_FILES)), asCounts(KNOWN_GAPS.sameLayerTwins));
});

test("Organization 6: the top of the repo holds only entry files and the main folders", () => {
  assert.deepEqual(readdirSync(ROOT).filter((n) => !ROOT_ENTRIES.includes(n)), [], "move these into a folder (or name them in ROOT_ENTRIES on purpose)");
});

test("Code organization 1: imports only point down the layers (ui > store > shared > logic > data)", () => {
  ratchet("imports pointing up", org.layerBreaks(SRC_IMPORTS), KNOWN_GAPS.layerBreaks);
});

test("Code organization 2: no import loops", () => {
  assert.deepEqual(org.importLoops(SRC_IMPORTS), [], "these files import each other in a circle");
});

test("Code organization 3: no run of 6 code lines is copied into two files", () => {
  const code = Object.fromEntries(Object.entries(SRC_JS).filter(([p]) => !p.startsWith("src/data/")));
  ratchet("copied code", asCounts(org.copiedBlocks(code)), asCounts(KNOWN_GAPS.copiedBlocks));
});

test("Code organization 4: src/logic never touches the page, the device or the network", () => {
  const found = Object.entries(SRC_JS).filter(([p]) => p.startsWith("src/logic/")).map(([p, t]) => [p, org.pageTouches(t)]).filter(([, n]) => n);
  assert.deepEqual(found, [], "move these lines into src/ui or src/store, and pass the answer in");
});

// ---- The database, built from supabase/migrations in a real Postgres (PGlite) -----------
const STUB = `
  create schema auth;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb not null default '{}');
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null);
  create role authenticated nologin; create role anon nologin;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create publication supabase_realtime;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`;
let dbPromise;
function db() {
  dbPromise ??= (async () => {
    const pg = new PGlite();
    await pg.exec(STUB);
    for (const f of readdirSync(join(ROOT, "supabase/migrations")).filter((n) => n.endsWith(".sql")).sort()) {
      await pg.exec(read(`supabase/migrations/${f}`));
    }
    return pg;
  })();
  return dbPromise;
}

test("Security 2: every table has Row Level Security on", async () => {
  const { rows } = await (await db()).query(
    "select n.nspname || '.' || c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind = 'r' and not c.relrowsecurity");
  assert.deepEqual(rows.map((r) => r.name), [], "tables without Row Level Security (the private schema counts too, 0038)");
});

// If you do this: write a new SECURITY DEFINER function (it skips the table rules) and don't
// write it down
// Then this happens: this fails and names it. Add it to docs/security.md with who may call it
// and what it checks itself, so the next review knows it is there on purpose.
test("Security 3: every SECURITY DEFINER function is named in docs/security.md", async () => {
  const { rows } = await (await db()).query(
    "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prosecdef and n.nspname in ('public', 'private')");
  const doc = read("docs/security.md");
  const special = doc.slice(doc.indexOf("## Special database functions"));
  assert.ok(rows.length >= 30, "the database really was built");
  assert.deepEqual(unlistedFunctions(rows.map((r) => r.proname), special), [], "SECURITY DEFINER functions missing from docs/security.md");
});

test("Security 2: database rules ask who you are once per query, not once per row", async () => {
  const { rows } = await (await db()).query("select tablename, policyname, coalesce(qual, '') || ' ' || coalesce(with_check, '') as body from pg_policies where schemaname = 'public'");
  // A wrapped call shows up as "( SELECT auth.uid() AS uid)". Take those out; any auth.uid() left is per row.
  const found = rows.filter((r) => /auth\.uid\(\)/.test(r.body.replace(/\(\s*SELECT auth\.uid\(\) AS uid\)/gi, ""))).map((r) => `${r.tablename}.${r.policyname}`);
  ratchet("slow database rules", asCounts(found), asCounts(KNOWN_GAPS.slowPolicies));
});

// The tables and functions of our own schemas (Supabase's own auth schema is theirs).
const OWN = "n.nspname in ('public', 'private')";

test("Database 2: every table has a primary key, and every foreign key has an index", async () => {
  const pg = await db();
  const { rows: noKey } = await pg.query(`select n.nspname || '.' || c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and ${OWN} and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p')`);
  assert.deepEqual(noKey.map((r) => r.t), [], "tables without a primary key");
  const { rows: keys } = await pg.query(`select k.conrelid::regclass::text || ' ' || k.conname as name, k.conrelid::int as table, k.conkey as columns
    from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where k.contype = 'f' and ${OWN}`);
  const { rows: indexes } = await pg.query("select indrelid::int as table, indkey::int2[] as columns from pg_index");
  assert.ok(keys.length > 10, "the database has its foreign keys");
  assert.deepEqual(uncoveredKeys(keys, indexes), [], "foreign keys without an index: add one in a new migration");
});

test("Database 3: every database function pins its search_path", async () => {
  const { rows } = await (await db()).query(`select n.nspname || '.' || p.proname as name, p.proconfig as config
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ${OWN}`);
  assert.ok(rows.length > 20, "the database has its functions");
  assert.deepEqual(unpinnedFunctions(rows), [], "functions without `set search_path = ...`");
});

test("Security 10: signed-in people can't write the shared movie list or skip patch_me", async () => {
  const pg = await db();
  const found = [];
  for (const table of ["movies", "posters"]) {
    for (const priv of ["INSERT", "UPDATE", "DELETE"]) {
      const { rows } = await pg.query(`select has_table_privilege('authenticated', $1, $2)${priv === "DELETE" ? "" : " or has_any_column_privilege('authenticated', $1, $2)"} as ok`,
        [`public.${table}`, priv]);
      if (rows[0].ok) found.push(`${table} ${priv.toLowerCase()}`);
    }
  }
  const { rows } = await pg.query("select has_column_privilege('authenticated', 'public.people', 'doc', 'UPDATE') as ok");
  if (rows[0].ok) found.push("people doc update");
  ratchet("open writes", asCounts(found), asCounts(KNOWN_GAPS.openWrites));
});
