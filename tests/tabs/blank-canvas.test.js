// "Blank canvas?": skip the quick start for good, after a confirm; Home must still work with no ratings.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { testPage, homeReady, savedWhen } from "../built-page.js";
import { pause } from "../wait.js";

test("blank canvas: asks first, then skips the quick start for good and Home still shows picks", async () => {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const { window } = new JSDOM(html, { url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const doc = window.document;
  await homeReady(doc, '[data-action="blank-ask"]');
  doc.querySelector('[data-action="blank-ask"]').click();
  await pause(50);
  assert.ok(doc.querySelector(".rm-confirm"), "a confirm step shows");
  doc.querySelector('[data-action="blank-no"]').click();
  await pause(50);
  assert.ok(doc.querySelector(".quick"), "Keep rating leaves the quick start up");
  doc.querySelector('[data-action="blank-ask"]').click();
  await pause(50);
  doc.querySelector('[data-action="blank-yes"]').click();
  await pause(100);
  assert.equal(doc.querySelector(".quick"), null, "the quick start is gone");
  assert.equal(doc.querySelector(".welcome"), null, "so is the welcome");
  assert.ok(doc.querySelector(".hero, #row-recs"), "For You still shows picks with zero ratings");
  const saved = await savedWhen(window, (s) => s.me.blankCanvas, "the blank canvas choice");
  assert.equal(saved.me.blankCanvas, true);
  assert.deepEqual(saved.me.entries || {}, {});
  assert.deepEqual(errors, []);
  window.close();
});
