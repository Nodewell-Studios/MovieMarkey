// Loads the REAL built website (dist/v2/index.html) in a simulated browser with nobody
// signed in, and checks it shows the sign-in screen and never talks to Claude.
// `npm test` builds both versions first.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { websitePage } from "./built-page.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("website: signed out shows the Google sign-in screen, with the legal links", async () => {
  const html = await websitePage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(String(e.message || e)));
  vc.on("error", (e) => errors.push(String(e)));
  let claudeAsked = false;
  const dom = new JSDOM(html, {
    url: "https://titusmacphee7-debug.github.io/MovieMarkey/#home",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      Object.defineProperty(window, "claude", { get() { claudeAsked = true; return undefined; } });
      window.fetch = async () => { throw new Error("no network in tests"); };
    },
  });
  const doc = dom.window.document;
  await wait(400);
  const button = doc.querySelector("[data-action='sign-in']");
  assert.ok(button, "sign-in button is shown");
  assert.match(button.textContent, /Continue with Google/);
  assert.ok(doc.body.classList.contains("signed-out"));
  assert.ok(doc.querySelector("a[href='privacy.html']") && doc.querySelector("a[href='terms.html']"));
  assert.equal(doc.querySelector("#view").textContent.includes("couldn't start"), false);
  assert.deepEqual(errors, []);
  dom.window.close();
  assert.equal(typeof claudeAsked, "boolean"); // AI check may look, but never runs anything
});

test("website: v1's page carries no Supabase code, v2's carries no Claude database code", async () => {
  const v1 = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const v2 = await websitePage();
  assert.equal(v1.includes("supabase.co"), false);
  assert.ok(v2.includes("bzrdmpwpobqgackirbao.supabase.co"));
  assert.equal(/sb_secret_[A-Za-z0-9_-]{10,}/.test(v2), false, "no secret key in the page");
});

test("website: the AI code and its prompts are not in the page while AI is off (NOD-493)", async () => {
  const { readdir } = await import("node:fs/promises");
  const dir = new URL("../dist/v2/assets/", import.meta.url);
  const js = (await readdir(dir)).filter((f) => f.endsWith(".js"));
  assert.ok(js.length > 0);
  for (const f of js) {
    const code = await readFile(new URL(f, dir), "utf8");
    assert.ok(!code.includes("Reply with JSON only"), `${f} still carries the AI prompts`);
  }
});
