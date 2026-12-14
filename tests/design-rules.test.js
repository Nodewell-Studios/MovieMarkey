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

// ---------- Sizes (STANDARDS.md, Visual design 2) ----------
const decls = (prop) => Object.entries(css).flatMap(([f, raw]) => {
  const s = noComments(raw);
  return [...s.matchAll(new RegExp(`(?<![\\w-])${prop}\\s*:\\s*([^;}]+)`, "g"))].map((m) => ({ f, line: lineOf(s, m.index), value: m[1].trim() }));
});
const report = (list) => list.map((d) => `${d.f}:${d.line} ${d.value}`).join("\n");

test("corners: only the six --r- sizes (or none)", () => {
  const bad = decls("border-radius").filter((d) => !d.value.split(/\s+/).every((v) => v === "0" || /^var\(--r-(sm|md|lg|xl|pill|round)\)$/.test(v)));
  assert.deepEqual(report(bad), "", "use var(--r-sm|md|lg|xl|pill|round), from themes.css");
});

test("text: only the eight --fs- steps, and nothing under 12px", () => {
  const px = (v) => [...v.matchAll(/(?<![\w.-])([\d.]+)px/g)].map((m) => +m[1]);
  // Allowed: a step, a size relative to the parent (em, inherit), a big display size (30px and up),
  // or a size that grows with the screen (clamp) whose smallest is 12px or more.
  const ok = (v) => /^var\(--fs-[1-8]\)$|^inherit$|^[\d.]+em$/.test(v) || px(v).every((n) => n >= 30) ||
    (/^clamp\(/.test(v) && px(v)[0] >= 12);
  // The drawn posters' own title and year (.pt, .pm) are poster art that shrinks with the poster.
  const art = (d) => d.f === "components.css" && /cqw/.test(d.value) && /^\.p[tm]\b|^\.poster\.(l|xl) \.pt/.test(css[d.f].split("\n")[d.line - 1].trim());
  const bad = decls("font-size").filter((d) => !ok(d.value) && !art(d));
  // In the font shorthand the size sits before the slash or the family; display-font headlines are left out.
  const short = decls("font").filter((d) => !/var\(--disp\)/.test(d.value)).filter((d) => {
    const size = d.value.match(/(var\(--fs-\d\)|clamp\([^)]*\)|[\d.]+(px|em|rem))(?=\/|\s)/)?.[1];
    return size && !ok(size);
  });
  assert.deepEqual(report([...bad, ...short]), "", "use var(--fs-1) to var(--fs-8), from themes.css (12px is the smallest)");
});

test("layers: page layers are the six --z- names; inside a card only -1 to 6", () => {
  const bad = decls("z-index").filter((d) => !/^var\(--z-(bar|pop|sheet|over|toast|skip)\)$/.test(d.value) && !(+d.value >= -1 && +d.value <= 6));
  assert.deepEqual(report(bad), "", "use var(--z-bar|pop|sheet|over|toast|skip), from themes.css");
});

test("screen widths: only the four breakpoints (380, 560, 760, 980)", () => {
  const allowed = new Set(["min-width:380px", "min-width:560px", "min-width:760px", "min-width:980px", "max-width:379px", "max-width:559px", "max-width:759px", "max-width:979px"]);
  const bad = Object.entries(css).flatMap(([f, raw]) => {
    const s = noComments(raw);
    return [...s.matchAll(/@media[^{]*/g)].flatMap((m) => [...m[0].matchAll(/(min|max)-width:\s*(\d+)px/g)]
      .filter((w) => !allowed.has(`${w[1]}-width:${w[2]}px`)).map((w) => `${f}:${lineOf(s, m.index)} ${w[0]}`));
  });
  assert.deepEqual(bad, [], "use one of the four widths");
});
