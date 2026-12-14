// The design rules (STANDARDS.md, Visual design 1, 2 and 4), checked on every style file.
// No browser needed: it reads src/styles/*.css as text.
//
// If you do this: write a colour like #3a1220 straight into components.css
// Then this happens: "every colour is a theme variable" fails and names the file and line.
// Fix: use a name from the :root block at the top of themes.css (or add one there).
//
// If you do this: give something a coloured glow (box-shadow:0 0 20px var(--gold))
// Then this happens: "no neon" fails. Glows are only allowed inside the Neon look's block in
// themes.css. A dark shadow (var(--k-50)) or a sharp ring (0 0 0 3px var(--gold)) is fine.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const dir = new URL("../src/styles/", import.meta.url);
const files = (await readdir(dir)).filter((f) => f.endsWith(".css")).sort();
const css = Object.fromEntries(await Promise.all(files.map(async (f) => [f, await readFile(new URL(f, dir), "utf8")])));

// Comments become spaces (same length, so line numbers stay right).
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
const lineOf = (s, i) => s.slice(0, i).split("\n").length;

// Blanks out what's allowed to hold a hex colour: the fallback in var(--name,#hex).
function hideFallbacks(s) {
  let out = "";
  for (let i = 0; i < s.length; ) {
    if (!s.startsWith("var(", i)) { out += s[i++]; continue; }
    let depth = 0, j = i;
    for (; j < s.length; j++) { if (s[j] === "(") depth++; else if (s[j] === ")" && !--depth) break; }
    const inner = s.slice(i, j + 1), comma = inner.indexOf(",");
    out += comma < 0 ? inner : inner.slice(0, comma) + inner.slice(comma).replace(/[^\n)]/g, " ");
    i = j + 1;
  }
  return out;
}

test("every colour is a theme variable: no hex colour outside themes.css", () => {
  const bad = [];
  for (const [f, raw] of Object.entries(css)) {
    if (f === "themes.css") continue;
    let s = hideFallbacks(noComments(raw));
    // The public profile page doesn't load themes.css, so its first :root block carries its own copy.
    if (f === "public-profile.css") s = s.replace(/:root\{[^}]*\}/, (m) => m.replace(/[^\n]/g, " "));
    for (const m of s.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) bad.push(`${f}:${lineOf(s, m.index)} ${m[0]}`);
  }
  assert.deepEqual(bad, [], `write var(--name) instead, with the colour named in themes.css:\n${bad.join("\n")}`);
});

// Shadow layers, split on the commas between layers (not the ones inside var() or color-mix()).
function layers(value) {
  const out = []; let depth = 0, start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth++; else if (value[i] === ")") depth--;
    else if (value[i] === "," && !depth) { out.push(value.slice(start, i)); start = i + 1; }
  }
  return [...out, value.slice(start)].map((l) => l.trim());
}
// Colours a soft shadow may use: dark ones, see-through white, and the page's own background.
const plain = /^(var\(--(k-\d+|black|shade|night|bg|surface|w-\d+|white|glass-[a-z]+)\)|transparent|currentColor)$/;
const colourOf = (layer) => layer.replace(/\binset\b/, "").replace(/-?[\d.]+(px|em|rem)?(?=\s|$)/g, "").trim()
  .replace(/^color-mix\(in srgb,(var\(--[a-z0-9-]+\)) \d+%,transparent\)$/, "$1");

test("no neon: coloured glows only inside the Neon look's own block", () => {
  const bad = [];
  for (const [f, raw] of Object.entries(css)) {
    const s = noComments(raw);
    for (const m of s.matchAll(/(?<![\w-])(box-shadow|text-shadow|drop-shadow)\s*[:(]\s*([^;}]+)/g)) {
      // The Neon look's own rules, and the little drawing of the Neon look in the theme picker.
      if (f === "themes.css" && /data-skin=neon|\.tp-strip\.glow/.test(s.slice(s.lastIndexOf("}", m.index), m.index))) continue;
      for (const layer of layers(m[2].replace(/\)\s*$/, m[1] === "drop-shadow" ? "" : ")").replace(/!important/, ""))) {
        const nums = layer.replace(/\binset\b/, "").match(/-?[\d.]+(px)?(?=\s|$)/g) || [];
        const blur = parseFloat(nums[2] ?? "0"); // x, y, then blur
        if (!(blur > 0)) continue;                    // a sharp ring or a hard edge: fine
        const colour = colourOf(layer);
        if (!colour || plain.test(colour) || /^var\(--t-(fade|bar|deep|sk\d)/.test(colour)) continue;
        bad.push(`${f}:${lineOf(s, m.index)} ${m[1]}: ${layer}`);
      }
    }
  }
  assert.deepEqual(bad, [], `a coloured glow outside the Neon look. Use a dark shadow or a sharp ring:\n${bad.join("\n")}`);
});
