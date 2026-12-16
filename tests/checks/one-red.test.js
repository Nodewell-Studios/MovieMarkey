// One red button per screen (NOD-492). Red means "the main thing to do here". When six things
// on a screen were solid red (the Watched switch, Series, Pick for tonight...), nothing stood
// out. Every other button that still needs to stand out is clear glass (".see-through").
//
// If you do this: give a second button on a tab "pri", or make a picked switch red again
// Then this happens: this test fails and names the tab and the red buttons on it.
//
// Pop-ups (the movie page, Settings, the tutorial) are their own screen, so they get their own one.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { testPage, tabReady } from "../built-page.js";
import { shown, until } from "../wait.js";

const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), "utf8");
const pages = [];
afterEach(() => { for (const w of pages.splice(0)) w.close(); });

async function openPage() {
  const html = await testPage();
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
    beforeParse(window) {
      const day = 86400000, now = Date.now();
      window.localStorage.setItem("moviemarkey:device", JSON.stringify({ tips: false }));
      window.localStorage.setItem("moviemarkey:v1", JSON.stringify({ me: { joinedAt: 1, welcomed: true, toured: true, entries: {
        "the-dark-knight-2008": { s: "watched", r: 5, at: now - day }, "inception-2010": { s: "watched", r: 4.5, at: now - 2 * day },
        "the-matrix-1999": { s: "watched", r: 4, at: now - 3 * day }, "goodfellas-1990": { s: "want", at: now - day },
      } }, reviews: {} }));
    },
  });
  pages.push(dom.window);
  const doc = dom.window.document;
  await until(() => doc.querySelector("#view h1, #view h2"), { what: "the page's heading" });
  return { window: dom.window, doc };
}

// The red buttons a person can see: not inside a billboard pick that isn't showing (inert) or a hidden part.
const reds = (root) => [...root.querySelectorAll(".btn.pri")]
  .filter((b) => !b.closest("[inert],[hidden]"))
  .map((b) => b.textContent.trim().replace(/\s+/g, " "));

test("every main tab has at most one red button", async () => {
  const { window, doc } = await openPage();
  const many = [];
  for (const tab of ["home", "search", "library", "friends", "taste", "stats", "diary", "series", "marathon", "share"]) {
    window.location.hash = tab;
    await tabReady(doc, tab);
    assert.ok(doc.querySelector("#view").children.length, `#${tab} drew nothing`);
    const r = reds(doc.querySelector("#view"));
    if (r.length > 1) many.push(`#${tab}: ${r.join(" | ")}`);
  }
  window.location.hash = "library";
  await tabReady(doc, "library");
  doc.querySelector("#tn-open").click(); // Pick for tonight opens its card on the same screen
  await shown(doc, "#view .tn");
  const r = reds(doc.querySelector("#view"));
  if (r.length > 1) many.push(`#library with Pick for tonight open: ${r.join(" | ")}`);
  doc.querySelector("#view .poster[data-open]").click();
  await shown(doc, "#sheet [data-status]");
  const sheet = reds(doc.querySelector("#sheet"));
  if (sheet.length > 1) many.push(`movie page: ${sheet.join(" | ")}`);
  assert.deepEqual(many, []);
});

test("a picked switch or chip is soft glass, never a red block", async () => {
  const css = {
    "screens.css": /\.seg button\[aria-selected=true\],\.seg button\[aria-pressed=true\]\{([^}]*)\}/,
    "series.css": /\.lbar>\.sr-open\.sr-on-watched\{([^}]*)\}/,
    "settings.css": /\.set-nav button\[aria-current\]\{([^}]*)\}/,
    "lists.css": /\.lst-chip\.on\{([^}]*)\}/,
    "feedback.css": /\.ct-kind\.on\{([^}]*)\}/,
  };
  for (const [file, rule] of Object.entries(css)) {
    const body = (await read(`src/styles/${file}`)).match(rule)?.[1];
    assert.ok(body, `${file}: the picked style is missing`);
    assert.doesNotMatch(body, /background:var\(--red\)/, `${file}: a picked choice is red again`);
  }
});
