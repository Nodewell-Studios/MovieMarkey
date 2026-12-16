// scripts/github-check.mjs, fed made-up workflows, so each check is proven to notice the break
// it's for. tests/standards.test.js runs the same checks on the real workflows.
import test from "node:test";
import assert from "node:assert/strict";
import * as gh from "../scripts/github-check.mjs";

const WORKFLOW = `name: Tests
on: [pull_request]
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - run: npm test
  slow:
    runs-on: ubuntu-latest
    steps:
      - run: git push origin movie-bot-data
  shared:
    uses: ./.github/workflows/other.yml
`;

test("jobsOf: each job under jobs:, by name", () => {
  assert.deepEqual(gh.jobsOf(WORKFLOW).map(([name]) => name), ["test", "slow", "shared"]);
  assert.deepEqual(gh.jobsOf("name: nothing\n"), []);
});

test("namesRights: permissions at the top, not only inside a job", () => {
  assert.equal(gh.namesRights(WORKFLOW), true);
  assert.equal(gh.namesRights("jobs:\n  a:\n    permissions:\n      contents: read\n"), false);
});

test("jobsWithoutLimit: a job with no timeout-minutes; a called workflow is fine", () => {
  assert.deepEqual(gh.jobsWithoutLimit(WORKFLOW), ["slow"]);
});

test("pushesToMain: main, HEAD or no branch at all count; a bot's own branch doesn't", () => {
  assert.deepEqual(gh.pushesToMain(WORKFLOW), []);
  const bad = ["git push", "git push origin", "git push --force origin main", "git push origin HEAD:main", "git push -f"];
  assert.deepEqual(gh.pushesToMain(bad.map((l) => `          ${l}`).join("\n")), bad);
  assert.deepEqual(gh.pushesToMain('git push --force "https://x@github.com/r.git" movie-bot-data'), []);
});

test("weeklyUpdates: the kinds Dependabot checks every week", () => {
  const config = "version: 2\nupdates:\n  - package-ecosystem: npm\n    schedule:\n      interval: weekly\n  - package-ecosystem: github-actions\n    schedule:\n      interval: monthly\n";
  assert.deepEqual(gh.weeklyUpdates(config), ["npm"]);
});
