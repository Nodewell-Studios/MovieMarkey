// The taps and switches inside Settings (src/ui/settings/settings-events.js), called straight with a
// pretend store: the Exclude box, the TV link, deleting your account, your data as a file,
// the switches, and the section list that follows your scrolling.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, tap, type, press } from "../helpers/browser.js";
import { pause, until } from "../wait.js";

// settings-events.js reaches the real Supabase client (store/auth.js), whose BroadcastChannel
// would keep Node running: close it.
after(async () => {
  const { supabase } = await import("../../src/store/auth.js");
  await supabase.auth.stopAutoRefresh();
  supabase.auth.broadcastChannel?.close();
});

const HEAT = { id: "heat-1995", title: "Heat", year: 1995, director: "Michael Mann", cast: ["Al Pacino"], genres: ["Crime"] };
const SECTIONS = ["sound", "privacy", "account"];

async function settings(t, { tv = async () => ({}), del = async () => {}, exportMine = async () => ({ me: {} }), unblocks = true } = {}) {
  const { window, document } = useBrowser(t, { html: `<div class="side" id="settings-panel"><div class="set-top"></div>
    <nav class="set-nav">${SECTIONS.map((s) => `<button data-set-jump="${s}">${s}</button>`).join("")}</nav>
    ${SECTIONS.map((s) => `<section class="set-sec" id="set-${s}"><h3 tabindex="-1">${s}</h3></section>`).join("")}
    <input id="tv-code"><input id="exclude-input" list="exclude-list"><datalist id="exclude-list"></datalist>
    <input type="range" id="set-volume"><span>50%</span></div>` });
  t.mock.method(globalThis, "fetch", async (url) => { throw new Error(`a test tried the internet: ${url}`); });
  const { auth } = await import("../../src/store/auth.js");
  const was = { tv: auth.tv, deleteAccount: auth.deleteAccount, deleteAgain: auth.deleteAgain, signOut: auth.signOut };
  t.after(() => Object.assign(auth, was));
  const calls = [];
  Object.assign(auth, {
    tv: async (...a) => { calls.push(["tv", ...a]); return tv(...a); },
    deleteAccount: async () => { calls.push(["deleteAccount"]); return del(); },
    deleteAgain: () => calls.push(["deleteAgain"]),
    signOut: async () => calls.push(["signOut"]),
  });
  const { bindSettingsEvents } = await import("../../src/ui/settings/settings-events.js");
  const patches = [], toasts = [];
  const store = {
    state: { me: { settings: { exclude: { genres: ["Horror"], people: [], movies: [] }, bellOff: ["friends"] } } },
    patchMe: (p) => { patches.push(p); Object.assign(store.state.me, p); return true; },
    unblock: async (id) => { calls.push(["unblock", id]); return unblocks; },
    exportMine,
  };
  const ui = {};
  let draws = 0;
  bindSettingsEvents({ store, ui, render: () => draws++, toast: (m) => toasts.push(m), getCtx: () => ({ allMovies: [HEAT] }), did: (x) => x });
  const settle = () => pause(0);
  // A button inside the panel, the way Settings draws them.
  const press1 = async (attrs) => {
    document.querySelector(".side").insertAdjacentHTML("beforeend", `<button ${attrs}>x</button>`);
    const b = document.querySelector(".side").lastElementChild;
    b.click();
    b.remove();
    await settle();
  };
  const change = (id, props) => {
    let el = document.getElementById(id);
    if (!el) { document.querySelector(".side").insertAdjacentHTML("beforeend", `<input type="checkbox" id="${id}">`); el = document.getElementById(id); }
    Object.assign(el, props);
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  return { window, document, store, ui, calls, patches, toasts, press1, change, settle, draws: () => draws };
}

test("Exclude box: a genre, a person or a movie (with or without its year) is excluded; anything else is named back", async (t) => {
  const { store, change, patches, toasts, ui } = await settings(t);
  change("exclude-input", { value: "heat (1995)" });
  assert.deepEqual(store.state.me.settings.exclude.movies, ["heat-1995"]);
  change("exclude-input", { value: "al pacino" });
  assert.deepEqual(store.state.me.settings.exclude.people, ["Al Pacino"]);
  change("exclude-input", { value: "HEAT" });
  assert.equal(patches.length, 2, "already excluded: no second save");
  change("exclude-input", { value: "Comedy" });
  assert.deepEqual(store.state.me.settings.exclude.genres, ["Horror", "Comedy"]);
  assert.deepEqual(toasts, ["Excluded", "Excluded", "Excluded"]);
  change("exclude-input", { value: " Nothing like it " });
  assert.equal(ui.excludeMiss, "Nothing like it");
  change("exclude-input", { value: "  " });
  assert.equal(ui.excludeMiss, "");
});

test("Exclude box: suggestions appear from 2 letters, genres, people and movies, at most 40", async (t) => {
  const { document } = await settings(t);
  const box = document.getElementById("exclude-input");
  type(box, "h");
  assert.equal(document.querySelectorAll("#exclude-list option").length, 0);
  type(box, "he");
  const opts = [...document.querySelectorAll("#exclude-list option")].map((o) => `${o.value}|${o.textContent}`);
  assert.ok(opts.includes("Heat (1995)|Movie"));
  type(box, "ma");
  assert.ok([...document.querySelectorAll("#exclude-list option")].some((o) => o.value === "Michael Mann" && o.textContent === "Actor or director"));
  type(box, "r");
  assert.equal(document.querySelectorAll("#exclude-list option").length, 0, "back under 2 letters: cleared");
});

test("taps: un-exclude, the age limit, who can see you, start tab, text size, and unblocking", async (t) => {
  const { store, press1, calls, toasts, draws } = await settings(t);
  await press1('data-unexclude="genres" data-v="Horror"');
  assert.deepEqual(store.state.me.settings.exclude.genres, []);
  await press1('data-unexclude="nope" data-v="x"');
  await press1('data-maxrating="PG-13"');
  assert.equal(store.state.me.settings.maxRating, "PG-13");
  await press1('data-visibility="everyone"');
  assert.equal(store.state.me.settings.profileVisibility, "everyone");
  await press1('data-visibility="anything"');
  assert.equal(store.state.me.settings.profileVisibility, "friends", "anything odd means friends only");
  const { getPrefs } = await import("../../src/ui/settings/prefs.js");
  await press1('data-starttab="library"');
  assert.equal(getPrefs().startTab, "library");
  await press1('data-textpick="large"');
  assert.equal(getPrefs().textSize, "large");
  await press1('data-unblock="sam"');
  assert.deepEqual(calls.at(-1), ["unblock", "sam"]);
  assert.equal(toasts.at(-1), "Unblocked");
  assert.ok(draws() >= 3);
  await press1('data-action="no-such-action"');
});

test("unblocking that fails says so", async (t) => {
  const { press1, toasts } = await settings(t, { unblocks: false });
  await press1('data-unblock="sam"');
  assert.deepEqual(toasts, ["Couldn't unblock right now. Try again."]);
});

test("TV: a code that isn't 6 letters and numbers is refused; a good one links; the server's no is shown", async (t) => {
  let answer = null;
  const { ui, press1, calls, document } = await settings(t, { tv: async () => { if (answer) throw new Error(answer); return { linked: 1 }; } });
  document.getElementById("tv-code").value = "ab-12";
  await press1('data-action="tv-link"');
  assert.equal(ui.tvMsg, "The code on your TV is 6 letters and numbers.");
  assert.equal(ui.tvErr, true);
  assert.equal(calls.length, 0);
  document.getElementById("tv-code").value = "ab c1-23";
  press(document.getElementById("tv-code"), "Enter");
  await pause(0);
  assert.deepEqual(calls[0], ["tv", "claim", { code: "ABC123" }], "tidied to capitals, spaces and dashes dropped");
  assert.match(ui.tvMsg, /^Linked!/);
  assert.equal(ui.tvCode, "");
  assert.equal(ui.tvBusy, false);
  answer = "That code didn't work.";
  document.getElementById("tv-code").value = "ABC123";
  await press1('data-action="tv-link"');
  assert.equal(ui.tvMsg, "That code didn't work.");
  assert.equal(ui.tvErr, true);
  press(document.getElementById("exclude-input"), "Enter"); // Enter elsewhere: not a TV link
  assert.equal(calls.length, 2);
});

test("TV: unlinking every TV says what happens next, or why it couldn't", async (t) => {
  let fail = false;
  const { ui, press1 } = await settings(t, { tv: async () => { if (fail) throw new Error("Couldn't reach MovieMarkey."); } });
  await press1('data-action="tv-unlink"');
  assert.match(ui.tvMsg, /Every TV is unlinked/);
  fail = true;
  await press1('data-action="tv-unlink"');
  assert.equal(ui.tvMsg, "Couldn't reach MovieMarkey.");
  assert.equal(ui.tvErr, true);
});

test("deleting your account: asks first; too long since sign-in offers 'Sign in again'; other errors say so", async (t) => {
  let error = { code: "sign_in_again" };
  const { ui, press1, calls, toasts } = await settings(t, { del: async () => { if (error) throw error; } });
  await press1('data-action="delete-ask"');
  assert.equal(ui.confirmDelete, true);
  await press1('data-action="delete-cancel"');
  assert.equal(ui.confirmDelete, false);
  await press1('data-action="delete-account"');
  assert.equal(ui.confirmDelete, true);
  assert.equal(ui.deleteAgain, "ask");
  await press1('data-action="delete-sign-in"');
  assert.deepEqual(calls.slice(-2), [["deleteAgain"], ["signOut"]]);
  error = new Error("down");
  await press1('data-action="delete-account"');
  assert.deepEqual(toasts, ["Your account wasn't deleted. Try again."]);
  error = null;
  await press1('data-action="delete-account"');
  assert.equal(calls.filter(([w]) => w === "deleteAccount").length, 3);
});

test("your data as a file: made in the browser and saved; a failure points to Copy my data", async (t) => {
  const { window, press1, toasts } = await settings(t, { exportMine: async () => ({ me: { name: "Titus" } }) });
  const saved = [];
  window.URL.createObjectURL = () => "blob:data";
  window.HTMLAnchorElement.prototype.click = function () { saved.push(this.download); };
  globalThis.URL.createObjectURL = () => "blob:data";
  globalThis.URL.revokeObjectURL = () => {};
  await press1('data-action="export-file"');
  assert.deepEqual(saved, ["moviemarkey-my-data.json"]);
  assert.deepEqual(toasts, ["Saved to your downloads as moviemarkey-my-data.json"]);
  const broken = await settings(t, { exportMine: async () => { throw new Error("x"); } });
  await broken.press1('data-action="export-file"');
  assert.deepEqual(broken.toasts, ["Couldn't make the file. Use Copy my data instead."]);
});

test("switches: sound, tips, sorting and the settings saved to your account", async (t) => {
  const { change, store, document } = await settings(t);
  const { getPrefs } = await import("../../src/ui/settings/prefs.js");
  change("set-muted", { checked: true });
  assert.equal(getPrefs().muted, true);
  change("set-volume", { value: "30" });
  assert.equal(getPrefs().volume, 0.3);
  type(document.getElementById("set-volume"), "70");
  assert.equal(document.getElementById("set-volume").nextElementSibling.textContent, "70%", "the label follows the slider");
  change("set-tips", { checked: true });
  assert.deepEqual(getPrefs().tipsSeen, {}, "on again: every tip shows again");
  change("set-tips", { checked: false });
  assert.equal(getPrefs().tips, false);
  change("set-sort", { checked: false });
  assert.deepEqual(getPrefs().sorts, {});
  for (const id of ["set-motion", "set-billboard", "set-hover", "set-keys"]) change(id, { checked: false });
  change("set-unrated", { checked: true });
  change("set-insearch", { checked: true });
  change("set-findable", { checked: false });
  assert.equal(store.state.me.settings.hideUnrated, true);
  assert.equal(store.state.me.settings.excludeInSearch, true);
  assert.equal(store.state.me.settings.findable, false);
  change("set-bell-friends", { checked: true });
  assert.deepEqual(store.state.me.settings.bellOff, [], "a bell line switched back on");
  change("set-bell-recs", { checked: false });
  assert.deepEqual(store.state.me.settings.bellOff, ["recs"]);
  change("something-else", { checked: true });
});

test("section list: a tap scrolls to the section and lights it; on a phone the chip row slides to show it", async (t) => {
  const { document, ui, press1 } = await settings(t);
  const panel = document.getElementById("settings-panel");
  const scrolled = [];
  panel.scrollTo = (o) => scrolled.push(o);
  const nav = document.querySelector(".set-nav");
  const chip = document.querySelector('[data-set-jump="account"]');
  Object.defineProperties(nav, { scrollWidth: { value: 600 }, clientWidth: { value: 300 } });
  Object.defineProperties(chip, { offsetLeft: { value: 500 }, offsetWidth: { value: 80 } });
  nav.scrollLeft = 0;
  tap(document, '[data-set-jump="account"]');
  assert.equal(chip.getAttribute("aria-current"), "true");
  assert.equal(ui.setSection, "account");
  assert.equal(scrolled.length, 1);
  assert.equal(document.activeElement, document.querySelector("#set-account h3"));
  const first = document.querySelector('[data-set-jump="sound"]');
  Object.defineProperties(first, { offsetLeft: { value: 0 }, offsetWidth: { value: 80 } });
  nav.scrollLeft = 200;
  tap(document, '[data-set-jump="sound"]');
  assert.equal(chip.getAttribute("aria-current"), null, "only one lit");
  await press1('data-set-jump="Bad-Id"'); // not a section: nothing happens
  assert.equal(ui.setSection, "sound");
});

test("section list: scrolling the panel lights the section at the top, and the last one at the bottom", async (t) => {
  const { document, window } = await settings(t);
  const panel = document.getElementById("settings-panel");
  const tops = { sound: -500, privacy: 20, account: 900 };
  for (const s of SECTIONS) document.getElementById(`set-${s}`).getBoundingClientRect = () => ({ top: tops[s] });
  panel.getBoundingClientRect = () => ({ top: 0 });
  Object.defineProperties(panel, { clientHeight: { value: 600, configurable: true }, scrollHeight: { value: 2000, configurable: true }, scrollTop: { value: 100, writable: true,
    configurable: true } });
  panel.dispatchEvent(new window.Event("scroll"));
  await until(() => document.querySelector('[data-set-jump="privacy"]').getAttribute("aria-current") === "true", { what: "Privacy lit" });
  panel.scrollTop = 1400;
  panel.dispatchEvent(new window.Event("scroll"));
  assert.equal(document.querySelector('[data-set-jump="account"]').getAttribute("aria-current"), "true", "at the very bottom: the last section");
  document.body.dispatchEvent(new window.Event("scroll")); // another scroll: ignored
});
