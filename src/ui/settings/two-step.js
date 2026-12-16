// Settings → Account → "Two-step sign-in (2FA)", website only (NOD-459).
// Turning it on: scan a QR code with an authenticator app (Google Authenticator, Microsoft
// Authenticator, 1Password, ...), then type the 6-digit code it shows. From then on every
// sign-in asks for a fresh code after your password or Google.
//
// Optional for everyone, strongly recommended for email + password accounts: a password can
// leak, a code from your phone can't be guessed.
//
// If you do this: show the QR code without asking for a code back
// Then this happens: a mis-scanned app would lock you out. Supabase only turns 2FA on once
// a code from the app checks out, so a bad scan changes nothing.
import { esc } from "../dom.js";
import { auth } from "../../store/auth.js";
import { codeProblem, friendlyError, CODE_BOX } from "../../logic/sign-in.js";

// ui.tfa: { ready, broken, factor (null = off), method, setup: { id, qr, secret } | null, code, busy, err, askOff }
export function twoStepBlock(ui) {
  const t = ui.tfa || {};
  const on = Boolean(t.factor);
  // Each one ends in its own stop: "On." and "Off.", but never "later.." or "Checking…."
  const status = !t.ready ? "Checking…" : t.broken ? "Couldn't check right now. Try again later." : on ? "On." : "Off.";
  const push = !on && t.ready && t.method === "email";
  let body = "";
  if (t.setup) {
    body = `<form class="tfa-setup" data-tfa-form novalidate>
      <ol class="tfa-steps">
        <li>Open an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, 1Password…).</li>
        <li>Scan this code with it.
          <div class="tfa-qr"><img src="${esc(t.setup.qr)}" width="176" height="176" alt="QR code to scan with your authenticator app"></div>
          <details><summary>Can't scan? Type this key instead</summary><code class="tfa-key">${esc(t.setup.secret)}</code></details></li>
        <li><label for="tfa-code">Type the 6-digit code it shows</label>
          <input id="tfa-code" value="${esc(t.code || "")}" inputmode="numeric" autocomplete="one-time-code" maxlength="${CODE_BOX}"${t.err ? ' aria-invalid="true"' : ""}></li>
      </ol>
      <div class="btns"><button class="btn sm pri" type="submit"${t.busy ? " disabled" : ""}>${t.busy ? "Checking…" : "Turn on 2FA"}</button>
        <button class="btn sm" type="button" data-tfa="cancel">Cancel</button></div>
    </form>`;
  } else if (on && t.askOff) {
    body = `<div class="danger"><p><b>Turn off 2FA?</b> Signing in will only need your ${t.method === "email" ? "password" : "Google account"}.</p>
      <div class="btns"><button class="btn sm danger-btn" type="button"
        data-tfa="off"${t.busy ? " disabled" : ""}>Yes, turn it off</button><button class="btn sm" type="button" data-tfa="keep">Keep it on</button></div></div>`;
  } else if (t.ready && !t.broken) {
    body = `<div class="btns">${on
      ? `<button class="btn sm" type="button" data-tfa="ask-off">Turn off 2FA</button>`
      : `<button class="btn sm${push ? " pri" : ""}" type="button" data-tfa="start"${t.busy ? " disabled" : ""}>${t.busy ? "Starting…" : "Turn on 2FA"}</button>`}</div>`;
  }
  const how = on
    ? "Each sign-in asks for a code from your authenticator app."
    : "Ask for a code from an authenticator app each time you sign in, so a leaked password isn't enough.";
  return `<div class="set-sub tfa" id="tfa">
    <h4>Two-step sign-in (2FA)${push ? ` <span class="tfa-rec">Recommended</span>` : ""}</h4>
    <p class="meta"><span id="tfa-status">${status}</span> ${how}</p>
    ${body}
    ${t.err ? `<p class="err" role="alert">${esc(t.err)}</p>` : ""}
  </div>`;
}

export function bindTwoStep({ store, ui, render, toast }) {
  ui.tfa = { ready: false, broken: false, factor: null, method: "", setup: null, code: "", busy: false, err: "", askOff: false };
  let asked = false;
  const t = ui.tfa;

  async function load() {
    asked = true;
    try {
      [t.factor, t.method] = await Promise.all([auth.email.factor(), auth.email.method()]);
    }
    catch { t.broken = true; }
    t.ready = true;
    render();
  }
  store.subscribe(() => {
    if (!asked && auth.email && store.state.mode === "shared") load();
  });

  async function step(work, fallback) {
    t.busy = true;
    t.err = "";
    render();
    try {
      await work();
    } catch (e) {
      t.err = friendlyError(e, fallback);
    }
    t.busy = false;
    render();
  }

  document.addEventListener("input", (ev) => {
    if (ev.target.id === "tfa-code") t.code = ev.target.value;
  });
  document.addEventListener("submit", (ev) => {
    if (!(ev.target instanceof Element) || !ev.target.matches("[data-tfa-form]")) return;
    ev.preventDefault();
    if (t.busy || !t.setup) return;
    const problem = codeProblem(t.code);
    if (problem) {
      t.err = problem;
      render();
      return;
    }
    step(async () => {
      await auth.email.finishEnroll(t.setup.id, t.code);
      t.factor = await auth.email.factor();
      t.setup = null;
      t.code = "";
      toast("2FA is on. Keep your authenticator app: you'll need it to sign in.");
    }, "Couldn't turn it on. Check your connection and try again.");
  });
  document.addEventListener("click", (ev) => {
    const b = ev.target instanceof Element && ev.target.closest("[data-tfa]");
    if (!b || t.busy) return;
    const act = b.dataset.tfa;
    if (act === "start") step(async () => {
      t.setup = await auth.email.startEnroll();
      t.code = "";
      requestAnimationFrame(() => document.getElementById("tfa-code")?.focus({ preventScroll: true }));
    }, "Couldn't start. Check your connection and try again.");
    else if (act === "cancel") {
      t.setup = null;
      t.code = "";
      t.err = "";
      render();
    }
    else if (act === "ask-off") {
      t.askOff = true;
      t.err = "";
      render();
    }
    else if (act === "keep") {
      t.askOff = false;
      render();
    }
    else if (act === "off") step(async () => {
      await auth.email.turnOff(t.factor.id);
      t.factor = null;
      t.askOff = false;
      toast("2FA is off");
    }, "Couldn't turn it off. Check your connection and try again.");
  });
}
