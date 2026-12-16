// Turning two-step sign-in on and off in Settings (src/ui/settings/two-step.js), tapped through with
// Supabase's calls swapped for pretend ones (auth.email), so nothing reaches the internet.
// Each redraw puts twoStepBlock() on the page, the way Settings does.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { useBrowser, tap, type } from "../helpers/browser.js";
import { pause, until } from "../wait.js";

// The real Supabase client keeps a BroadcastChannel open, which keeps Node running: close it.
after(async () => {
  const { supabase } = await import("../../src/store/auth.js");
  await supabase.auth.stopAutoRefresh();
  supabase.auth.broadcastChannel?.close();
});

const SETUP = { id: "f-new", qr: "data:image/svg+xml,qr", secret: "JBSWY3DP" };

async function twoStep(t, { factor = null, method = "email", fails = {}, mode = "shared" } = {}) {
  const { window, document } = useBrowser(t, { html: '<div id="box"></div>' });
  t.mock.method(globalThis, "fetch", async (url) => { throw new Error(`a test tried the internet: ${url}`); });
  const { auth } = await import("../../src/store/auth.js");
  const was = auth.email;
  t.after(() => { auth.email = was; });
  const calls = [];
  let current = factor;
  const work = (name, answer) => async (...args) => {
    calls.push([name, ...args]);
    if (fails[name]) throw fails[name];
    return answer();
  };
  auth.email = {
    factor: work("factor", () => current),
    method: work("method", () => method),
    startEnroll: work("startEnroll", () => SETUP),
    finishEnroll: work("finishEnroll", () => { current = { id: SETUP.id }; }),
    turnOff: work("turnOff", () => { current = null; }),
  };
  const { bindTwoStep, twoStepBlock } = await import("../../src/ui/settings/two-step.js");
  const listeners = [];
  const store = { state: { mode }, subscribe: (fn) => listeners.push(fn) };
  const ui = {}, toasts = [];
  const render = () => { document.getElementById("box").innerHTML = twoStepBlock(ui); };
  bindTwoStep({ store, ui, render, toast: (m) => toasts.push(m) });
  const status = () => document.getElementById("tfa-status")?.textContent;
  const send = async () => {
    document.querySelector("[data-tfa-form]").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await pause(0);
  };
  // The store says it's connected: the block asks Supabase whether 2FA is on.
  const connect = async () => { listeners.forEach((f) => f()); await pause(0); };
  return { window, document, ui, calls, toasts, status, send, connect };
}

test("2FA on: scan, a wrong code is refused before sending, the right one turns it on", async (t) => {
  const s = await twoStep(t);
  await s.connect();
  assert.equal(s.status(), "Off.");
  assert.ok(s.document.querySelector(".tfa-rec"), "Recommended for email and password accounts");
  tap(s.document, '[data-tfa="start"]');
  await until(() => s.document.querySelector("[data-tfa-form]"), { what: "the QR code step" });
  assert.equal(s.document.querySelector(".tfa-qr img").getAttribute("src"), SETUP.qr);
  assert.equal(s.document.querySelector(".tfa-key").textContent, SETUP.secret);
  await until(() => s.document.activeElement?.id === "tfa-code", { what: "the code box to get the keyboard" });

  type(s.document.getElementById("tfa-code"), "12");
  await s.send();
  assert.match(s.document.querySelector(".err").textContent, /6-digit code/);
  assert.equal(s.calls.some((c) => c[0] === "finishEnroll"), false, "nothing sent for a half code");

  type(s.document.getElementById("tfa-code"), "123456");
  await s.send();
  await until(() => s.status() === "On.", { what: "2FA to be on" });
  assert.deepEqual(s.calls.find((c) => c[0] === "finishEnroll"), ["finishEnroll", SETUP.id, "123456"]);
  assert.deepEqual(s.toasts, ["2FA is on. Keep your authenticator app: you'll need it to sign in."]);
  assert.equal(s.document.querySelector("[data-tfa-form]"), null);
});

test("2FA setup: Cancel puts it back, and nothing is checked again on later store changes", async (t) => {
  const s = await twoStep(t, { method: "google" });
  await s.connect();
  assert.equal(s.document.querySelector(".tfa-rec"), null, "only recommended for password accounts");
  tap(s.document, '[data-tfa="start"]');
  await until(() => s.document.querySelector("[data-tfa-form]"), { what: "the QR code step" });
  tap(s.document, '[data-tfa="cancel"]');
  assert.equal(s.document.querySelector("[data-tfa-form]"), null);
  assert.equal(s.ui.tfa.setup, null);
  await s.connect();
  assert.equal(s.calls.filter((c) => c[0] === "factor").length, 1, "asked once, not on every store change");
});

test("2FA off: asks first, Keep it on changes nothing, Yes turns it off", async (t) => {
  const s = await twoStep(t, { factor: { id: "f-old" } });
  await s.connect();
  assert.equal(s.status(), "On.");
  tap(s.document, '[data-tfa="ask-off"]');
  assert.match(s.document.querySelector(".danger").textContent, /Signing in will only need your password/);
  tap(s.document, '[data-tfa="keep"]');
  assert.equal(s.document.querySelector(".danger"), null);
  tap(s.document, '[data-tfa="ask-off"]');
  tap(s.document, '[data-tfa="off"]');
  await until(() => s.status() === "Off.", { what: "2FA to be off" });
  assert.deepEqual(s.calls.find((c) => c[0] === "turnOff"), ["turnOff", "f-old"]);
  assert.deepEqual(s.toasts, ["2FA is off"]);
});

test("2FA when Supabase says no: each step says what failed, and a busy step ignores taps", async (t) => {
  const broken = await twoStep(t, { fails: { factor: new Error("offline") } });
  await broken.connect();
  assert.equal(broken.status(), "Couldn't check right now. Try again later.", "one full stop, not two");
  assert.equal(broken.document.querySelector('[data-tfa="start"]'), null, "no button when the state is unknown");

  const start = await twoStep(t, { fails: { startEnroll: new Error("offline") } });
  await start.connect();
  tap(start.document, '[data-tfa="start"]');
  await until(() => start.document.querySelector(".err"), { what: "the error" });
  assert.equal(start.document.querySelector(".err").textContent, "Couldn't start. Check your connection and try again.");

  const finish = await twoStep(t, { fails: { finishEnroll: new Error("offline") } });
  await finish.connect();
  tap(finish.document, '[data-tfa="start"]');
  await until(() => finish.document.querySelector("[data-tfa-form]"), { what: "the QR code step" });
  type(finish.document.getElementById("tfa-code"), "654321");
  finish.ui.tfa.busy = true;
  await finish.send();
  tap(finish.document, '[data-tfa="cancel"]');
  assert.equal(finish.calls.some((c) => c[0] === "finishEnroll"), false, "a submit while busy waits its turn");
  assert.ok(finish.ui.tfa.setup, "and so does a tap");
  finish.ui.tfa.busy = false;
  await finish.send();
  await until(() => finish.document.querySelector(".err"), { what: "the error" });
  assert.equal(finish.document.querySelector(".err").textContent, "Couldn't turn it on. Check your connection and try again.");
  assert.ok(finish.document.querySelector("[data-tfa-form]"), "the code step stays, to try again");

  const off = await twoStep(t, { factor: { id: "f-old" }, fails: { turnOff: new Error("offline") } });
  await off.connect();
  tap(off.document, '[data-tfa="ask-off"]');
  tap(off.document, '[data-tfa="off"]');
  await until(() => off.document.querySelector(".err"), { what: "the error" });
  assert.equal(off.document.querySelector(".err").textContent, "Couldn't turn it off. Check your connection and try again.");
  assert.equal(off.status(), "On.");
});

test("2FA: nothing is asked while saved on this device only, and other forms are left alone", async (t) => {
  const s = await twoStep(t, { mode: "device" });
  await s.connect();
  assert.deepEqual(s.calls, []);
  assert.equal(s.status(), undefined, "not even drawn: nothing to check");
  s.document.getElementById("box").insertAdjacentHTML("beforeend", '<form id="other"><input id="x"></form>');
  const ev = new s.window.Event("submit", { bubbles: true, cancelable: true });
  s.document.getElementById("other").dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, false, "not the 2FA form: not stopped");
});
