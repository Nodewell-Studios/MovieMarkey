// The visible change check (scripts/visible-check.mjs, STANDARDS Tests 13): how a screen is
// written out, how two are compared, and that a page under its fake time comes out the same
// every time. The real comparison (main's build against a branch's) runs on GitHub.
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { outline, difference, frozenPage, walk, JOURNEYS, okLine, gate } from "../../scripts/visible-check.mjs";

const ROOT = pathToFileURL(new URL("../..", import.meta.url).pathname + "/");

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

// Titus's choice (Dec 14 2026): a pull request that changes a screen says so in its description.
test("a screen that differs fails the check, unless the description has a \"Visible change:\" line", () => {
  assert.equal(okLine("Fixes a typo.\n\nVisible change: the 2FA line ends in one full stop\n"), "the 2FA line ends in one full stop");
  assert.equal(okLine("- **Visible change:** Home's red button is wider"), "Home's red button is wider", "a list dash and bold are fine");
  assert.equal(okLine("visible change: lowercase works too"), "lowercase works too");
  for (const body of ["", null, "No visible change here.", "Visible change:", "Visible change:   \nnext line", "Invisible change: no"]) {
    assert.equal(okLine(body), null, `not an OK: ${JSON.stringify(body)}`);
  }

  assert.deepEqual(gate(0, ""), { ok: true, lines: [] }, "nothing differs: nothing to OK");
  const refused = gate(2, "Tidies the store.");
  assert.equal(refused.ok, false);
  assert.match(refused.lines.join("\n"), /2 screens look different from main's, and the pull request doesn't say so/);
  assert.match(refused.lines.join("\n"), /`Visible change: <what people will see>`/, "it says how to OK it");
  assert.match(gate(1, "").lines.join("\n"), /1 screen looks different/);
  const okd = gate(3, "Visible change: Settings has a new switch");
  assert.equal(okd.ok, true);
  assert.match(okd.lines.join("\n"), /OK'd by the pull request's description: "Visible change: Settings has a new switch"/);
  const byHand = gate(3, undefined);
  assert.equal(byHand.ok, true, "run by hand there is no description: it only reports");
  assert.match(byHand.lines.join("\n"), /reported only/);
});
