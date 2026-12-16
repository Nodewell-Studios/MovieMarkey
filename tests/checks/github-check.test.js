// scripts/github-check.mjs, fed made-up workflows, so each check is proven to notice the break
// it's for. tests/checks/standards.test.js runs the same checks on the real workflows.
import test from "node:test";
import assert from "node:assert/strict";
import * as gh from "../../scripts/github-check.mjs";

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

test("startsOnlyForSomePaths: paths under on: count; paths inside a job don't", () => {
  assert.equal(gh.startsOnlyForSomePaths("on:\n  pull_request:\n    paths: [\"tests/**\"]\npermissions: {}\n"), true);
  assert.equal(gh.startsOnlyForSomePaths("on:\n  push:\n    paths-ignore: [\"docs/**\"]\njobs:\n"), true);
  assert.equal(gh.startsOnlyForSomePaths(WORKFLOW), false);
  assert.equal(gh.startsOnlyForSomePaths("on:\n  pull_request:\njobs:\n  a:\n    with:\n      paths: x\n"), false);
});

test("prTextProblems: a Linear issue and a Suggestions heading; Dependabot is let off", () => {
  const good = "Linear: NOD-543\n\n## What changes\n\n## Suggestions\n\n- None";
  assert.deepEqual(gh.prTextProblems(good, "someone"), []);
  assert.equal(gh.prTextProblems("## Suggestions\n- x", "someone").length, 1, "no Linear issue");
  assert.equal(gh.prTextProblems("NOD-1, and suggestions inside a sentence", "someone").length, 1, "Suggestions must be a heading");
  assert.equal(gh.prTextProblems(null, "someone").length, 2, "an empty description misses both");
  assert.deepEqual(gh.prTextProblems("Bumps eslint", "dependabot[bot]"), []);
});

test("untidy: lonely old branches and quiet pull requests; main, bots and fresh ones are fine", () => {
  const now = Date.UTC(2026, 11, 31);
  const day = 24 * 60 * 60 * 1000;
  const branches = [
    { name: "main", at: now - 90 * day },
    { name: "movie-bot-data", at: now - 30 * day },
    { name: "old-draft", at: now - 15 * day },
    { name: "fresh", at: now - 2 * day },
    { name: "waiting", at: now - 20 * day },
  ];
  const prs = [{ number: 7, head: "waiting", updatedAt: now - 8 * day }, { number: 8, head: "fresh", updatedAt: now - day }];
  assert.deepEqual(gh.untidy(branches, prs, now), [
    "branch old-draft: no open pull request, last changed 15 days ago (delete it)",
    "pull request #7: no update for 8 days (merge it, close it or say why it waits)",
  ]);
  assert.deepEqual(gh.untidy([{ name: "edge", at: now - 14 * day }], [], now), [], "exactly 14 days is still fine");
});

test("branchesToClean: merged with nothing after, or old and lonely; never main, bots or open ones", () => {
  const now = Date.UTC(2026, 11, 31);
  const day = 24 * 60 * 60 * 1000;
  const branches = [
    { name: "main", sha: "m", at: now - day },
    { name: "tmdb-scores-data", sha: "t", at: now - 40 * day },
    { name: "merged", sha: "a1", at: now - day },
    { name: "merged-then-more", sha: "b2", at: now - day },
    { name: "old-draft", sha: "c1", at: now - 20 * day },
    { name: "open", sha: "d1", at: now - 30 * day },
  ];
  const merged = [{ head: "merged", sha: "a1" }, { head: "merged-then-more", sha: "b1" }, { head: "main", sha: "m" }, { head: "open", sha: "d1" }];
  assert.deepEqual(gh.branchesToClean(branches, [{ head: "open" }], merged, now), ["merged", "old-draft"]);
});
