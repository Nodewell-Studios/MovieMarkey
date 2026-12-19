// scripts/live-check.mjs and .github/workflows/live-check.yml (NOD-553, STANDARDS Tests 14): the
// steps run in order, a broken gate skips what needs it, clearing up always happens, and only the
// sign-in step ever gets the secret key.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runSteps, report, clearBoth, coreSteps, MOVIE } from "../../scripts/live-check.mjs";

const ok = (name, extra = {}) => ({ name, run: async () => {}, ...extra });
const broken = (name, extra = {}) => ({ name, run: async () => { throw new Error(`${name} broke`); }, ...extra });

test("a broken step doesn't stop the others; a broken gate skips the rest; clearing up always runs", async () => {
  let cleared = 0;
  const cleanup = async () => { cleared++; };
  const one = await runSteps([ok("Mark"), broken("React"), ok("Unfriend")], cleanup);
  assert.deepEqual(one.map((r) => r.ok), [true, false, true, true]);
  assert.equal(one[1].why, "React broke");
  const two = await runSteps([broken("Friend", { gate: true }), ok("Mark")], cleanup);
  assert.deepEqual(two.map((r) => r.ok), [false, null, true]);
  assert.equal(cleared, 2);
  const three = await runSteps([ok("Mark")], async () => { throw new Error("left a review"); });
  assert.deepEqual(three.at(-1), { name: "Clear up", ok: false, why: "left a review" });
});

test("the summary says how many actions are broken, and why", () => {
  assert.match(report([{ name: "Mark", ok: true }]), /Every core action works/);
  const text = report([{ name: "React", ok: false, why: "refused" }, { name: "Unfriend", ok: null, why: "skipped" }]);
  assert.match(text, /1 core action broken/);
  assert.match(text, /\| ❌ \| React \| refused \|/);
  assert.match(text, /\| ⏭️ \| Unfriend \| skipped \|/);
});

// A made-up account whose saves are written down. `refuse` makes one kind of save fail.
function fakeAccount(id, log, refuse = "") {
  const chain = (what) => {
    const q = { eq: () => q, then: (res) => Promise.resolve({ error: what === refuse ? { message: "nope" } : null }).then(res) };
    log.push(`${id}:${what}`);
    return q;
  };
  return {
    id,
    client: { from: (table) => ({ delete: () => chain(`delete ${table}`) }) },
    db: {
      unreact: async (_me, r) => { log.push(`${id}:unreact ${r.target}`); },
      saveReview: async (_me, movie, review) => { log.push(`${id}:review ${movie} ${review}`); },
      saveMe: async (_me, _doc, changes) => { log.push(`${id}:entry ${JSON.stringify(changes.entries)}`); },
    },
  };
}

test("clearing up takes off both reactions, the review, the movie and both friend links, even if one part fails", async () => {
  const log = [];
  await assert.rejects(clearBoth(fakeAccount("a", log, "delete friendships"), fakeAccount("b", log)), /some of it stayed: nope/);
  assert.deepEqual(log, [
    "b:unreact review", "b:unreact mark", `a:review ${MOVIE} null`, `a:entry {"${MOVIE}":null}`,
    "a:delete friendships", "b:delete friendships",
  ]);
});

test("the core steps cover friend, mark, rate, review, react and unfriend, and the friend steps are gates", () => {
  const steps = coreSteps({ id: "a" }, { id: "b" });
  const names = steps.map((s) => s.name).join(" | ");
  for (const word of ["friend request", "Accept", "Watched", "Rate", "review", "React to the review", "React to the mark", "Unfriend"]) assert.ok(names.includes(word), word);
  assert.deepEqual(steps.filter((s) => s.gate).map((s) => s.name), ["Send a friend request", "Accept it (now friends)", "Mark a movie Watched (the friend sees it)"]);
});

test("the workflow: after each publish and daily, never on a pull request, and the key only in the step before npm ci", () => {
  const yml = readFileSync(new URL("../../.github/workflows/live-check.yml", import.meta.url), "utf8");
  assert.match(yml, /workflow_run:\n\s+workflows: \[Publish website\]/);
  assert.match(yml, /\n {2}schedule:/);
  assert.doesNotMatch(yml, /\n {2}pull_request/, "no pull request trigger");
  const steps = yml.split(/\n {6}- /);
  const withKey = steps.filter((s) => s.includes("secrets.LIVE_TEST_KEY"));
  assert.equal(withKey.length, 1, "one step gets the key");
  assert.match(withKey[0], /run: node scripts\/live-sessions\.mjs$/m);
  assert.ok(steps.indexOf(withKey[0]) < steps.findIndex((s) => /run: npm ci/.test(s)), "the key step runs before npm ci");
  const pub = readFileSync(new URL("../../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.match(pub, /^name: Publish website$/m, "the name it waits for");
});
