// The Search tab (laid out like Home, and quick with ~10,000 movies) and the easier
// friend flow, tested in the real built page (dist/index.html) with a pretend database.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { takeFriend, invitedBy } from "../src/v2/friend-link.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await wait(50); return ok(); }; // poll: GitHub's machines are slow
const NAMES = { u_me: "Titus", u_a: "Sam Rivera", u_b: "Jordan Lee", u_f: "Ava Chen" };

function fakeClaude() {
  const entries = { "heat-1995": { s: "watched", r: 4, at: 2 }, "up-2009": { s: "watched", r: 3, at: 2 }, "alien-1979": { s: "watched", r: 5, at: 2 } };
  const rows = { people: [
    { id: "u_me", data: { joinedAt: 1, welcomed: true, friends: ["u_f"], entries } },
    { id: "u_f", data: { joinedAt: 1, friends: ["u_me"] } },                     // a friend
    { id: "u_a", data: { joinedAt: 1, friends: ["u_me"] } },                     // request 1
    { id: "u_b", data: { joinedAt: 1, friends: ["u_me"] } },                     // request 2
    ...Array.from({ length: 9 }, (_, i) => ({ id: `u_p${i}`, data: { joinedAt: 1, friends: [] } })), // others
  ] };
  const snap = (list) => ({ docs: list.map((r) => ({ id: r.id, data: () => r.data, exists: true })), metadata: { fromCache: false, hasPendingWrites: false } });
  const doc = () => ({ set: async () => {}, delete: async () => {}, get: async () => ({ exists: false, data: () => undefined }) });
  const collection = (path) => ({ where() { return this; }, onSnapshot(n) { setTimeout(() => n(snap(rows[path] || [])), 0); return () => {}; }, add: async () => ({}), doc });
  const user = { id: async () => "u_me", can: async () => true,
    profiles: async (ids) => Object.fromEntries(ids.map((id) => [id, { id, name: NAMES[id] || `Person ${id.slice(3)}` }])) };
  const sample = Object.assign(async () => ({ text: "" }), { json: async () => ({}) });
  return { use: async (name) => ({ db: { collection, doc }, user, sample }[name] ?? null) };
}

async function page() {
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, { url: "https://moviemarkey.test/#home", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.claude = fakeClaude(); } });
  await wait(400);
  return { window: dom.window, doc: dom.window.document, errors };
}
const type = async (window, el, text) => { el.focus(); el.value = text; el.dispatchEvent(new window.Event("input", { bubbles: true })); await wait(160); };

test("Search: an empty box shows Home-style rows, not every movie", async () => {
  const { window, doc, errors } = await page();
  window.location.hash = "#search";
  // Wait for Search to draw instead of guessing a time (slow test machines need longer).
  for (let t = 0; t < 60 && !doc.querySelector('#view [data-action="filters-toggle"]'); t++) await wait(50);
  const posters = doc.querySelectorAll("#view .poster").length;
  assert.ok(posters > 20 && posters < 500, `an empty Search should draw a few rows, not the whole catalog (drew ${posters})`);
  assert.ok(doc.querySelector("#view .shelf .rail .row"), "browse rows use Home's shelves");
  assert.ok(doc.querySelector("#view [data-action=\"filters-toggle\"]"), "Filters button is there (genres live inside it)");

  // "More genres" adds rows.
  const rowsBefore = doc.querySelectorAll("#view .shelf").length;
  doc.querySelector('[data-action="browse-all"]').click();
  await wait(60);
  assert.ok(doc.querySelectorAll("#view .shelf").length > rowsBefore, "More genres shows more rows");

  // A genre chip switches to results for that genre.
  doc.querySelector('#view [data-action="filters-toggle"]').click();
  for (let t = 0; t < 60 && !doc.querySelector("#view .fpanel [data-fgenre]"); t++) await wait(50);
  doc.querySelector("#view .fpanel [data-fgenre]").click();
  await wait(60);
  assert.ok(doc.querySelector("#view .grid.cards .card"), "tapping a genre shows result cards");
  doc.querySelector("#view .fpanel [data-fgenre].on").click(); // tap it again to turn it off
  await wait(60);
  assert.ok(doc.querySelector("#view .shelf"), "All goes back to browsing");
  assert.deepEqual(errors, []);
  window.close();
});

test("Search: typing shows a Top result spotlight, Home-style cards, and Show more", async () => {
  const { window, doc, errors } = await page();
  window.location.hash = "#search";
  await until(() => doc.querySelector("#q"));
  await type(window, doc.querySelector("#q"), "Alien");
  await until(() => doc.querySelector("#view .hero.compact"));
  const top = doc.querySelector("#view .hero.compact");
  assert.ok(top, "a title match gets the spotlight");
  assert.match(top.textContent, /Top result/);
  assert.match(top.querySelector(".hero-t").textContent, /alien/i);
  assert.equal(doc.activeElement?.id, "q", "the search box keeps focus while you type");

  // A broad search is drawn 48 at a time.
  await type(window, doc.querySelector("#q"), "the");
  const first = doc.querySelectorAll("#view .grid.cards .card").length;
  assert.equal(first, 48, "first page of results");
  doc.querySelector('[data-action="search-more"]').click();
  await wait(60);
  assert.equal(doc.querySelectorAll("#view .grid.cards .card").length, 96, "Show more adds 48");
  // A new search starts back at one page.
  await type(window, doc.querySelector("#q"), "a");
  assert.equal(doc.querySelectorAll("#view .grid.cards .card").length, 48);
  assert.deepEqual(errors, []);
  window.close();
});

test("Friends: Accept all, and a box to find people", async () => {
  const { window, doc, errors } = await page();
  window.location.hash = "#friends";
  await until(() => doc.querySelector('[data-action="friend-accept-all"]'));
  const all = doc.querySelector('[data-action="friend-accept-all"]');
  assert.ok(all, "2+ requests get an Accept all button");
  assert.match(all.textContent, /2/);
  all.click();
  await wait(100);
  const view = doc.querySelector("#view").textContent;
  assert.ok(!doc.querySelector('[data-action="friend-accept-all"]'), "no requests left");
  assert.ok(view.includes("Sam Rivera") && view.includes("Jordan Lee"), "both are friends now");
  assert.ok(doc.querySelectorAll("#view .people button.person").length >= 3, "listed under Your friends");

  // 9 other people: only 6 show, with a box to find the rest.
  assert.equal(doc.querySelectorAll('#view [data-action="friend-add"]').length, 6);
  await type(window, doc.querySelector("#people-q"), "person 8");
  const adds = doc.querySelectorAll('#view [data-action="friend-add"]');
  assert.equal(adds.length, 1, "finding by name narrows the list");
  assert.equal(adds[0].dataset.id, "u_p8");
  await type(window, doc.querySelector("#people-q"), "nobody like this");
  assert.match(doc.querySelector("#view").textContent, /No one called/);
  assert.deepEqual(errors, []);
  window.close();
});

test("friend link: whoever invited you is remembered for the Friends tab", () => {
  const id = "0b6b9c1e-6a8d-4a37-9a51-8c1b2a3d4e5f";
  assert.equal(takeFriend(`https://moviemarkey.com/?friend=${id}`, null), id);
  assert.equal(invitedBy(), id);
  assert.equal(takeFriend("https://moviemarkey.com/?friend=not-an-id", null), null);
  assert.equal(invitedBy(), null, "junk in the link is ignored");
});
