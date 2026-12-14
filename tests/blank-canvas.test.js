// "Blank canvas?": skip the quick start for good, after a confirm; Home must still work with no ratings.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { testPage } from "./built-page.js";

test("blank canvas: asks first, then skips the quick start for good and Home still shows picks", async () => {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const { window } = new JSDOM(html, { url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const doc = window.document;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(200);
  doc.querySelector('[data-action="blank-ask"]').click();
  await wait(50);
  assert.ok(doc.querySelector(".rm-confirm"), "a confirm step shows");
  doc.querySelector('[data-action="blank-no"]').click();
  await wait(50);
  assert.ok(doc.querySelector(".quick"), "Keep rating leaves the quick start up");
  doc.querySelector('[data-action="blank-ask"]').click();
  await wait(50);
  doc.querySelector('[data-action="blank-yes"]').click();
  await wait(100);
  assert.equal(doc.querySelector(".quick"), null, "the quick start is gone");
  assert.equal(doc.querySelector(".welcome"), null, "so is the welcome");
  assert.ok(doc.querySelector(".hero, #row-recs"), "For You still shows picks with zero ratings");
  let saved = null;
  for (const end = Date.now() + 10_000; Date.now() < end && !saved?.me?.blankCanvas; await wait(25)) saved = JSON.parse(window.localStorage.getItem("moviemarkey:v1"));
  assert.equal(saved.me.blankCanvas, true);
  assert.deepEqual(saved.me.entries || {}, {});
  assert.deepEqual(errors, []);
  window.close();
});
