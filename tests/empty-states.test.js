// The polish pass (NOD-473): one look for empty spots, pages that can't show, and the
// first-moment toasts. Words and markup only, so this file needs no browser.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { unlockToast, FIRST_NEXT } from "../src/logic/first-moments.js";
import { ACHIEVEMENTS } from "../src/logic/achievements.js";

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");

test("a first moment's toast names the badge and says what it unlocked", () => {
  assert.deepEqual(unlockToast([{ id: "watched-1", name: "Opening Night" }]),
    { text: "Badge unlocked: Opening Night. Give it stars so Markey learns your taste.", first: true });
  assert.deepEqual(unlockToast([{ id: "marked-1", name: "Noted" }]),
    { text: "Badge unlocked: Noted. It's saved in your Library.", first: true });
  assert.match(unlockToast([{ id: "friends-1", name: "Plus One" }]).text, /Plus One\. Tap their picture/);
});

test("two firsts in one tap: the rating speaks, and the count is still right", () => {
  const t = unlockToast([{ id: "hours-1", name: "First Hour" }, { id: "watched-1", name: "Opening Night" }, { id: "rated-1", name: "First Verdict" }]);
  assert.equal(t.text, "3 badges unlocked, including First Verdict. Every rating sharpens your picks.");
  assert.equal(t.first, true);
});

test("a later badge keeps the plain toast, and nothing earned says nothing", () => {
  assert.deepEqual(unlockToast([{ id: "watched-50", name: "Half Century" }]), { text: "Badge unlocked: Half Century", first: false });
  assert.deepEqual(unlockToast([{ id: "watched-5", name: "Getting Started" }, { id: "hours-10", name: "Ten-Hour Tour" }]),
    { text: "2 badges unlocked, including Ten-Hour Tour", first: false });
  assert.deepEqual(unlockToast([]), { text: "", first: false });
});

test("every first moment points at a badge that really exists", () => {
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  for (const id of Object.keys(FIRST_NEXT)) assert.ok(ids.has(id), `${id} is a real badge`);
});

test("empty spots use the shared piece, not a grey line that folds behind an ⓘ", async () => {
  const dir = new URL("../src/ui/", import.meta.url);
  const files = [...(await readdir(dir)).map((f) => `src/ui/${f}`), ...(await readdir(new URL("views/", dir))).map((f) => `src/ui/views/${f}`)].filter((f) => f.endsWith(".js"));
  for (const f of files) {
    const js = await read(f);
    assert.doesNotMatch(js, /class="sub">(Nothing|No [a-z]+ yet|Quiet lately)/, `${f}: an empty message written as p.sub gets hidden by ui/info.js. Use emptyState() or class="mm-none".`);
  }
  const info = await read("src/ui/info.js");
  assert.match(info, /\.oops, \.mm-empty/, "ui/info.js never folds a line inside an empty state or an oops page");
});

test("the shared empty state and oops page are styled once, with theme colours", async () => {
  const css = `${await read("src/styles/components.css")}\n${await read("src/styles/home.css")}\n${await read("src/styles/screens.css")}`;
  const rule = css.match(/\.mm-empty\{[^}]+\}/)?.[0] || "";
  assert.match(rule, /var\(--surface\)/);
  assert.match(rule, /var\(--line\)/);
  assert.doesNotMatch(rule, /#[0-9a-f]{3,8}\b/i, "no fixed colour: every theme restyles it");
  assert.equal(css.match(/^\.btn\.big\{/gm).length, 1, ".btn.big is defined once");
  for (const [file, old] of [["components.css", ".taste-empty{"], ["screens.css", ".taste-empty{"], ["diary.css", ".dy-empty{"], ["friends-social.css", ".fr-none{"], ["lists.css", ".lst-empty{"]]) {
    assert.ok(!(await read(`src/styles/${file}`)).includes(old), `${old} went away: the shared .mm-empty styles it now`);
  }
});
