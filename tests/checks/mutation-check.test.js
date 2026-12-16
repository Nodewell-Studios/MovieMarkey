// The mutation check (scripts/mutation-check.mjs, STANDARDS Tests 12): which bugs it plants,
// the order it tries them in, how it reads a test run, and when it fails. The real runs happen on
// GitHub, on pull requests that touch tests/ (.github/workflows/mutation.yml).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bugsByLine, plant, parses, inOrder, namedAlike, changedLines, caughtBy, outcome, fileVerdict, runVerdict, testNames, newTests, namePatterns, calledNames, linesOfFunctions,
  RULES } from "../../scripts/mutation-check.mjs";

const ROOT = new URL("../..", import.meta.url).pathname;
const shown = (bugs = []) => bugs.map((b) => `${b.from} -> ${b.to}`);

test("bugs go in the code, never inside strings, templates, comments or patterns", () => {
  const text = [
    "const a = b === c && d < 3; // x === y",
    'const s = "e === f || g";',
    "const t = `<div>${a > 1}</div>`;",
    "const u = /a+b/.test(s) ? -1 : true;",
    "let i = 0; i++; i += 2;",
  ].join("\n");
  const lines = bugsByLine(text);
  assert.deepEqual(shown(lines.get(0)), ["=== -> !==", "&& -> ||", "< -> >=", "3 -> 4"]);
  assert.equal(lines.get(1), undefined, "nothing inside a string");
  assert.deepEqual(shown(lines.get(2)), ["> -> <=", "1 -> 2"], "inside ${...} is code; the <div> around it is not");
  assert.deepEqual(shown(lines.get(3)), ["- -> +", "1 -> 2", "true -> false"], "the pattern /a+b/ is left alone");
  assert.deepEqual(shown(lines.get(4)), ["0 -> 1", "2 -> 3"], "++ and += are not swapped");
  assert.equal(plant(text, lines.get(0)[0]).split("\n")[0], "const a = b !== c && d < 3; // x === y");
  assert.equal(bugsByLine("const = ;").size, 0, "a file that doesn't parse gives no bugs");
});

test("a planted bug that breaks the code is thrown away before anything runs", () => {
  assert.equal(parses("export const f = (a) => a + 1;"), true);
  assert.equal(parses("export const f = (a) => a +;"), false);
});

test("lines only the new tests run come first, then the lines a branch changed, then the files named after the test, then its imports", () => {
  const bug = (file, line, start) => ({ file, line, start, to: "x" });
  const bugs = [bug("src/ui/app/app.js", 3, 30), bug("src/logic/recap.js", 9, 90), bug("src/ui/views/recap.js", 1, 10), bug("src/logic/taste.js", 5, 50), bug("src/ui/app/app.js", 7, 70)];
  const changed = new Map([["src/ui/app/app.js", new Set([7])]]);
  const order = inOrder(bugs, "tests/tabs/recap.test.js", changed, new Set(["src/logic/taste.js"])).map((b) => `${b.file}:${b.line}`);
  assert.equal(order[0], "src/ui/app/app.js:7", "a changed line first");
  assert.deepEqual(order.slice(1, 3).sort(), ["src/logic/recap.js:9", "src/ui/views/recap.js:1"], "then files named like the test");
  assert.equal(order[3], "src/logic/taste.js:5", "then a file the test imports");
  assert.equal(order[4], "src/ui/app/app.js:3", "the rest last");
  assert.deepEqual(inOrder([...bugs].reverse(), "tests/tabs/recap.test.js", changed, new Set(["src/logic/taste.js"])).map((b) => `${b.file}:${b.line}`), order,
    "the same bugs come in the same order every time");
  const own = new Map([["src/logic/taste.js", new Set([5])]]);
  assert.equal(inOrder(bugs, "tests/tabs/recap.test.js", changed, new Set(), own)[0].file, "src/logic/taste.js", "a line only the new tests run goes before everything");
});

test("a file is named after a test when a word of one is the other", () => {
  assert.equal(namedAlike("tests/tabs/home-in-steps.test.js", "src/ui/views/home.js"), true);
  assert.equal(namedAlike("tests/tabs/stats.test.js", "src/ui/stats-events.js"), true);
  assert.equal(namedAlike("tests/tabs/library.test.js", "src/logic/library.js"), true);
  assert.equal(namedAlike("tests/tabs/library.test.js", "src/ui/app/app.js"), false);
  assert.equal(namedAlike("tests/logic/logic.test.js", "src/logic/for-you/recommend.js"), false, "a folder name doesn't count");
  assert.equal(namedAlike("tests/checks/visible-check.test.js", "scripts/visible-check.mjs"), true, "a test of a tool is about the tool");
});

test("the changed lines are read from git diff -U0", () => {
  const diff = [
    "diff --git a/src/ui/app/app.js b/src/ui/app/app.js", "--- a/src/ui/app/app.js", "+++ b/src/ui/app/app.js",
    "@@ -10,2 +10,3 @@ function x() {", "+a", "+b", "+c", "@@ -40 +41 @@", "+d",
    "diff --git a/src/old.js b/src/old.js", "--- a/src/old.js", "+++ /dev/null", "@@ -1,3 +0,0 @@",
  ];
  const lines = changedLines(diff);
  assert.deepEqual([...lines.get("src/ui/app/app.js")], [9, 10, 11, 40]);
  assert.equal(lines.has("src/old.js"), false, "a deleted file has no lines");
});

test("only a failed assert, or a wait for something that never happened, counts as catching a bug", () => {
  const row = (over) => ({ ok: false, failureType: "testCodeFailure", causeName: "Error", causeCode: null, message: "", ...over });
  assert.equal(caughtBy(row({ causeName: "AssertionError", causeCode: "ERR_ASSERTION" })), true);
  assert.equal(caughtBy(row({ message: "waited 10 s for the movie sheet, and it never happened" })), true);
  assert.equal(caughtBy(row({ causeName: "TypeError", message: "Cannot read properties of null" })), false, "a crash proves nothing");
  assert.equal(caughtBy(row({ failureType: "testTimeoutFailure", causeName: "AssertionError" })), false, "nor does a time-out");
  assert.equal(caughtBy({ ok: true }), false);
  assert.equal(outcome([{ ok: true }, row({ causeName: "AssertionError" })]), "caught");
  assert.equal(outcome([{ ok: true }, { ok: true }]), "missed");
  assert.equal(outcome([{ ok: true }, row({ causeName: "TypeError" })]), "unsure");
  assert.equal(outcome([{ ok: true }], true), "unsure", "a run that was stopped proves nothing");
  assert.equal(outcome([]), "unsure", "nor does a file that ran no tests");
});

test("a file fails when it catches none of its bugs; one failed file fails the run", () => {
  assert.deepEqual(RULES, { first: 3, more: 3, overall: 60, maxFiles: 10, minutes: 15 });
  assert.equal(fileVerdict(["missed", "missed", "caught"]), "passed");
  assert.equal(fileVerdict(["missed", "missed", "missed", "missed", "missed", "missed"]), "failed");
  assert.equal(fileVerdict([]), "unchecked");
  const files = [
    { test: "tests/a.test.js", verdict: "passed", outcomes: ["caught", "missed", "missed"] },
    { test: "tests/b.test.js", verdict: "unchecked", outcomes: [] },
  ];
  assert.deepEqual(runVerdict(files), { ok: true, caught: 1, counted: 3, pct: 100 / 3, problems: [] });
  const bad = runVerdict([...files, { test: "tests/c.test.js", verdict: "failed", outcomes: Array(6).fill("missed") }]);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.problems, ["tests/c.test.js caught none of its 6 bugs"]);
  assert.match(runVerdict([{ test: "tests/d.test.js", verdict: "broken", outcomes: [] }]).problems[0], /fails before any bug is planted/);
});

test("in a changed file a test is new when its name and one of its checks are: a tidy-up's edits aren't", () => {
  const main = [
    'import test from "node:test";',
    'test("keeps", () => {\n  assert.equal(a(), 1);\n});',
    'test("old name", () => {\n  assert.equal(b(), 2);\n  assert.equal(gone(), 3);\n});',
    "for (const x of [1]) test(`loop ${x}`, () => {});",
  ].join("\n");
  const branch = [
    'import test from "node:test";',
    'test("keeps", () => {\n  assert.equal(a(), 10);\n});', // the same name, a check changed: edited, not new
    "test(`new name`, () => {\n    assert.equal(b(),   2);\n});", // renamed and trimmed: every check is on main
    'test("can\'t (yet) [1]", () => {\n  assert.equal(c(), 4);\n});', // a new name and a new check
    'test("no checks", () => { c(); });',
    "for (const x of [1, 2]) test(`loop ${x}`, () => {});",
  ].join("\n");
  assert.deepEqual(testNames(main), ["keeps", "old name"], "a name built in a loop isn't counted");
  assert.deepEqual(newTests(main, branch), ["can't (yet) [1]"]);
  assert.deepEqual(testNames("not ( javascript"), []);
});

test("bugs go first in the functions a test calls, not every function its factory holds", () => {
  assert.deepEqual([...calledNames("async () => { const a = await make(db).names(ids); assert.equal(a.x, 1); [1].map(f); new Thing(); }")].sort(),
    ["Thing", "make", "names"], "what it calls, minus the test's own tools and everyday array methods");
  const src = [
    "export function make(db) {", //            0
    "  let ready = false;", //                  1
    "  return {", //                            2
    "    names(ids) {", //                      3
    "      return ids.length > 0;", //          4
    "    },", //                                5
    "    other() { return 1 + 1; },", //        6
    "  };", //                                  7
    "}", //                                     8
    "const helper = () => 2;", //               9
  ].join("\n");
  assert.deepEqual([...linesOfFunctions(src, new Set(["make", "names"]))].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 7, 8],
    "make's own lines and names(); other() and helper aren't called");
  const bug = (line) => ({ file: "src/x.js", line, start: line, to: "x" });
  const order = inOrder([bug(6), bug(4)], "tests/y.test.js", new Map([["src/x.js", new Set([6])]]), new Set(), new Map(), new Map([["src/x.js", new Set([4])]]));
  assert.deepEqual(order.map((b) => b.line), [4, 6], "a called function before a changed line");
});

test("only the new tests run: their names become exact patterns", () => {
  const dir = mkdtempSync(join(tmpdir(), "mm-names-"));
  try {
    writeFileSync(join(dir, "sample.test.mjs"), [
      'import test from "node:test";',
      'test("can\'t (yet) [1]", () => {});',
      'test("can\'t (yet) [1] too", () => {});',
      'test("other", () => {});',
    ].join("\n"));
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const names = (patterns) => spawnSync(process.execPath, ["--test", `--test-reporter=${join(ROOT, "scripts/mutation-reporter.mjs")}`, ...patterns, "sample.test.mjs"], { cwd: dir, encoding: "utf8",
      env })
      .stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l).name);
    assert.deepEqual(names(namePatterns(["can't (yet) [1]"])), ["can't (yet) [1]"]);
    assert.deepEqual(names(namePatterns(null)), ["can't (yet) [1]", "can't (yet) [1] too", "other"], "null: every test");
    assert.ok(!names(namePatterns([])).some((n) => /yet|other/.test(n)), "[]: no test runs, the file only loads");
    assert.deepEqual(names(namePatterns(["can't (yet) [1]"], "skip")), ["can't (yet) [1] too", "other"], "skip: every test but these");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the reporter tells an assert that caught a bug from a crash", () => {
  const dir = mkdtempSync(join(tmpdir(), "mm-reporter-"));
  try {
    writeFileSync(join(dir, "sample.test.mjs"), [
      'import test from "node:test";',
      'import assert from "node:assert/strict";',
      'test("adds", () => assert.equal(1 + 1, 3));',
      'test("crashes", () => { null.x; });',
      'test("passes", () => {});',
    ].join("\n"));
    // If you do this: leave NODE_TEST_CONTEXT in the child's environment
    // Then this happens: the child thinks this runner is its parent and prints nothing readable.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const run = spawnSync(process.execPath, ["--test", `--test-reporter=${join(ROOT, "scripts/mutation-reporter.mjs")}`, "sample.test.mjs"], { cwd: dir, encoding: "utf8", env });
    const rows = run.stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    assert.deepEqual(rows.map((r) => [r.name, r.ok, caughtBy(r)]), [["adds", false, true], ["crashes", false, false], ["passes", true, false]]);
    assert.equal(outcome(rows), "caught");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
