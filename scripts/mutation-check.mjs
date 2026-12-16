// A new test can fail (STANDARDS Tests 12). A test that passes whatever the code does proves
// nothing, so this plants small bugs ("mutants") in the code the branch's new tests run, one at a
// time, and checks they notice. A new test is a new test file, or, in a file the branch changed,
// a test with a name and a check (an assert or a wait) that main doesn't have: only those run.
//
//   node scripts/mutation-check.mjs                      the new tests on this branch
//   node scripts/mutation-check.mjs tests/x.test.js ...  these test files, all of them
//   (--base <git ref>: what "changed" is measured against, origin/main by default)
//
// On GitHub it runs on every pull request that touches tests/ (.github/workflows/mutation.yml),
// beside the Tests workflow and outside its 6 minutes.
//
// How, for each test file:
// 1. It runs the file (or its new tests) once as it is, counting which lines of src (and of scripts/, for a test of a
//    tool) it runs (src-coverage.mjs).
//    If the file fails here, the check fails: fix the test first.
// 2. It lists every small change those lines allow: === and !== swapped, < and >= (and the rest)
//    turned around, && and || swapped, + and - swapped, true and false swapped, a whole number
//    raised by 1. First come the lines only the new tests run, then the functions the test calls
//    by name, then lines the branch changed, then files named like the test, then the rest (see
//    inOrder); a fixed shuffled order (by a hash) within each, so a branch gets the same bugs
//    every time.
// 3. One bug at a time, it changes the file in a copy of the repo, builds the page again if the
//    test opens it, and runs the test file. "Caught" means a test failed on an assert, or on a
//    wait for something that never happened. A crash, a time-out or a setup error proves
//    nothing either way, so that bug is dropped and the next one tried. So is a bug that leaves
//    the packed page exactly the same (it can't change what the test sees).
// 4. Three bugs per file; if none is caught, three more. A file fails when it catches none of
//    its bugs. The share caught across the whole run is reported (aim: 60%).
//
// If you do this: check every test file a branch touched, not only its new tests
// Then this happens: a pull request that tidies code fails on old test files it only had to
// change a word in (a removed setting, a renamed mode), while the new tests it is about wait.
//
// It works in a copy of the repo (in the system's temp folder), so your own files never change,
// even if it stops halfway.
//
// If you do this: write a test that only checks a page opens, or that copies the code's own answer
// Then this happens: it catches none of its 6 bugs and this check goes red, naming the bugs it
// missed. Make the test check what the code is for.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync, appendFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as acorn from "acorn";
import { lineSets, packedCode, srcFiles } from "./src-coverage.mjs";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const REPORTER = join(ROOT, "scripts/mutation-reporter.mjs");
// overall: the share of bugs a run should catch. Reported, not a gate yet: the first measure (10 of
// today's test files, Dec 14 2026) caught 36%, so the bar goes in once stronger tests are in (NOD-528).
export const RULES = { first: 3, more: 3, overall: 60, maxFiles: 10, minutes: 15 };

// --- the bugs ---------------------------------------------------------------------------------
const SWAPS = { "===": "!==", "!==": "===", "<": ">=", "<=": ">", ">": "<=", ">=": "<", "&&": "||", "||": "&&", "+": "-", "-": "+" };
const PARSE = { ecmaVersion: "latest", sourceType: "module", locations: true };

// Every bug one file allows, by line (0 = the first line): Map line -> [{ start, end, from, to }].
// Words inside strings, templates, comments and regular expressions are left alone.
export function bugsByLine(text) {
  const out = new Map();
  let tokens;
  try { tokens = [...acorn.tokenizer(text, PARSE)]; } catch { return out; }
  for (const t of tokens) {
    const word = text.slice(t.start, t.end), label = t.type.label;
    let to = null;
    if (label === "true" || label === "false") to = label === "true" ? "false" : "true";
    else if (label === "num" && /^\d+$/.test(word)) to = String(Number(word) + 1);
    else if (SWAPS[word] && (t.type.binop !== undefined || label === "+/-")) to = SWAPS[word];
    if (to === null) continue;
    const line = t.loc.start.line - 1;
    if (!out.has(line)) out.set(line, []);
    out.get(line).push({ start: t.start, end: t.end, from: word, to });
  }
  return out;
}

export const plant = (text, bug) => text.slice(0, bug.start) + bug.to + text.slice(bug.end);
export function parses(text) {
  try { acorn.parse(text, PARSE); return true; } catch { return false; }
}

// A src file named after the test's feature (STANDARDS Tests 4): tests/recap.test.js is about
// src/ui/views/recap.js, tests/home-in-steps.test.js about src/ui/views/home.js.
export function namedAlike(testFile, srcFile) {
  const name = testFile.split("/").pop().replace(/\.test\.js$/, ""), base = srcFile.split("/").pop().replace(/\.m?js$/, "");
  return base === name || name.split("-").includes(base) || base.split("-").includes(name);
}

// A test file's tests: { name, code } for every test("name", ...) at the top of the file whose
// name is written out (a name built in a loop can't be told apart from main's).
export function testsIn(text) {
  let tree;
  try { tree = acorn.parse(text, PARSE); } catch { return []; }
  return tree.body.flatMap((s) => {
    const c = s.type === "ExpressionStatement" ? s.expression : null;
    if (c?.type !== "CallExpression" || c.callee.type !== "Identifier" || c.callee.name !== "test") return [];
    const [a, fn] = c.arguments;
    const name = a?.type === "Literal" && typeof a.value === "string" ? a.value
      : a?.type === "TemplateLiteral" && !a.expressions.length ? a.quasis[0].value.cooked : null;
    return name === null ? [] : [{ name, code: fn ? text.slice(fn.start, fn.end) : "" }];
  });
}
export const testNames = (text) => testsIn(text).map((t) => t.name);

// The names of the tests in `after` that are new: main (`before`) has no test of that name, and
// the test checks something main's file doesn't (an assert or a wait that isn't there). A test
// only renamed, or trimmed (a check taken out), isn't new.
const squeeze = (line) => line.trim().replace(/\s+/g, " ");
const CHECK = /\bassert\b|\b(until|shown|gone)\(/;
export function newTests(before, after) {
  const names = new Set(testNames(before)), lines = new Set(before.split("\n").map(squeeze));
  return testsIn(after).filter((t) => !names.has(t.name) && t.code.split("\n").some((l) => CHECK.test(l) && !lines.has(squeeze(l))))
    .map((t) => t.name);
}

// What a test calls: foo(), x.foo(), new Foo(). What it calls is what it's about.
const NOT_THE_SUBJECT = new Set(["test", "assert", "equal", "deepEqual", "notEqual", "ok", "match", "doesNotMatch", "rejects",
  "throws", "until", "shown", "gone", "pause", "fakeClock", "advance", "map", "filter", "find", "some", "every", "push", "slice",
  "includes", "join", "split", "replace", "keys", "values", "entries", "from", "then", "get", "set", "has", "add", "delete",
  "forEach", "reduce", "sort", "querySelector", "querySelectorAll", "getAttribute", "dispatchEvent", "click", "parse", "stringify"]);
function walk(node, visit) {
  if (!node || typeof node.type !== "string") return;
  visit(node);
  for (const v of Object.values(node)) {
    if (Array.isArray(v)) for (const n of v) walk(n, visit);
    else if (v && typeof v.type === "string") walk(v, visit);
  }
}
export function calledNames(code) {
  const out = new Set();
  let tree;
  try { tree = acorn.parse(`(${code})`, PARSE); } catch { try { tree = acorn.parse(code, PARSE); } catch { return out; } }
  walk(tree, (n) => {
    if (n.type !== "CallExpression" && n.type !== "NewExpression") return;
    const c = n.callee, name = c.type === "Identifier" ? c.name : c.type === "MemberExpression" && !c.computed ? c.property.name : null;
    if (name && !NOT_THE_SUBJECT.has(name)) out.add(name);
  });
  return out;
}

// The lines (0 = the first) of the functions in a file that have one of these names: function
// foo() {}, const foo = () => {}, and foo() {} or foo: () => {} inside an object. A named function
// inside one of them counts only if it's named too (a factory that holds every other function,
// like createSupabaseAdapter, is just its own lines).
export function linesOfFunctions(text, names) {
  let tree;
  try { tree = acorn.parse(text, PARSE); } catch { return new Set(); }
  const isFn = (n) => n && /^(FunctionExpression|ArrowFunctionExpression)$/.test(n.type);
  const named = []; // [name, function node]
  walk(tree, (n) => {
    if (n.type === "FunctionDeclaration" && n.id) named.push([n.id.name, n]);
    else if (n.type === "VariableDeclarator" && n.id.type === "Identifier" && isFn(n.init)) named.push([n.id.name, n.init]);
    else if ((n.type === "Property" || n.type === "MethodDefinition") && !n.computed && isFn(n.value)) named.push([n.key.name ?? n.key.value, n.value]);
  });
  const lines = (fn) => Array.from({ length: fn.loc.end.line - fn.loc.start.line + 1 }, (_, i) => fn.loc.start.line - 1 + i);
  const out = new Set();
  for (const [name, fn] of named) {
    if (!names.has(name)) continue;
    const inner = new Set(named.filter(([, g]) => g !== fn && g.start > fn.start && g.end < fn.end).flatMap(([, g]) => lines(g)));
    for (const l of lines(fn)) if (!inner.has(l)) out.add(l);
  }
  return out;
}

// Node's --test-name-pattern for exactly these names: null runs every test, [] none (the file
// only loads). With "skip": --test-skip-pattern, every test but these.
export const namePatterns = (names, kind = "name") => (names === null || (kind === "skip" && !names.length) ? []
  : !names.length ? ["--test-name-pattern=(?!)"] : names.map((n) => `--test-${kind}-pattern=^${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));

// The lines of src the branch changed, from `git diff -U0`: Map file -> Set of lines (0 = first).
export function changedLines(diff) {
  const out = new Map();
  let file = null;
  for (const l of diff) {
    if (l.startsWith("+++ ")) {
      file = l.startsWith("+++ b/") ? l.slice(6) : null;
      if (file && !out.has(file)) out.set(file, new Set());
    } else if (file && l.startsWith("@@")) {
      const m = l.match(/\+(\d+)(?:,(\d+))?/), from = Number(m[1]), n = m[2] === undefined ? 1 : Number(m[2]);
      for (let i = 0; i < n; i++) out.get(file).add(from - 1 + i);
    }
  }
  return out;
}

// The order bugs are tried in: lines only a changed file's new tests run (`own`), then the
// functions the test calls by name (`called`), then lines the branch changed, then src files named
// after the test's feature, then files the test imports itself (what a unit test is about), then
// the rest; a fixed shuffle within each. A test that opens the whole page runs thousands of lines
// it doesn't check (starting the app, drawing Home), so those come last.
export function inOrder(bugs, testFile, changed = new Map(), imported = new Set(), own = new Map(), called = new Map()) {
  const key = (b) => createHash("sha256").update(`${testFile}|${b.file}|${b.start}|${b.to}`).digest("hex");
  const tier = (b) => (own.get(b.file)?.has(b.line) ? 0 : called.get(b.file)?.has(b.line) ? 1 : changed.get(b.file)?.has(b.line) ? 2
    : namedAlike(testFile, b.file) ? 3 : imported.has(b.file) ? 4 : 5);
  return bugs.map((b) => ({ b, tier: tier(b), k: key(b) }))
    .sort((x, y) => x.tier - y.tier || (x.k < y.k ? -1 : x.k > y.k ? 1 : 0)).map((x) => x.b);
}

// --- reading a run ----------------------------------------------------------------------------
// A test caught the bug: it failed on an assert, or on a wait for something that never happened
// (tests/wait.js until(), which every page wait uses).
export const caughtBy = (r) => !r.ok && r.failureType === "testCodeFailure" &&
  (r.causeName === "AssertionError" || r.causeCode === "ERR_ASSERTION" || /and it never happened/.test(r.message));

// "caught", "missed" (every test passed), or "unsure" (a crash, a time-out or a setup error).
export function outcome(rows, timedOut = false) {
  if (rows.some(caughtBy)) return "caught";
  if (timedOut || !rows.length || rows.some((r) => !r.ok)) return "unsure";
  return "missed";
}

// A file's verdict from its bugs' outcomes ("caught"/"missed"; unsure ones are not counted).
export function fileVerdict(counted) {
  if (!counted.length) return "unchecked";
  return counted.includes("caught") ? "passed" : "failed";
}

// The whole run: { ok, caught, counted, pct, problems }. A run fails when a file fails.
export function runVerdict(files) {
  const counted = files.flatMap((f) => f.outcomes), caught = counted.filter((o) => o === "caught").length;
  const pct = counted.length ? (100 * caught) / counted.length : 100;
  const problems = [
    ...files.filter((f) => f.verdict === "broken").map((f) => `${f.test} fails before any bug is planted: fix the test first`),
    ...files.filter((f) => f.verdict === "failed").map((f) => `${f.test} caught none of its ${f.outcomes.length} bugs`),
  ];
  return { ok: problems.length === 0, caught, counted: counted.length, pct, problems };
}

// --- running ----------------------------------------------------------------------------------
const git = (args, cwd = ROOT) => spawnSync("git", args, { cwd, encoding: "utf8" }).stdout.split("\n").filter(Boolean);

const isTest = (f) => /^tests\/(?!browser\/)[^/]+\/[^/]+\.test\.js$/.test(f) && existsSync(join(ROOT, f));
// Every new test on the branch: the test files it added (all their tests, only: null), then the
// changed files that have new tests (only: their names). Also used by repeat-new-tests.mjs.
export function newTestsOnBranch(base) {
  const hash = (f) => createHash("sha256").update(f).digest("hex");
  const byHash = (a, b) => (hash(a) < hash(b) ? -1 : 1);
  const added = git(["diff", "--name-only", "--diff-filter=A", base, "--", "tests"]).filter(isTest).sort(byHash)
    .map((test) => ({ test, only: null }));
  const changed = git(["diff", "--name-only", "--diff-filter=M", base, "--", "tests"]).filter(isTest).sort(byHash)
    .map((test) => ({ test, only: newTests(spawnSync("git", ["show", `${base}:${test}`], { cwd: ROOT, encoding: "utf8" }).stdout, readFileSync(join(ROOT, test), "utf8")) }))
    .filter((t) => t.only.length);
  return [...added, ...changed];
}
// What to check: [{ test, only }], only = the names of the new tests to run, or null for all of
// them. The files named, or the files the branch added (first), then the changed files that have
// new tests. base: where the branch left main (git merge-base), compared with the files on disk.
function testsToCheck(names, base) {
  if (names.length) return { tests: names.map((n) => ({ test: n.replace(/^\.\//, ""), only: null })).filter((t) => isTest(t.test)), left: [] };
  const all = newTestsOnBranch(base);
  return { tests: all.slice(0, RULES.maxFiles), left: all.slice(RULES.maxFiles).map((t) => t.test) };
}

// A copy of the repo (git's files, as they are on disk now) to plant bugs in.
function copyRepo() {
  const work = mkdtempSync(join(tmpdir(), "mm-mutants-"));
  for (const f of git(["ls-files", "--cached", "--others", "--exclude-standard"])) {
    if (!existsSync(join(ROOT, f))) continue; // deleted on disk, not yet in git
    mkdirSync(dirname(join(work, f)), { recursive: true });
    cpSync(join(ROOT, f), join(work, f));
  }
  symlinkSync(join(ROOT, "node_modules"), join(work, "node_modules"), "dir");
  return work;
}

function build(work) {
  const r = spawnSync(process.execPath, ["build.mjs"], { cwd: work, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`the build failed:\n${r.stderr}`);
  return readdirSync(join(work, "dist/site/assets")).find((n) => /^app\.[0-9a-f]+\.js$/.test(n));
}

function runTest(work, { test, only, skip = [] }, extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT; // or the run thinks a test runner is its parent and prints nothing readable
  if (!extra.NODE_V8_COVERAGE) delete env.NODE_V8_COVERAGE; // counting lines only on the first run
  const r = spawnSync(process.execPath, ["--test", "--test-force-exit", "--test-timeout=90000", `--test-reporter=${REPORTER}`, ...namePatterns(only), ...namePatterns(skip, "skip"), test],
    { cwd: work, encoding: "utf8", timeout: 180000, maxBuffer: 64 * 1024 * 1024, env });
  const rows = (r.stdout || "").split("\n").map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x && "ok" in x && !x.skip);
  return { rows, timedOut: Boolean(r.error) || r.signal !== null };
}

// Checks one test file (or its new tests) in the copy. Returns { test, only, verdict, outcomes,
// missed, dropped, note }.
function checkFile(work, { test, only }, changed, deadline) {
  const done = (verdict, extra = {}) => ({ test, only, verdict, outcomes: [], missed: [], dropped: 0, note: "", ...extra });
  const original = build(work);
  const v8 = join(work, ".cache/mutants-v8");
  rmSync(v8, { recursive: true, force: true });
  mkdirSync(v8, { recursive: true });
  const first = runTest(work, { test, only }, { NODE_V8_COVERAGE: v8 });
  if (outcome(first.rows, first.timedOut) !== "missed") return done("broken", { note: "fails before any bug is planted" });
  const packed = packedCode(work);
  const records = readdirSync(v8).flatMap((n) => JSON.parse(readFileSync(join(v8, n), "utf8")).result.map((s) => s.url));
  const opensPage = records.includes(packed.url);
  // The code a test runs: src, and the scripts it imports (a test of a tool, like this one, is
  // about the tool, not the page it happens to open).
  const files = [...srcFiles(work), ...readdirSync(join(work, "scripts")).filter((n) => n.endsWith(".mjs")).map((n) => `scripts/${n}`)];
  const imported = new Set(files.filter((f) => records.includes(pathToFileURL(join(work, f)).href)));
  const { ran } = lineSets(v8, packed, files, work);
  // A changed file's new tests: the lines only they run (not the file's other tests, nor the file
  // just loading) are what they add, so bugs go there first.
  const own = new Map();
  if (only) {
    const v8Others = join(work, ".cache/mutants-v8-others");
    rmSync(v8Others, { recursive: true, force: true });
    mkdirSync(v8Others, { recursive: true });
    runTest(work, { test, only: null, skip: only }, { NODE_V8_COVERAGE: v8Others });
    const others = lineSets(v8Others, packed, files, work).ran;
    for (const [file, lines] of ran) own.set(file, new Set([...lines].filter((l) => !others.get(file)?.has(l))));
  }
  // The functions the test (or its new tests) calls by name.
  const testText = readFileSync(join(work, test), "utf8");
  const codes = only ? testsIn(testText).filter((t) => only.includes(t.name)).map((t) => t.code) : [testText];
  const names = new Set(codes.flatMap((c) => [...calledNames(c)]));
  const bugs = [], called = new Map();
  for (const [file, lines] of ran) {
    if (!lines.size) continue;
    const text = readFileSync(join(work, file), "utf8"), byLine = bugsByLine(text);
    called.set(file, linesOfFunctions(text, names));
    for (const line of lines) for (const b of byLine.get(line) || []) bugs.push({ ...b, file, line });
  }
  if (!bugs.length) return done("unchecked", { note: "runs no src code a bug can be planted in" });

  const outcomes = [], missed = [];
  let dropped = 0, want = RULES.first;
  for (const bug of inOrder(bugs, test, changed, imported, own, called)) {
    if (outcomes.length >= want || Date.now() > deadline) break;
    const path = join(work, bug.file), text = readFileSync(path, "utf8"), changedText = plant(text, bug);
    if (!parses(changedText)) { dropped++; continue; }
    writeFileSync(path, changedText);
    try {
      if (opensPage && build(work) === original && !imported.has(bug.file)) { dropped++; continue; } // the page is the same
      const run = runTest(work, { test, only }), o = outcome(run.rows, run.timedOut);
      if (o === "unsure") { dropped++; continue; }
      outcomes.push(o);
      if (o === "missed") missed.push(bug);
      if (outcomes.length === RULES.first && !outcomes.includes("caught")) want = RULES.first + RULES.more;
    } finally {
      writeFileSync(path, text);
    }
  }
  const note = Date.now() > deadline ? "ran out of time" : outcomes.length < want ? "ran out of bugs to plant" : "";
  return done(fileVerdict(outcomes), { outcomes, missed, dropped, note });
}

function report(files, verdict, left) {
  const lines = ["## Mutation check (STANDARDS Tests 12)", "",
    "Small bugs planted in the code each new test file (or a changed file's new tests) runs, one at a time. Each must catch at least one.", "",
    "| Test file | Bugs | Caught | Result |", "| --- | --- | --- | --- |",
    ...files.map((f) => `| ${f.test}${f.only ? ` (${f.only.length} new ${f.only.length === 1 ? "test" : "tests"})`
      : ""} | ${f.outcomes.length} | ${f.outcomes.filter((o) => o === "caught").length} | ${f.verdict}${f.note ? ` (${f.note})` : ""} |`), ""];
  const missed = files.flatMap((f) => f.missed.map((b) => `- ${f.test} missed \`${b.from}\` → \`${b.to}\` at ${b.file}:${b.line + 1}`));
  if (missed.length) lines.push("Bugs no test caught:", ...missed, "");
  if (left.length) lines.push(`Not checked this time (at most ${RULES.maxFiles} files per run): ${left.join(", ")}`, "");
  lines.push(`Caught ${verdict.caught} of ${verdict.counted} (${verdict.pct.toFixed(0)}%; the aim is ${RULES.overall}%).`);
  if (verdict.problems.length) lines.push("", "Problems:", ...verdict.problems.map((p) => `- ${p}`));
  const text = lines.join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

function main(args) {
  const i = args.indexOf("--base"), against = i === -1 ? "origin/main" : args.splice(i, 2)[1];
  const base = git(["merge-base", against, "HEAD"])[0];
  if (!base) { console.error(`can't find where this branch left ${against} (git fetch it first)`); return 1; }
  const { tests, left } = testsToCheck(args, base);
  if (!tests.length) { console.log("No new tests: nothing to check."); return 0; }
  const changed = changedLines(git(["diff", "-U0", base, "--", "src"]));
  const work = copyRepo(), deadline = Date.now() + RULES.minutes * 60000;
  console.log(`Checking ${tests.length} test file(s) in ${work}`);
  try {
    const files = tests.map((t) => { const f = checkFile(work, t, changed, deadline); console.log(`${t.test}: ${f.verdict} ${f.outcomes.join(" ")} ${f.note}`); return f; });
    const verdict = runVerdict(files);
    report(files, verdict, left);
    return verdict.ok ? 0 : 1;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
