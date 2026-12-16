// New tests run 3 more times on their pull request (scripts/repeat-new-tests.mjs, STANDARDS
// Tests 11): reading which tests failed, and the verdict, where one red run of three is a fail.
import test from "node:test";
import assert from "node:assert/strict";
import { TIMES, failedNames, verdict } from "../../scripts/repeat-new-tests.mjs";

const TAP = `TAP version 13
# Subtest: works
ok 1 - works
# Subtest: breaks now and then
not ok 2 - breaks now and then
  ---
  error: 'no'
  ...
# Subtest: parent
    # Subtest: child fails
    not ok 1 - child fails
not ok 3 - parent
not ok 4 - waits # TODO
not ok 1 - tests/tabs/home-taps.test.js
`;

test("the failed tests are read from Node's TAP output, a file's own line left out", () => {
  assert.deepEqual(failedNames(TAP), ["breaks now and then", "child fails", "parent", "waits"]);
  assert.deepEqual(failedNames("ok 1 - all good\n"), []);
});

test("three runs each; one red run of the three fails the check and names the flaky test", () => {
  assert.equal(TIMES, 3);
  const green = verdict([{ test: "tests/a.test.js", only: null, runs: [[], [], []] }]);
  assert.equal(green.ok, true);
  assert.match(green.lines.join("\n"), /\| tests\/a\.test\.js \| passed \| passed \| passed \|/);
  assert.match(green.lines.at(-1), /passed all 3 runs/);

  const flaky = verdict([
    { test: "tests/a.test.js", only: null, runs: [[], [], []] },
    { test: "tests/b.test.js", only: ["new one", "other"], runs: [[], ["new one"], ["new one"]] },
  ]);
  assert.equal(flaky.ok, false);
  const text = flaky.lines.join("\n");
  assert.match(text, /\| tests\/b\.test\.js \(2 new tests\) \| passed \| failed \| failed \|/);
  assert.match(text, /- tests\/b\.test\.js: new one$/m, "named once, not once per run");
  assert.doesNotMatch(text, /- tests\/a\.test\.js/);
});

test("no new tests: nothing to run, and that's a pass", () => {
  const none = verdict([]);
  assert.equal(none.ok, true);
  assert.match(none.lines.at(-1), /No new tests/);
});
