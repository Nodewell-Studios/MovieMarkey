// The movie page's small things, tested in the real built page (dist/site/index.html) and as
// plain functions: where to watch, links into Search, the two-tap remove, the review box,
// rating words, the tab's name.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM, VirtualConsole } from "jsdom";
import { fromTmdbWatch, cleanWatch } from "../../src/shared/tmdb.js";
import { runtimeText } from "../../src/ui/dom.js";
import { testPage } from "../built-page.js";
import { pause, until } from "../wait.js";

const DARK_KNIGHT = "the-dark-knight-2008";

async function page(saved = null) {
  const html = await testPage();
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => { if (!/Could not parse CSS|Not implemented/.test(e.message)) errors.push(e.message); });
  const dom = new JSDOM(html, {
    url: "https://moviemarkey.test/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { if (saved) window.localStorage.setItem("moviemarkey:v1", JSON.stringify(saved)); },
  });
  // Home is drawn in steps (parts.js), so on a slow machine the card can land after 200 ms:
  // wait for it instead of a fixed time (up to 15 s, the coverage run is slow).
  const doc = dom.window.document;
  await until(() => doc.querySelector(`[data-open="${DARK_KNIGHT}"]`), { timeout: 15000, what: "The Dark Knight's poster" });
  return { window: dom.window, doc, errors };
}
const watched = (r, review) => ({
  me: { joinedAt: 1, welcomed: true, entries: { [DARK_KNIGHT]: { s: "watched", r, at: Date.now() } } },
  ...(review ? { reviews: { [DARK_KNIGHT]: { text: review, at: Date.now() } } } : {}),
});

test("where to watch: TMDB's answer becomes Stream / Free / Rent or buy for one country", () => {
  const raw = { results: { US: {
    link: "https://www.themoviedb.org/movie/155-the-dark-knight/watch?locale=US",
    flatrate: [{ provider_name: "Max", logo_path: "/max.jpg", display_priority: 2 }, { provider_name: "Netflix", logo_path: "/nf.jpg", display_priority: 1 }],
    rent: [{ provider_name: "Apple TV", logo_path: "/atv.jpg", display_priority: 3 }],
    buy: [{ provider_name: "Apple TV", logo_path: "/atv.jpg", display_priority: 3 }, { provider_name: "<b>Shop</b>", logo_path: "javascript:alert(1)", display_priority: 9 }],
  }, CA: { flatrate: [{ provider_name: "Crave", logo_path: "/c.jpg" }] } } };
  const w = fromTmdbWatch(raw);
  assert.deepEqual(w.stream.map((p) => p.name), ["Netflix", "Max"], "TMDB's order");
  assert.deepEqual(w.buy, [{ name: "Apple TV", logo: "/atv.jpg" }, { name: "<b>Shop</b>", logo: null }], "rent and buy joined, no service twice, odd logos dropped");
  assert.deepEqual(w.free, []);
  assert.equal(fromTmdbWatch(raw, "CA").stream[0].name, "Crave");
  assert.equal(fromTmdbWatch(raw, "FR"), null, "nothing in that country");
  assert.equal(fromTmdbWatch({ results: { US: { link: "x" } } }), null, "no services at all");
  assert.equal(fromTmdbWatch(null), null);
  // The page checks what the server sent the same way.
  assert.deepEqual(cleanWatch(w), w);
  assert.equal(cleanWatch({ ...w, link: "https://evil.example/" }).link, null, "only TMDB links");
  assert.equal(cleanWatch("<html>"), null);
});

test("runtime reads as hours and minutes", () => {
  assert.equal(runtimeText(152), "2h 32m");
  assert.equal(runtimeText(120), "2h");
  assert.equal(runtimeText(45), "45m");
});

test("the movie page: runtime, tab name, the director's page, and the genre link into Search", async () => {
  const { window, doc, errors } = await page();
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await pause(50);
  assert.match(doc.querySelector("#sheet .sh-info .meta").textContent, /2008 · 2h 32m/);
  assert.equal(doc.title, "The Dark Knight (2008) · MovieMarkey");
  assert.equal(doc.activeElement.id, "movie-sheet", "the keyboard's cursor moves into the movie");

  // Tapping the movie's own poster doesn't open it again.
  doc.querySelector("#sheet .sh-head .poster").click();
  await pause(30);
  assert.ok(doc.querySelector("#sheet .sheet"));

  const director = doc.querySelector('#sheet [data-sheet="person"]');
  assert.equal(director.textContent, "Christopher Nolan");
  director.click();
  await pause(80);
  assert.equal(doc.querySelector("#sheet .sheet"), null, "the movie closes");
  assert.equal(window.location.hash, "#person/christopher-nolan", "a name opens that person's page");
  assert.ok(!doc.title.includes("Dark Knight"), "the tab stops showing the movie's name");
  assert.match(doc.querySelector("#view").textContent, /Christopher Nolan/);
  assert.ok(doc.querySelector(`#view [data-open="memento-2000"]`) && doc.querySelector(`#view [data-open="inception-2010"]`), "the page shows his movies");

  doc.querySelector(`#view [data-open]`).click();
  await pause(50);
  const genre = doc.querySelector('#sheet button.tag[data-sheet="genre"]');
  const name = genre.dataset.v;
  genre.click();
  await pause(80);
  assert.equal(doc.querySelector("#sheet .sheet"), null);
  assert.ok(doc.querySelector(`#view [data-fremove][data-v="${name}"], #view [data-fgenre="${name}"]`), "Search is filtered to that genre");
  assert.deepEqual(errors, []);
  window.close();
});

test("tapping the lit Watched button asks, and only Confirm removes (rating goes too)", async () => {
  const { window, doc, errors } = await page(watched(5, "Why so serious."));
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await pause(50);
  assert.match(doc.querySelector("#sheet .star-n").textContent, /5 \/ 5 · Loved it/);
  assert.equal(doc.querySelector("#sheet .sh-links [data-status='']"), null, "the small Remove text is gone");
  doc.querySelector('#sheet [data-status="watched"]').click();
  await pause(50);
  assert.ok(doc.querySelector('#sheet [data-status="watched"][aria-pressed="true"]'), "still watched after one tap");
  assert.match(doc.querySelector("#sheet .rm-confirm").textContent, /also removes your rating and review/);
  doc.querySelector('#sheet [data-sheet="remove-cancel"]').click();
  await pause(50);
  assert.equal(doc.querySelector("#sheet .rm-confirm"), null, "Keep it closes the box");
  doc.querySelector('#sheet [data-status="watched"]').click();
  await pause(50);
  doc.querySelector('#sheet .rm-confirm [data-status=""]').click();
  await pause(50);
  assert.ok(doc.querySelector('#sheet [data-status="watched"][aria-pressed="false"]'), "gone after Confirm");
  assert.deepEqual(errors, []);
  window.close();
});

test("a watched movie hides Mark it, and the Share link is gone from the bottom", async () => {
  const { window, doc } = await page(watched(4));
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await pause(50);
  assert.equal(doc.querySelector('#sheet .status [data-status="want"]'), null, "no Mark button once watched");
  assert.equal(doc.querySelector("#sheet .sh-links [data-sheet=share]"), null, "the old text link is gone");
  assert.equal(doc.querySelector("#sheet .sheet").textContent.includes("Share this movie"), false, "no 'Share this movie' words on the page");
  window.close();
});

test("an unseen movie: I've seen it, no Where to watch button, and a thumbs-down that stays lit and undoes", async () => {
  const { window, doc, errors } = await page({ me: { joinedAt: 1, welcomed: true, entries: {} } });
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await pause(50);
  assert.equal(doc.querySelector('#sheet .status [data-status="watched"]').textContent.trim(), "I've seen it");
  assert.equal(doc.querySelector('#sheet .status [data-sheet="watch"]'), null, "the Where to watch button is gone");
  assert.equal([...doc.querySelectorAll("#sheet .status a")].some((a) => a.textContent.includes("Where to watch")), false);
  assert.equal(doc.querySelector("#sheet .sheet").textContent.includes("Not interested"), false, "no Not interested text link");
  const nope = () => doc.querySelector('#sheet .sh-tools .sh-nope');
  assert.equal(nope().getAttribute("aria-label"), "Not interested");
  assert.equal(nope().getAttribute("aria-pressed"), "false");
  nope().click();
  await pause(50);
  assert.ok(doc.querySelector("#sheet .sheet"), "the movie stays open");
  assert.equal(nope().getAttribute("aria-pressed"), "true", "lit");
  nope().click();
  await pause(50);
  assert.equal(nope().getAttribute("aria-pressed"), "false", "tapped again: undone");
  doc.querySelector('#sheet [data-status="watched"]').click();
  await pause(50);
  assert.equal(doc.querySelector('#sheet .status [data-status="watched"]').textContent.trim(), "✓ Watched");
  assert.equal(nope(), null, "no thumbs-down once you've seen it");
  assert.deepEqual(errors, []);
  window.close();
});

test("the review box counts, says when it isn't saved, and Ctrl+Enter saves", async () => {
  const { window, doc, errors } = await page(watched(4));
  doc.querySelector(`[data-open="${DARK_KNIGHT}"]`).click();
  await pause(50);
  const box = () => doc.querySelector("#sheet textarea[data-draft]");
  assert.equal(doc.querySelector("#rv-count").textContent, "0 / 4000");
  assert.equal(doc.querySelector("#rv-save").textContent, "Save review");
  box().value = "Great villain.";
  box().dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(doc.querySelector("#rv-count").textContent, "14 / 4000");
  assert.equal(doc.querySelector("#rv-state").textContent, "Not saved yet");
  box().dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
  await pause(80);
  assert.equal(doc.querySelector("#rv-state").textContent, "Saved today");
  assert.equal(doc.querySelector("#rv-save").textContent, "Update review");
  assert.equal(box().value, "Great villain.");
  assert.deepEqual(errors, []);
  window.close();
});
