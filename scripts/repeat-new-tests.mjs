// New tests run 3 more times on their pull request (STANDARDS Tests 11; Titus's yes, Dec 14 2026).
// A flaky test passes most runs and fails now and then, so one green run on a pull request can
// hide it, and it only shows later as a red run on main. Running each new test 3 more times
// finds most of them before they land.
//
//   node scripts/repeat-new-tests.mjs                      the new tests on this branch
//   node scripts/repeat-new-tests.mjs tests/x.test.js ...  these test files, all of them
//   (--base <git ref>: what "new" is measured against, origin/main by default)
//
// "New" means what the mutation check means (scripts/mutation-check.mjs newTestsOnBranch): every
// test in a file the branch added, and in a file it changed, the tests main doesn't have.
//
// If you do this: run a failed test again until it passes, and call that green
// Then this happens: the flaky test lands, and main goes red on some later run (Tests 10 forbids
// this). Here one red run of the three is enough to fail: fix the test.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { newTestsOnBranch, namePatterns } from "./mutation-check.mjs";

const ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
export const TIMES = 3;

// The names of the tests that failed, from Node's TAP output. A line naming the file itself (it
// failed to load, or crashed) isn't a test's name, so it is left out.
export function failedNames(tap) {
  return [...tap.matchAll(/^\s*not ok \d+ - (.+?)(?: # .*)?$/gm)].map((m) => m[1].trim()).filter((n) => !/\.test\.js$/.test(n));
}

// rows: [{ test, only, runs: [[] | ["a failed test", ...], ...] }] -> { ok, lines } for the report.
export function verdict(rows) {
  const lines = ["## New tests, 3 more runs (STANDARDS Tests 11)", ""];
  if (!rows.length) return { ok: true, lines: [...lines, "No new tests: nothing to run again."] };
  lines.push(`| Test file | ${rows[0].runs.map((_, i) => `Run ${i + 1}`).join(" | ")} |`, `| --- |${rows[0].runs.map(() => " --- |").join("")}`);
  for (const r of rows) {
    const what = r.only ? ` (${r.only.length} new tests)` : "";
    lines.push(`| ${r.test}${what} | ${r.runs.map((f) => (f.length ? "failed" : "passed")).join(" | ")} |`);
  }
  const flaky = rows.filter((r) => r.runs.some((f) => f.length));
  if (!flaky.length) return { ok: true, lines: [...lines, "", `Every new test passed all ${TIMES} runs.`] };
  lines.push("", "Failed on some runs and not others: a flaky test. Make it wait for the thing, not a time (tests/wait.js).");
  for (const r of flaky) {
    const names = [...new Set(r.runs.flat())];
    lines.push(`- ${r.test}: ${names.join("; ")}`);
  }
  return { ok: false, lines };
}

function runOnce({ test, only }) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // or the run thinks a test runner is its parent and prints nothing readable
  const r = spawnSync(process.execPath, ["--test", "--test-force-exit", "--test-timeout=300000", "--test-reporter=tap", ...namePatterns(only), test],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, env });
  if (r.status === 0) return [];
  const names = failedNames(r.stdout || "");
  return names.length ? names : [`the file stopped (${r.signal || `exit ${r.status}`})`];
}

function main(args) {
  const i = args.indexOf("--base"), against = i === -1 ? "origin/main" : args.splice(i, 2)[1];
  const git = (a) => spawnSync("git", a, { cwd: ROOT, encoding: "utf8" }).stdout.trim();
  const base = git(["merge-base", against, "HEAD"]);
  if (!base && !args.length) { console.error(`can't find where this branch left ${against} (git fetch it first)`); return 1; }
  const tests = args.length ? args.map((test) => ({ test, only: null })) : newTestsOnBranch(base);
  if (tests.length) {
    const b = spawnSync(process.execPath, ["build.mjs"], { cwd: ROOT, encoding: "utf8" });
    if (b.status !== 0) { console.error(`the build failed:\n${b.stderr}`); return 1; }
  }
  // Round by round (every file once, then again), so two runs of one file aren't back to back.
  const rows = tests.map((t) => ({ ...t, runs: [] }));
  for (let round = 1; round <= TIMES; round++) {
    for (const row of rows) {
      row.runs.push(runOnce(row));
      console.log(`run ${round}: ${row.test} ${row.runs.at(-1).length ? "failed" : "passed"}`);
    }
  }
  const { ok, lines } = verdict(rows);
  const text = lines.join("\n");
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  return ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
