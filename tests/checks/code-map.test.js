// docs/code-map.md lists every code file under src/ with one line on what it's for.
//
// If you do this: add, rename or delete a file in src/ (or change its top comment)
// Then this happens: this test fails until you run `npm run code-map`, so the map never
// names a file that's gone or misses a new one (STANDARDS 9.1).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { codeMap, firstLine } from "../../scripts/code-map.mjs";

test("docs/code-map.md is up to date (run `npm run code-map`)", () => {
  assert.equal(readFileSync(new URL("../../docs/code-map.md", import.meta.url), "utf8"), codeMap());
});

test("a file's line is the first sentence of its top comment", () => {
  assert.equal(firstLine("// Starter tips: what a tab is for. More words.\n// And more.\nimport x"), "Starter tips: what a tab is for.");
  assert.equal(firstLine("/* Glass pop-outs: ONE look\n   for everything. Same family. */\n.a{}"), "Glass pop-outs: ONE look for everything.");
  assert.equal(firstLine("import x from \"y\";\n"), "(no description yet)");
});
