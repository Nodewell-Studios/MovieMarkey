// Round 2 of the movie page: the trailer player, movie links, keys, the title bar and
// the small worked-out lines. Tested in the real built page (dist/v2/index.html) and as
// plain functions.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { movieLinkFor, movieFromLink } from "../src/logic/links.js";
import { vsFriendsText, endsAround } from "../src/logic/sheet-text.js";
import { testPage, homeReady } from "./built-page.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits until `check()` is true (up to 15 s). GitHub's test machines can be several times
// slower than yours, so a fixed short wait is sometimes over before the page has changed.
async function until(check) {
  for (const end = Date.now() + 15000; Date.now() < end && !check();) await wait(20);
}
const DARK_KNIGHT = "the-dark-knight-2008";

async function page(saved = null, url = "https://moviemarkey.test/") {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { if (saved) window.localStorage.setItem("moviemarkey:v1", JSON.stringify(saved)); },
  });
  await homeReady(dom.window.document);
  return { window: dom.window, doc: dom.window.document, errors };
}
const mine = (entry) => ({ me: { joinedAt: 1, welcomed: true, entries: entry ? { [DARK_KNIGHT]: entry } : {} } });
const press = (window, key, on = window.document.body) => on.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));

test("movie links: only a movie's id travels, and odd ids are ignored", () => {
  assert.equal(movieLinkFor(DARK_KNIGHT, "https://moviemarkey.com/?friend=abc#library"), `https://moviemarkey.com/?movie=${DARK_KNIGHT}`);
  assert.equal(movieLinkFor("<script>", "https://moviemarkey.com/"), null);
  assert.equal(movieFromLink(`https://moviemarkey.com/?movie=${DARK_KNIGHT}#home`), DARK_KNIGHT);
  for (const bad of ["", "../x", "A B", "<b>", "x".repeat(200)]) {
    assert.equal(movieFromLink(`https://moviemarkey.com/?movie=${encodeURIComponent(bad)}`), null, `took ${JSON.stringify(bad)}`);
  }
  assert.equal(movieFromLink("not an address"), null);
});

test("your rating next to your friends', and when the credits roll", () => {
  assert.equal(vsFriendsText(4.5, 4, 3), "Half a star above your friends' average (★ 4.0)");
  assert.equal(vsFriendsText(2, 4, 1), "2 stars below your friend's rating (★ 4.0)");
  assert.equal(vsFriendsText(3, 4, 2), "1 star below your friends' average (★ 4.0)");
  assert.equal(vsFriendsText(4, 4.2, 5), "Right in line with your friends' average (★ 4.2)");
  assert.equal(vsFriendsText(0, 4, 2), "");
  assert.equal(vsFriendsText(4, 0, 0), "");
  assert.equal(endsAround(0), "");
  const noon = new Date(2026, 0, 1, 12, 2).getTime();
  assert.match(endsAround(152, noon), /2:35/, "12:02 plus 2h 32m, to the nearest five minutes");
  // The clock writer is made once and kept (NOD-517): the words are what the browser's own
  // toLocaleTimeString() gives.
  const at = new Date(2026, 0, 1, 14, 35);
  assert.equal(endsAround(152, noon), at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
});

test("a movie link opens that movie and tidies the address", async () => {
  const { window, doc, errors } = await page(mine(), `https://moviemarkey.test/?movie=${DARK_KNIGHT}`);
  await until(() => doc.querySelector("#sheet #sheet-title"));
  assert.equal(doc.querySelector("#sheet #sheet-title")?.textContent, "The Dark Knight");
  assert.equal(window.location.search, "", "the id is taken out of the address");
  assert.equal(window.sessionStorage.getItem("moviemarkey:open-movie"), null, "and not kept once the movie is open");
  assert.deepEqual(errors, []);
  window.close();

  const other = await page(mine(), "https://moviemarkey.test/?movie=no-such-movie-1900");
  await until(() => other.doc.querySelector("#toast").textContent);
  assert.equal(other.doc.querySelector("#sheet .sheet"), null);
  assert.match(other.doc.querySelector("#toast").textContent, /isn't on MovieMarkey/);
  other.window.close();
});

test("an unwatched movie: decade link, end time, title bar, and W marks it Watched", async () => {
  const { window, doc, errors } = await page(mine());
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await until(() => doc.querySelector("#movie-sheet"));
  assert.match(doc.querySelector("#sheet .ends").textContent, /Press play now and the credits roll around \d/);
  assert.equal(doc.querySelector("#sheet .sh-bar-in b").textContent, "The Dark Knight");
  assert.equal(doc.querySelector("#sheet .sh-bar-in").tabIndex, -1, "the title bar is not a Tab stop");

  press(window, "4");
  await wait(40);
  assert.equal(doc.querySelector("#sheet [data-rate]"), null, "a number does nothing before it's Watched");
  press(window, "w");
  await until(() => doc.querySelector('#sheet [data-status="watched"][aria-pressed="true"]'));
  assert.ok(doc.querySelector('#sheet [data-status="watched"][aria-pressed="true"]'));
  assert.equal(doc.querySelector("#sheet .ends"), null, "no end time for a movie you've seen");
  press(window, "w");
  await wait(60);
  assert.ok(doc.querySelector('#sheet [data-status="watched"][aria-pressed="true"]'), "W again never un-watches");

  const decade = doc.querySelector('#sheet [data-sheet="decade"]');
  assert.equal(decade.textContent, "2008");
  decade.click();
  await until(() => doc.querySelector('#view [data-fremove][data-v="2000s"], #view [data-fdecade="2000s"]'));
  assert.equal(doc.querySelector("#sheet .sheet"), null);
  assert.equal(window.location.hash, "#search");
  assert.ok(doc.querySelector('#view [data-fremove][data-v="2000s"], #view [data-fdecade="2000s"]'), "Search is filtered to the 2000s");
  assert.deepEqual(errors, []);
  window.close();
});

test("number keys rate, never while typing, and Save rests until the review changes", async () => {
  const { window, doc, errors } = await page(mine({ s: "watched", at: Date.now() }));
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await until(() => doc.querySelector("#movie-sheet"));
  press(window, "4");
  await until(() => doc.querySelector('#sheet [data-rate="4"][aria-pressed="true"]'));
  assert.equal(doc.querySelector('#sheet [data-rate="4"]').getAttribute("aria-pressed"), "true");
  press(window, "4");
  await wait(60);
  assert.equal(doc.querySelector('#sheet [data-rate="4"]').getAttribute("aria-pressed"), "true", "the same number again keeps the rating");

  const box = () => doc.querySelector("#sheet textarea[data-draft]");
  press(window, "2", box());
  await wait(60);
  assert.equal(doc.querySelector('#sheet [data-rate="4"]').getAttribute("aria-pressed"), "true", "a 2 typed in the review is just a 2");

  assert.equal(doc.querySelector("#rv-save").disabled, true);
  box().value = "Great villain.";
  box().dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(doc.querySelector("#rv-save").disabled, false);
  assert.deepEqual(errors, []);
  window.close();
});

test("the trailer plays in a player over the movie; Esc closes the player first", async () => {
  const { window, doc, errors } = await page(mine());
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await until(() => doc.querySelector("#movie-sheet"));
  // The built-in page has no trailers on file, so put the button there by hand.
  const add = (v) => {
    const a = doc.createElement("a");
    Object.assign(a, { href: `https://www.youtube.com/watch?v=${v}`, textContent: "Watch trailer" });
    a.dataset.sheet = "trailer"; a.dataset.v = v; a.dataset.name = `"><img src=x onerror=alert(1)>`;
    doc.querySelector("#movie-sheet").append(a);
    return a;
  };
  const bad = add(`x" onload="alert(1)`);
  bad.addEventListener("click", (ev) => ev.preventDefault()); // (the test page can't follow links)
  bad.click();
  assert.equal(doc.querySelector(".sheet-over"), null, "an id that isn't a YouTube id never reaches the player");
  bad.remove();

  add("Ab_c-12345Z");
  press(window, "t");
  const frame = doc.querySelector(".sheet-over iframe");
  assert.match(frame.getAttribute("src"), /^https:\/\/www\.youtube-nocookie\.com\/embed\/Ab_c-12345Z\?/);
  assert.equal(doc.querySelectorAll(".sheet-over img").length, 0, "the movie's name is text, never markup");
  press(window, "Escape");
  await wait(250);
  assert.equal(doc.querySelector(".sheet-over"), null, "Esc closes the player");
  assert.ok(doc.querySelector("#sheet .sheet"), "and the movie stays open");
  press(window, "Escape");
  await wait(250);
  assert.equal(doc.querySelector("#sheet .sheet"), null, "the next Esc closes the movie");
  assert.deepEqual(errors, []);
  window.close();
});
