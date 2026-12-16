// The movie card's look: poster colours and title style (src/logic/look.js).
import test from "node:test";
import assert from "node:assert/strict";
import { paletteFromPixels, titleStyle } from "../../src/logic/look.js";
import { useBrowser } from "../helpers/browser.js";

const fill = (n, [r, g, b]) => { const a = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) a.set([r, g, b, 255], i * 4); return a; };
const join = (...parts) => { const out = new Uint8ClampedArray(parts.reduce((t, p) => t + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const light = (css) => Number(css.match(/(\d+)%\)$/)[1]);
const hue = (css) => Number(css.match(/hsl\((\d+)/)[1]);

test("look: an orange desert poster gives an orange accent on a dark card", () => {
  const p = paletteFromPixels(join(fill(300, [200, 120, 40]), fill(100, [20, 15, 10])));
  assert.ok(hue(p.accent) >= 20 && hue(p.accent) <= 40, p.accent);
  assert.ok(light(p.bg) <= 12, "background stays dark");
});

test("look: a white poster still gives a dark card and a readable accent", () => {
  const p = paletteFromPixels(fill(400, [250, 250, 250]));
  assert.ok(light(p.bg) <= 12);
  assert.ok(light(p.accent) <= 66 && light(p.accent) >= 52);
});

test("look: a black-and-white poster falls back to MovieMarkey red", () => {
  const p = paletteFromPixels(join(fill(200, [10, 10, 10]), fill(200, [128, 128, 128])));
  assert.equal(hue(p.accent), 355);
});

test("look: button text is dark on yellow, light on blue", () => {
  assert.equal(paletteFromPixels(fill(100, [250, 210, 40])).onAccent, "#160b10");
  assert.equal(paletteFromPixels(fill(100, [30, 60, 200])).onAccent, "#ffffff");
});

test("look: nothing to sample gives no palette, so the card keeps its normal colours", () => {
  assert.equal(paletteFromPixels(null), null);
  assert.equal(paletteFromPixels(new Uint8ClampedArray([0, 0, 0, 0])), null); // fully see-through
});

test("look: title style follows the main genre", () => {
  assert.equal(titleStyle(["Horror", "Comedy"]), "tall");
  assert.equal(titleStyle(["Romance"]), "serif");
  assert.equal(titleStyle(["Sci-Fi", "Drama"]), "wide");
  assert.equal(titleStyle(["Animation"]), "round");
  assert.equal(titleStyle([]), "tall");
});

// The browser side (src/ui/movie-page/look.js): reads the tiny poster through a canvas, once per movie.
// A pretend Image loads when the test says so; a pretend canvas hands back orange pixels.
async function posterReader(t, { canvasFails = false } = {}) {
  const images = [];
  class Image { constructor() { images.push(this); } }
  const { window } = useBrowser(t, { extra: { Image } });
  const orange = new Uint8ClampedArray(24 * 36 * 4).map((_, i) => [230, 120, 20, 255][i % 4]);
  window.HTMLCanvasElement.prototype.getContext = () => {
    if (canvasFails) throw new Error("tainted canvas");
    return { drawImage() {}, getImageData: () => ({ data: orange }) };
  };
  return { images, ui: await import(`../../src/ui/movie-page/look.js?copy=${Math.random()}`) };
}

test("look: a poster is read once, from TMDB's smallest picture, and its palette kept", async (t) => {
  const { images, ui } = await posterReader(t);
  let drawn = 0;
  ui.loadLook("dune-2021", "/dune.jpg", () => drawn++);
  ui.loadLook("dune-2021", "/dune.jpg"); // asked again while loading: no second read
  assert.equal(images.length, 1);
  assert.equal(images[0].src, "https://image.tmdb.org/t/p/w92/dune.jpg");
  assert.equal(images[0].crossOrigin, "anonymous", "TMDB allows reading its pictures");
  assert.equal(ui.lookOf("dune-2021"), null, "nothing until it has loaded");
  images[0].onload();
  assert.equal(drawn, 1, "the card is drawn again in its colours");
  assert.ok(ui.lookOf("dune-2021"), "a palette now");
  ui.loadLook("dune-2021", "/dune.jpg");
  assert.equal(images.length, 1, "read once per visit");
});

test("look: a strange poster path is never fetched, and a poster that fails keeps the normal colours", async (t) => {
  const { images, ui } = await posterReader(t, { canvasFails: true });
  ui.loadLook("a", "https://evil.example/x.jpg");
  ui.loadLook("b", null);
  ui.loadLook("c", "/../../x.svg");
  assert.equal(images.length, 0);
  ui.loadLook("d", "/d.png");
  images[0].onload(); // the canvas refuses to be read
  assert.equal(ui.lookOf("d"), null);
  ui.loadLook("e", "/e.webp");
  images[1].onerror();
  assert.equal(ui.lookOf("e"), null);
  ui.loadLook("e", "/e.webp");
  assert.equal(images.length, 2, "a failed poster isn't asked for again this visit");
});
