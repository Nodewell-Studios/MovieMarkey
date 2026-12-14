// The visible change check (scripts/visible-check.mjs, STANDARDS Tests 13): how a screen is
// written out, how two are compared, and that a page under its fake time comes out the same
// every time. The real comparison (main's build against a branch's) runs on GitHub.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { outline, difference, frozenPage, walk, JOURNEYS } from "../scripts/visible-check.mjs";

const ROOT = pathToFileURL(new URL("..", import.meta.url).pathname + "/");

test("a screen is written out one element a line: tag, sorted attributes, its own words", () => {
  const { window } = new JSDOM(`<body><div data-b="2" class="x  y"> Hello <span>there</span><script>let a = 1;</script> you</div></body>`);
  assert.deepEqual(outline(window.document.body), [
    "<body>",
    '  <div class="x y" data-b="2"> Hello you',
    "    <span> there",
  ]);
});

test("two outlines: null when the same, else where they part and what each shows", () => {
  const a = ["<body>", "  <h1> Home", "  <p> one", "  <p> end"];
  assert.equal(difference(a, [...a]), null);
  assert.deepEqual(difference(a, ["<body>", "  <h1> Home!", "  <p> one", "  <p> end"]), { line: 2, main: ["  <h1> Home"], branch: ["  <h1> Home!"], more: false });
  assert.deepEqual(difference(a, ["<body>", "  <h1> Home", "  <p> end"]), { line: 3, main: ["  <p> one"], branch: [], more: false }, "a line taken out");
  const long = Array.from({ length: 30 }, (_, i) => `<p> ${i}`);
  assert.equal(difference(long, long.map((l) => `${l}!`), 5).more, true, "a long difference is cut short");
});

test("under fake time the clock, timers, frames and random numbers are the same every run", async () => {
  const html = `<body><script>
    setTimeout(() => { document.body.dataset.t = Date.now(); document.body.dataset.r = Math.random(); }, 100);
    requestAnimationFrame(() => { document.body.dataset.f = "drawn"; });
  </script></body>`;
  const run = async () => {
    const p = frozenPage(html);
    try {
      assert.equal(p.doc.body.dataset.t, undefined, "nothing happens until the clock moves");
      await p.frames(10);
      return { ...p.doc.body.dataset };
    } finally {
      p.close();
    }
  };
  const first = await run();
  assert.equal(first.f, "drawn");
  assert.ok(Number(first.t) >= Date.UTC(2026, 0, 1, 12, 0, 0, 100) && Number(first.t) <= Date.UTC(2026, 0, 1, 12, 0, 0, 160), `the clock starts at 1 Jan 2026 12:00 UTC (got ${first.t})`);
  assert.deepEqual(await run(), first);
});

test("the real page comes out the same twice: signed out, and waiting for the database", async () => {
  assert.ok(Object.keys(JOURNEYS).length >= 4);
  const names = ["signed out", "database not answering"];
  const once = await walk(ROOT, ROOT, names), again = await walk(ROOT, ROOT, names);
  assert.deepEqual(once.map((s) => s.step), ["start", "start"]);
  once.forEach((s, i) => assert.equal(difference(s.lines, again[i].lines), null, `${s.journey} came out differently`));
  assert.ok(once[0].lines.some((l) => /Continue with Google/.test(l)), "signed out: the sign-in screen");
  assert.ok(once[1].lines.some((l) => /aria-busy="true"/.test(l)), "waiting: the loading screen");
});
