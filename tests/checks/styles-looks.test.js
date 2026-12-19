// Three look rules read straight from the code, no browser (STANDARDS 4.1, 4.7 and 4.8).
//   - 4.7 No fixed style="..." in a template: an inline style only carries a value that changes
//     (it holds a ${...}). A fixed look belongs in a CSS file, where the themes can reach it.
//   - 4.8 One home per class: a class's LOOK (fill, border, corners, shadow, text colour and
//     font) is set in one CSS file. Another file may place it (margin, gap, width,
//     padding, size, position...) but not restyle it. The layer files are allowed: themes, glass,
//     snappy, easy-use. public-profile.css is its own page with its own copy.
//   - 4.1 for code: a colour written as #hex lives in themes.css, or in a JS file only in
//     src/data/palette.js and the two drawing files (avatars.js, badge-art.js), so the themes
//     and one list of colours stay in charge.
//
// KNOWN lives in tests/checks/looks-known/<part>.json, one file per build part of the Looks
// plan (NOD-551). It can only shrink; A+ is every file at {}.
//
// If you do this: write `.dy-acts .btn{background:var(--gold)}` in diary.css
// Then this happens: "one home per class" fails with "btn@diary.css". Use a kit class, or change
// .btn's look in its home (components.css) for every screen.
//
// If you do this: write `const RED = "#de2a35"` in a screen's JS file
// Then this happens: "colours in code" fails and names the file. Put it in src/data/palette.js.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const ROOT = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const walk = (dir) => readdirSync(new URL(dir, ROOT), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(`${dir}${e.name}/`) : [`${dir}${e.name}`]));
const KNOWN_DIR = new URL("tests/checks/looks-known/", ROOT);
const KNOWN = readdirSync(KNOWN_DIR).filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(new URL(f, KNOWN_DIR), "utf8")));
const allowed = (what) => KNOWN.flatMap((k) => k[what] || []);

// `found` must be exactly what the KNOWN files allow: nothing new, and nothing fixed.
// SHOW=1 prints what each check found, for when a KNOWN file needs a line taken out.
function ratchet(what, found) {
  if (process.env.SHOW) console.log(`SHOW ${what}: ${JSON.stringify(found)}`);
  const ok = allowed(what);
  assert.deepEqual(found.filter((x) => !ok.includes(x)), [], `${what}: new breaks (fix them, don't list them)`);
  assert.deepEqual(ok.filter((x) => !found.includes(x)), [], `${what}: fixed, take them out of looks-known`);
}

const LAYERS = new Set(["themes.css", "glass.css", "snappy.css", "easy-use.css", "public-profile.css"]);
const LOOK = /^(background|border|box-shadow|color|font|letter-spacing|text-transform|line-height|opacity|backdrop-filter)/;

// Every rule that sets a look property: the class it styles (the last part of the selector),
// and whether the selector is that class alone (".btn" or ".btn:hover", not ".btn.pri").
function lookRules(file, css) {
  const out = [];
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@(media|supports|container)[^{]*\{/g, "");
  for (const [, selectors, body] of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!body.split(";").some((d) => LOOK.test(d.split(":")[0].trim()))) continue;
    for (const sel of selectors.split(",")) {
      const parts = sel.trim().split(/[\s>+~]+/);
      const cls = parts.at(-1).match(/^\.([a-zA-Z][\w-]*)/)?.[1];
      if (cls) out.push({ file, cls, alone: parts.length === 1 && new RegExp(`^\\.${cls}(:[\\w-]+)*$`).test(parts[0]) });
    }
  }
  return out;
}

// "class@file" for every file that restyles a class whose home is another file. The home is the
// file that styles the class alone; if none or several do, the one with the most rules for it.
function strayLooks(rules) {
  const byClass = Object.groupBy(rules, (r) => r.cls);
  const out = [];
  for (const [cls, list] of Object.entries(byClass)) {
    const files = [...new Set(list.map((r) => r.file))];
    if (files.length < 2) continue;
    const score = (f) => list.filter((r) => r.file === f && r.alone).length * 1000 + list.filter((r) => r.file === f).length;
    const home = files.toSorted((a, b) => score(b) - score(a) || a.localeCompare(b))[0];
    out.push(...files.filter((f) => f !== home).map((f) => `${cls}@${f}`));
  }
  return out.sort();
}

test("4.8 one home per class: a class's look is set in one CSS file", () => {
  const files = readdirSync(new URL("src/styles/", ROOT)).filter((f) => f.endsWith(".css") && !LAYERS.has(f));
  ratchet("oneHome", strayLooks(files.flatMap((f) => lookRules(f, read(`src/styles/${f}`)))));
});

test("4.8 the home finder: a class styled alone in one file lives there", () => {
  const rules = [...lookRules("components.css", ".btn{background:none}.chip{color:red}"), ...lookRules("diary.css", ".dy .btn{border:0}.dy .btn{margin:0}")];
  assert.deepEqual(strayLooks(rules), ["btn@diary.css"]);
  assert.deepEqual(lookRules("a.css", ".row .btn{margin:4px;gap:2px}"), [], "placing a class is not restyling it");
});

test("4.7 an inline style in a template only carries a value that changes", () => {
  const found = [];
  for (const file of [...walk("src/ui/"), "src/index.html"].filter((f) => /\.(js|html)$/.test(f))) {
    read(file).split("\n").forEach((line, i) => {
      if (line.trim().startsWith("//")) return;
      for (const [attr] of line.matchAll(/style="[^"]*"/g)) if (!attr.includes("${")) found.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(found, [], "fixed inline styles: move the look into the screen's CSS file");
});

test("4.1 colours in code: #hex only in src/data/palette.js and the two drawing files", () => {
  const OK = new Set(["src/data/palette.js", "src/ui/avatars.js", "src/ui/badge-art.js"]);
  const counts = {};
  for (const file of walk("src/").filter((f) => f.endsWith(".js") && !OK.has(f))) {
    const code = read(file).split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    const n = code.match(/["'`]#[0-9a-fA-F]{3,8}\b/g)?.length || 0;
    if (n) counts[file] = n;
  }
  ratchet("codeColours", Object.entries(counts).map(([f, n]) => `${f}: ${n}`));
});
