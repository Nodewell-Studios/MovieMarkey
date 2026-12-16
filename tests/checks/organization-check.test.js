// scripts/organization-check.mjs, fed small made-up repos, so each check is proven to notice the
// break it's for. tests/checks/standards.test.js runs the same checks on the real repo.
import test from "node:test";
import assert from "node:assert/strict";
import * as org from "../../scripts/organization-check.mjs";

test("layerOf: the top folder under src, or nothing for entry pages and other folders", () => {
  assert.equal(org.layerOf("src/ui/views/home.js"), "ui");
  assert.equal(org.layerOf("src/data/movies.js"), "data");
  assert.equal(org.layerOf("src/public/u.js"), "");
  assert.equal(org.layerOf("scripts/ui/x.js"), "");
});

test("importsOf: relative imports, as paths from the repo root", () => {
  const imports = org.importsOf({
    "src/ui/a.js": `import { x } from "../logic/b.js";\nimport y from "./c.js";\nexport { z } from "../store/d.js";\nconst e = await import("../shared/e.js");\nimport "node:fs";`,
  });
  assert.deepEqual(imports["src/ui/a.js"], ["src/logic/b.js", "src/ui/c.js", "src/store/d.js", "src/shared/e.js"]);
});

test("layerBreaks: only imports that point up a layer count, per file", () => {
  const breaks = org.layerBreaks({
    "src/data/a.js": ["src/logic/x.js", "src/ui/y.js", "src/data/b.js"],
    "src/logic/b.js": ["src/data/a.js", "src/logic/c.js"],
    "src/store/c.js": ["src/shared/x.js", "src/logic/x.js"],
    "src/shared/d.js": ["src/store/c.js"],
    "src/public/u.js": ["src/ui/y.js"],
  });
  assert.deepEqual(breaks, { "src/data/a.js": 2, "src/shared/d.js": 1 });
});

test("importLoops: a circle is found, a chain isn't", () => {
  assert.deepEqual(org.importLoops({ a: ["b"], b: ["c"], c: [] }), []);
  assert.deepEqual(org.importLoops({ a: ["b"], b: ["c"], c: ["a"] }), ["a > b > c > a"]);
});

const block = Array.from({ length: 6 }, (_, i) => `const value${i} = compute(previous${i}, "a long enough string to count");`).join("\n");

test("copiedBlocks: 6 shared code lines in two files are found; comments, imports and brackets aren't", () => {
  assert.deepEqual(org.copiedBlocks({ "a.js": block, "b.js": `// other\n${block}\n}` }), ["a.js + b.js"]);
  assert.deepEqual(org.copiedBlocks({ "a.js": block, "b.js": block.split("\n").slice(1).join("\n") }), [], "5 lines aren't a copy");
  const filler = Array.from({ length: 8 }, (_, i) => `// a long comment line that repeats in both files, number ${i}`).join("\n");
  assert.deepEqual(org.copiedBlocks({ "a.js": filler, "b.js": filler }), []);
  const short = "x();\n".repeat(8);
  assert.deepEqual(org.copiedBlocks({ "a.js": short, "b.js": short }), [], "short lines don't add up to copied code");
  assert.deepEqual(org.copiedBlocks({ "a.js": `${block}\n${block}` }), [], "a repeat inside one file isn't a copy between files");
});

test("pageTouches: page, device and network use counts; the same words in comments don't", () => {
  assert.equal(org.pageTouches(`// document.title is set by ui/app/app.js\n/* window.open */\nconst x = 1;`), 0);
  assert.equal(org.pageTouches(`const a = document.querySelector("b");\nlocalStorage.getItem("c");\nawait fetch(url);`), 3);
});

test("datedNames: versions, drafts and copies are named once per folder", () => {
  const found = org.datedNames(["src/v2/a.js", "src/v2/b.js", "docs/v2-setup.md", "tests/page-v2.test.js", "src/ui/app.js", "docs/old-notes.md", "scripts/new-tests.mjs", "site/fonts/inter.woff2"]);
  assert.deepEqual(found, ["docs/old-notes.md", "docs/v2-setup.md", "src/v2/", "tests/page-v2.test.js"]);
});

test("crowdedFolders: more than 50 files of a folder's own", () => {
  const files = (dir, n) => Array.from({ length: n }, (_, i) => `${dir}/f${i}.js`);
  assert.deepEqual(org.crowdedFolders([...files("a", 50), ...files("b", 51), ...files("b/sub", 30)]), { b: 51 });
});

test("unfoundFeatures: a feature needs a test file named after it, in whole words", () => {
  const tests = ["tests/tabs/movie-page.test.js", "tests/app/for-you-personas.test.js", "tests/logic/friends.test.js"];
  assert.deepEqual(org.unfoundFeatures(["movie-page", "for-you", "friends", "page", "you-personas", "watch-party", "friends"], tests), ["watch-party"]);
  assert.deepEqual(org.unfoundFeatures(["movie"], ["tests/a/movies.test.js", "tests/a/movie-page.test.js"]), []);
  assert.deepEqual(org.unfoundFeatures(["page-movie"], tests), ["page-movie"], "the words must come in order");
});

test("sameLayerTwins: one name twice in one layer, not across layers", () => {
  assert.deepEqual(org.sameLayerTwins(["src/ui/series.js", "src/ui/views/series.js", "src/logic/diary.js", "src/ui/views/diary.js", "scripts/a.js", "tests/a.js"]), ["ui/series.js"]);
});
