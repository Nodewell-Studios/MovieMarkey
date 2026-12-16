// STANDARDS Tests 3: a test never parks a bug. The code checker (eslint.config.js) refuses
// todo, skip and only in test files, as calls and as options; a test with other options (a
// timeout) is let through. standards.test.js counts the todo and skipped tests already there.
//
// If you do this: loosen the ban in eslint.config.js (say, drop "only" from it)
// Then this happens: this test fails, naming the line the checker let through.
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";

const ROOT = new URL("../..", import.meta.url).pathname;

test("Tests 3: the checker refuses todo, skip and only in a test file", async () => {
  const { ESLint } = await import("eslint");
  const code = ['import test from "node:test";', 'test.todo("a");', 'test.skip("b", () => {});', 'test.only("c", () => {});',
    'test("d", { todo: true }, () => {});', 'test("e", (t) => { t.skip(); });', 'test("f", { timeout: 5 }, () => {});'].join("\n") + "\n";
  const [result] = await new ESLint({ cwd: ROOT }).lintText(code, { filePath: join(ROOT, "tests/parked-check.test.js") });
  const parked = result.messages.filter((m) => m.ruleId === "no-restricted-syntax");
  assert.deepEqual(parked.map((m) => m.line), [2, 3, 4, 5, 6], "todo, skip and only are refused; a timeout is not");
  assert.ok(parked.every((m) => m.message.includes("Linear issue")), "the message says where a known bug lives");
});
