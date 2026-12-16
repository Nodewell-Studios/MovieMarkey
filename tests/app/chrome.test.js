// The parts every tab shares (src/ui/app/chrome.js and the page shell): the browser tab's
// title, the loading shapes, Skip to content, the offline strip, and the extra pages the
// site publishes (page not found, robots.txt, sitemap).
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { pageTitle } from "../../src/ui/app/chrome.js";
import { SPEED_TAGS } from "../../src/share.js";
import { testPage, homeReady, tabReady } from "../built-page.js";
import { pause, shown } from "../wait.js";

const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), "utf8");

test("the browser tab is named after the tab you're on", () => {
  assert.equal(pageTitle({ tab: "search" }), "Search · MovieMarkey");
  assert.equal(pageTitle({ tab: "taste" }), "Taste · MovieMarkey");
  assert.equal(pageTitle({ tab: "home", signIn: true }), "Sign in · MovieMarkey");
  assert.equal(pageTitle({ tab: "nope" }), "MovieMarkey");
});

test("before the app starts the page shows loading shapes, a skip link and a no-JavaScript note", async () => {
  const doc = new JSDOM(await read("dist/site/index.html")).window.document;
  assert.ok(doc.querySelector("#view .skel .skel-row i"), "grey poster shapes while loading");
  assert.match(doc.querySelector("#view .skel .sr").textContent, /Loading/, "screen readers still hear 'Loading'");
  assert.equal(doc.body.firstElementChild.className, "skip", "Skip to content is the first thing Tab reaches");
  assert.match(doc.querySelector("noscript").textContent, /JavaScript/);
  // Google's brand check reads the home page without running it, so the links must be plain, visible HTML.
  assert.deepEqual([...doc.querySelectorAll("footer.mm-legal a")].map((a) => a.getAttribute("href")), ["privacy.html", "terms.html", "faq.html"],
    "Privacy Policy, Terms and FAQ links work without JavaScript");
  assert.equal(doc.querySelector("#offline").hidden, true, "the offline strip starts hidden");
  assert.equal(doc.querySelector("#note").getAttribute("role"), "alert");
});

test("real page: the title follows the tab, the offline strip follows the connection, Skip moves the cursor", async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(String(e.message || e)));
  const dom = new JSDOM(await testPage(), { url: "https://example.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc });
  const { window } = dom;
  const doc = window.document;
  await homeReady(doc);
  assert.equal(doc.title, "Home · MovieMarkey");
  assert.equal(doc.querySelector("#view .skel"), null, "the loading shapes are gone once the app draws");
  window.location.hash = "#library";
  await tabReady(doc, "library");
  assert.equal(doc.title, "Library · MovieMarkey");

  // Offline, then back.
  Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
  window.dispatchEvent(new window.Event("offline"));
  assert.equal(doc.querySelector("#offline").hidden, false);
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
  window.dispatchEvent(new window.Event("online"));
  assert.equal(doc.querySelector("#offline").hidden, true);
  assert.equal(doc.querySelector("#toast").textContent, "Back online");

  // Skip to content: the cursor lands in the page, and the tab doesn't change.
  doc.querySelector(".skip").click();
  assert.equal(doc.activeElement.id, "view");
  await pause(100);
  assert.equal(window.location.hash, "#library");
  assert.deepEqual(errors, []);
  window.close();
});

test("Settings lists the keyboard shortcuts", async () => {
  const dom = new JSDOM(await testPage(), { url: "https://example.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  await homeReady(dom.window.document);
  dom.window.document.querySelector(".gear").click();
  await shown(dom.window.document, ".side .keys kbd");
  const keys = [...dom.window.document.querySelectorAll(".side .keys kbd")].map((k) => k.textContent);
  assert.deepEqual(keys, ["/", "1", "5", ",", "M", "Esc"]);
  dom.window.close();
});

test("the website opens its lines to the database and the poster server early", async () => {
  const head = new JSDOM(await read("dist/site/index.html")).window.document.head;
  const hosts = [...head.querySelectorAll("link[rel=preconnect]")].map((l) => l.getAttribute("href"));
  assert.ok(hosts.includes("https://image.tmdb.org"));
  assert.ok(hosts.some((h) => h.endsWith(".supabase.co")));
  assert.ok(SPEED_TAGS.includes("preconnect"));
});

test("every extra page the site needs is published, and 'page not found' works at any depth", async () => {
  const workflow = await read(".github/workflows/pages.yml");
  // The pages come from dist/site, where build.mjs gave each its Content-Security-Policy (Security 4).
  for (const f of ["404.html", "privacy.html", "terms.html", "roku.html", "faq.html"]) {
    assert.ok(workflow.includes(`dist/site/${f}`), `${f} is copied into the published site`);
  }
  for (const f of ["robots.txt", "sitemap.xml", "legal.css"]) {
    assert.ok(workflow.includes(`site/${f}`), `${f} is copied into the published site`);
  }
  // GitHub shows 404.html for any wrong address, so its own links must start at the top ("/").
  const lost = new JSDOM(await read("site/404.html")).window.document;
  for (const el of lost.querySelectorAll("[href], [src]")) {
    const to = el.getAttribute("href") || el.getAttribute("src");
    assert.match(to, /^\/|^https:\/\/fonts\./, `${to} starts at the top of the site`);
  }
  assert.match(await read("site/robots.txt"), /Sitemap: https:\/\/moviemarkey\.com\/sitemap\.xml/);
  // Privacy, Terms and the Roku guide link to each other at the bottom.
  for (const f of ["privacy.html", "terms.html", "faq.html", "roku.html"]) {
    const doc = new JSDOM(await read(`site/${f}`)).window.document;
    assert.equal(doc.querySelectorAll(".lfoot a").length, 5, f);
    assert.equal(doc.querySelector(".lfoot a[aria-current=page]").getAttribute("href"), f);
    assert.ok(doc.querySelector("meta[name=description]").content.length > 20, f);
  }
});

test("long-pressing the installed app's icon offers Search, Library and Friends", async () => {
  const m = JSON.parse(await read("site/manifest.webmanifest"));
  assert.deepEqual(m.shortcuts.map((s) => s.url), ["./#search", "./#library", "./#friends"]);
  for (const s of m.shortcuts) assert.doesNotMatch(s.icons[0].src, /^\/|^[a-z]+:/i, "relative, like every path in this file");
});

test("the top tabs start open, fold into a bubble with the little button, and the choice is remembered", async () => {
  const dom = new JSDOM(await testPage(), { url: "https://example.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const { window } = dom;
  const doc = window.document;
  try {
    await homeReady(doc);
    const nav = doc.querySelector("nav.tabs");
    const fold = doc.querySelector("#tabs-toggle");
    assert.ok(fold, "the fold button exists");
    assert.equal(fold.getAttribute("aria-expanded"), "true");
    assert.ok(!nav.classList.contains("is-shut"), "open by default");
    fold.click();
    assert.ok(nav.classList.contains("is-shut"), "folded");
    assert.equal(fold.getAttribute("aria-expanded"), "false");
    assert.equal(JSON.parse(window.localStorage.getItem("moviemarkey:device")).navOpen, false, "remembered on this device");
    const others = [...nav.querySelectorAll("[data-tab]")].filter((a) => a.getAttribute("aria-current") !== "page");
    assert.ok(others.every((a) => a.inert), "folded: tabs you're not on can't be reached");
    nav.querySelector("[aria-current=page]").click();
    assert.ok(!nav.classList.contains("is-shut"), "tapping the bubble opens it again");
  } finally { window.close(); }
});
