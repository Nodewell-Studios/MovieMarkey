// The catch-up for a dropped Tests run on main (scripts/tests-catch-up.mjs, STANDARDS Tests 11):
// when a new run is needed, and that the workflow stays apart from Tests.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_HOURS, verdict } from "../../scripts/tests-catch-up.mjs";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const ago = (hours, event = "schedule") => ({ event, created_at: new Date(NOW - hours * 3600000).toISOString() });

test("a run under 5 hours old means nothing to catch up; over 5 hours means start one", () => {
  assert.equal(MAX_HOURS, 5);
  assert.equal(verdict([ago(2.6)], NOW).start, false);
  assert.equal(verdict([ago(5.5)], NOW).start, true);
  assert.match(verdict([ago(8.6)], NOW).text, /8\.6 hours ago/);
});

test("a pull request's run doesn't count, a run on main of any kind does, and no run at all starts one", () => {
  assert.equal(verdict([ago(1, "pull_request"), ago(7, "push")], NOW).start, true, "the pull request run is skipped");
  assert.equal(verdict([ago(1, "push"), ago(30)], NOW).start, false, "a push to main counts as a run");
  assert.equal(verdict([], NOW).start, true);
});

test("the workflow is its own file, at other times than Tests, and may only start Tests", () => {
  const yml = readFileSync(new URL("../../.github/workflows/tests-catch-up.yml", import.meta.url), "utf8");
  const tests = readFileSync(new URL("../../.github/workflows/test.yml", import.meta.url), "utf8");
  assert.match(yml, /\npermissions:\n {2}actions: write /);
  assert.match(yml, /cron: "\d+ 3,9,15,21 \* \* \*"/, "three hours after Tests' 0, 6, 12 and 18");
  assert.match(tests, /cron: "\d+ \*\/6 \* \* \*"/);
  assert.match(tests, /\n {2}workflow_dispatch:/, "Tests can be started by hand, which is how the catch-up starts it");
  assert.doesNotMatch(tests, /\n {2}catch-up:/, "the catch-up is no job of Tests: a red one must never stop publishing");
});
