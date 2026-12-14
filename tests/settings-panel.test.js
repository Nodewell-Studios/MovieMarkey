// The Settings panel (src/ui/settings.js, src/styles/settings.css) and its device-only
// settings (src/ui/prefs.js): sections, the section list, and that each new setting
// really changes what the page does, and survives a reload.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM, VirtualConsole } from "jsdom";
import { privacyView } from "../src/ui/privacy.js";
import { testPage } from "./built-page.js";

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), "utf8");
const pages = [];
afterEach(() => { for (const w of pages.splice(0)) w.close(); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what) {
  for (const end = Date.now() + 10_000; Date.now() < end; await wait(25)) if (check()) return;
  assert.fail(`never happened: ${what}`);
}

async function open(saved, hash = "") {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => errors.push(e.message));
  const dom = new JSDOM(await testPage(), {
    url: `https://example.test/${hash}`, runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) { if (saved) window.localStorage.setItem("moviemarkey:device", JSON.stringify(saved)); },
  });
  pages.push(dom.window);
  const doc = dom.window.document;
  await until(() => doc.querySelector(".gear") && !doc.querySelector("#view .skel"), "the app drew");
  return { window: dom.window, doc, errors, saved: () => JSON.parse(dom.window.localStorage.getItem("moviemarkey:device") || "{}") };
}

test("Settings is in sections, with a list that jumps to each one", async () => {
  const { doc, errors } = await open(null, "#home");
  doc.querySelector(".gear").click();
  await until(() => doc.querySelector("#settings-panel"), "Settings opened");
  const ids = [...doc.querySelectorAll("#settings-panel .set-sec")].map((s) => s.id);
  assert.deepEqual(ids, ["set-look", "set-browse", "set-sound", "set-picks", "set-privacy", "set-alerts", "set-tv", "set-data", "set-account"]);
  const nav = [...doc.querySelectorAll("[data-set-jump]")];
  assert.deepEqual(nav.map((b) => b.dataset.setJump), ids.map((id) => id.slice(4)), "one list entry per section");
  assert.equal(nav.every((b) => b.tagName === "BUTTON"), true, "buttons, not links: a #set-... address would send the page behind to Home");
  assert.equal(doc.querySelectorAll("[data-set-jump][aria-current]").length, 1);
  nav[2].click();
  assert.equal(doc.querySelector("[data-set-jump][aria-current]").dataset.setJump, "sound");
  assert.equal(doc.defaultView.location.hash, "#home", "jumping doesn't change the tab behind");
  // The theme picker lives in Appearance.
  assert.ok(doc.querySelector("#set-look .themes"));
  assert.deepEqual(errors, []);
});

test("the new device settings are saved, and a tampered save falls back to the defaults", async () => {
  const { doc, saved } = await open({ startTab: "<script>", hoverPreview: "yes", shortcuts: 0, sorts: { watched: 5, want: "rating" } }, "#home");
  doc.querySelector(".gear").click();
  await until(() => doc.querySelector("#settings-panel"), "Settings opened");
  assert.equal(doc.querySelector('[data-starttab="home"]').getAttribute("aria-pressed"), "true");
  assert.equal(doc.querySelector("#set-hover").checked, true);
  assert.equal(doc.querySelector("#set-keys").checked, true);

  doc.querySelector('[data-starttab="library"]').click();
  assert.equal(saved().startTab, "library");
  for (const [id, key] of [["set-billboard", "billboardAuto"], ["set-hover", "hoverPreview"], ["set-keys", "shortcuts"], ["set-sort", "rememberSort"]]) {
    const box = doc.querySelector(`#${id}`);
    box.checked = false;
    box.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
    assert.equal(saved()[key], false, key);
  }
  assert.deepEqual(saved().sorts, {}, "turning remember off forgets the order");
  await until(() => doc.querySelector(".keys-help.off"), "the shortcut list hides when shortcuts are off (Settings redraws on the next frame)");
});

test("Open MovieMarkey on: a link with no #tab opens the picked tab, a link with one is obeyed", async () => {
  const a = await open({ startTab: "library" });
  assert.equal(a.window.location.hash, "#library");
  const b = await open({ startTab: "library" }, "#search");
  assert.equal(b.window.location.hash, "#search");
});

test("keyboard shortcuts off: 1 to 5 and / do nothing, Esc still closes", async () => {
  const { window, doc } = await open({ shortcuts: false }, "#home");
  const press = (key) => doc.body.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  press("3");
  press("/");
  await wait(50);
  assert.equal(window.location.hash, "#home");
  doc.querySelector(".gear").click();
  await until(() => doc.querySelector("#settings-panel"), "Settings opened");
  press("Escape");
  await until(() => !doc.querySelector("#settings-panel"), "Esc closed Settings");
});

test("What we store and the Privacy Policy name the new device settings", async () => {
  const panel = privacyView({}, true);
  assert.match(panel, /which tab MovieMarkey opens on/);
  assert.match(panel, /keyboard shortcuts/);
  const policy = await read("site/privacy.html");
  assert.match(policy, /which tab the site opens on/);
  assert.match(policy, /how you sort your Library/);
});

test("the Exclude box suggests as you type, 40 at most, instead of drawing every movie up front", async () => {
  const { doc } = await open(null, "#home");
  doc.querySelector(".gear").click();
  await until(() => doc.querySelector("#exclude-input"), "Settings opened");
  assert.equal(doc.querySelectorAll("#exclude-list option").length, 0, "nothing drawn until you type");
  const box = doc.querySelector("#exclude-input");
  box.value = "the";
  box.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
  const n = doc.querySelectorAll("#exclude-list option").length;
  assert.ok(n > 0 && n <= 40, `${n} suggestions`);
  box.value = "horr";
  box.dispatchEvent(new doc.defaultView.Event("input", { bubbles: true }));
  assert.equal(doc.querySelector("#exclude-list option").value, "Horror", "genres come first");
});
