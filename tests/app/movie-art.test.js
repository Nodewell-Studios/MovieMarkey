// Big movie art (NOD-560): the wide TMDB backdrop behind Home's billboard. Which of the 48
// small files holds a movie, how the TMDB scripts write them, and how the page fills the
// billboard from them: only the pick showing and the next one, on computers only, and a
// picture that fails leaves today's look.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { CATALOG } from "../../src/data/movies.js";
import { SHARDS, shardOf, backdropUrl, isBackdropPath } from "../../src/logic/backdrops.js";
import { createMovieArt } from "../../src/ui/movie-art.js";
import { RULES } from "../../src/ui/app/tab-parts.js";
import { readBackdrops, writeBackdrops, fillBackdrops, backdropEntry } from "../../scripts/backdrops-file.mjs";

test("movie art: every movie id has one fixed file out of 48", () => {
  const ids = ["heat-1995", "the-godfather-1972", "amélie-2001", "", "x"];
  for (const id of ids) {
    const n = shardOf(id);
    assert.ok(Number.isInteger(n) && n >= 0 && n < SHARDS, `${id} -> ${n}`);
    assert.equal(shardOf(id), n, "the same id always lands in the same file");
  }
  // Spread out: the real catalog's movies fill every file about evenly (none over 1.5 times its share),
  // so no file the billboard loads is much bigger than the rest.
  const count = new Array(SHARDS).fill(0);
  for (const m of CATALOG) count[shardOf(m.id)] += 1;
  const share = CATALOG.length / SHARDS;
  assert.ok(Math.min(...count) > share / 1.5 && Math.max(...count) < share * 1.5, count.join(","));
});

test("movie art: only a TMDB picture path becomes an address", () => {
  assert.equal(backdropUrl("/abc_12-3.jpg"), "https://image.tmdb.org/t/p/w1280/abc_12-3.jpg");
  for (const bad of ["//evil.com/x.jpg", "/a/../b.jpg", "abc.jpg", "/abc.svg", "/abc.jpg?x=1", null, 7, undefined]) {
    assert.equal(backdropUrl(bad), "", String(bad));
    assert.equal(isBackdropPath(bad), false);
  }
  assert.equal(backdropEntry({ backdrop_path: "/wide.jpg" }), "/wide.jpg");
  assert.equal(backdropEntry({ backdrop_path: null }), null, "TMDB has none: saved as null, so it isn't asked again");
  assert.equal(backdropEntry(undefined), null);
});

test("movie art: the scripts write 48 files, one movie per line, and read them back", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "art-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const catalog = [{ id: "heat-1995" }, { id: "alien-1979" }, { id: "gone-2020" }, { id: "never-asked-2001" }];
  const n = await writeBackdrops(catalog, { "heat-1995": "/heat.jpg", "alien-1979": null, "gone-2020": "/gone.jpg", "not-in-catalog": "/x.jpg" }, dir);
  assert.equal(n, 2, "two movies have a picture");
  assert.equal((await readdir(dir)).length, SHARDS);
  const file = await readFile(join(dir, `${String(shardOf("heat-1995")).padStart(2, "0")}.json`), "utf8");
  assert.match(file, /^\{\n.*"heat-1995":"\/heat\.jpg"/s);
  const back = await readBackdrops(dir);
  assert.deepEqual(back, { "heat-1995": "/heat.jpg", "alien-1979": null, "gone-2020": "/gone.jpg" }, "a movie that left the catalog drops out");
});

test("movie art: TMDB is asked only for movies with a TMDB number and nothing saved; a failed one is tried next time", async () => {
  const catalog = [{ id: "saved-1" }, { id: "new-2" }, { id: "fails-3" }, { id: "no-number-4" }];
  const posters = { "saved-1": ["/p.jpg", 11], "new-2": ["/p.jpg", 22], "fails-3": ["/p.jpg", 33], "no-number-4": [null, 0] };
  const backdrops = { "saved-1": "/kept.jpg" };
  const asked = [];
  const tmdb = async (path) => {
    asked.push(path);
    if (path === "/movie/33") throw new Error("TMDB 500");
    return { backdrop_path: "/new.jpg" };
  };
  assert.deepEqual(await fillBackdrops(catalog, posters, backdrops, tmdb), { asked: 2, failed: 1 });
  assert.deepEqual(asked.sort(), ["/movie/22", "/movie/33"]);
  assert.deepEqual(backdrops, { "saved-1": "/kept.jpg", "new-2": "/new.jpg" });
});

// A billboard of three picks (the second showing) and a lone hero, as ui/shelves.js draws them.
function page() {
  const dom = new JSDOM(`<body>
    <section class="billboard">
      ${["a-1", "b-2", "c-3"].map((id, i) => `<section class="hero bb-slide${i === 1 ? " on" : ""}" data-pick="${id}">
        <div class="hero-bg"><div class="hero-backdrop" data-id="${id}"></div></div></section>`).join("")}
    </section></body>`);
  return dom.window;
}
const files = { "a-1": "/a.jpg", "b-2": "/b.jpg", "c-3": "/c.jpg" };
const art = (doc, over = {}) => {
  const loads = [];
  const fill = createMovieArt({ dir: "assets/art.x/", wide: () => true, load: async (url) => { loads.push(url); return files; }, ...over });
  return { fill: () => fill(doc), loads };
};
const pic = (doc, id) => doc.querySelector(`.hero-backdrop[data-id="${id}"] img`);

test("movie art: the pick showing and the next one get their picture; the others wait", async () => {
  const { document } = page();
  const { fill, loads } = art(document);
  await fill();
  assert.equal(pic(document, "b-2")?.getAttribute("src"), "https://image.tmdb.org/t/p/w1280/b.jpg");
  assert.equal(pic(document, "c-3")?.getAttribute("src"), "https://image.tmdb.org/t/p/w1280/c.jpg");
  assert.equal(pic(document, "a-1"), null, "the pick after next waits until the billboard moves");
  assert.ok(loads.every((u) => /^assets\/art\.x\/\d+\.json$/.test(u)), loads.join(" "));
  assert.equal(new Set(loads).size, loads.length, "each small file is loaded once");
});

test("movie art: the picture fades in once it arrives; a redraw shows it at once; a broken one goes", async () => {
  const win = page();
  const { document } = win;
  const { fill } = art(document);
  await fill();
  const img = pic(document, "b-2");
  assert.ok(!img.classList.contains("art-in"), "hidden until it has arrived");
  img.dispatchEvent(new win.Event("load"));
  assert.ok(img.classList.contains("art-in"));
  pic(document, "c-3").dispatchEvent(new win.Event("error"));
  assert.equal(pic(document, "c-3"), null, "a picture that won't load is taken away: the blurred poster shows");
  // A redraw puts a fresh empty box on the page: the picture that already arrived shows straight away.
  document.querySelector('.hero-backdrop[data-id="b-2"]').replaceChildren();
  await fill();
  assert.ok(pic(document, "b-2").classList.contains("art-now"), "no second fade");
});

test("movie art: nothing on phones, nothing when the files weren't published, nothing for a bad path", async () => {
  const { document } = page();
  await art(document, { wide: () => false }).fill();
  await art(document, { dir: "" }).fill();
  assert.equal(document.querySelectorAll(".hero-backdrop img").length, 0);
  await art(document, { load: async () => ({ "b-2": "https://evil.example/x.jpg", "c-3": null }) }).fill();
  assert.equal(document.querySelectorAll(".hero-backdrop img").length, 0);
  await art(document, { load: async () => null }).fill(); // a broken file: no crash
  assert.equal(document.querySelectorAll(".hero-backdrop img").length, 0);
});

test("movie art: a redraw of Home leaves the picture where it is (the box's insides are the page's own)", () => {
  const { document } = page();
  assert.ok(document.querySelector(".hero-backdrop").matches(RULES.own));
});
