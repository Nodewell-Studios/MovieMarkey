// Contact us (NOD-468): a message to the MovieMarkey team about a bug, a suggestion, a
// question, or anything else. It goes into the same table as the star-rating card
// (supabase/migrations/0016_feedback.sql, plus 0021_contact.sql for the "kind").
//
// It borrows the feedback card's look (the fb-* styles) but has its own box (#ct) and its
// own taps and keys, so the two never get in each other's way.
//
// Opens from: any button with data-contact="open" (Settings has one), or the address
// "#contact" (the FAQ page links there). Only signed-in people on the website can send,
// which keeps it free of spam.
//
// If you do this: let signed-out visitors send
// Then this happens: anyone, or a bot, can fill the free database. Nothing guards it but sign-in.
import { esc, ICONS, markey } from "./dom.js";
import { tabStops, nextStop, redrawKeepingCaret } from "./panel-focus.js";
import { play } from "./sound.js";
import { CONTACT_KINDS, MAX_TEXT, MIN_MESSAGE } from "../logic/feedback.js";
import { LIMITS } from "../logic/limits.js";

const fresh = () => ({ open: false, kind: "", text: "", step: "form", error: "" }); // step: form | sending | done

export function contactButton(label = "Contact us") {
  return `<button class="btn sm" id="ct-open" data-contact="open">${esc(label)}</button>`;
}

export function contactView(c) {
  if (c.step === "done") {
    return `<div class="fb-bg" data-contact="close"></div>
    <section class="fb-card fb-done" role="dialog" aria-modal="true" aria-labelledby="ct-title">
      <div class="fb-head">${markey("wow", 52)}<div><p class="fb-kicker">Sent</p><h2 id="ct-title" tabindex="-1">Got it, thank you!</h2></div></div>
      <p class="fb-lede">The MovieMarkey team will read it. We can't reply to each message, but bugs and ideas decide what we do next.</p>
      <div class="fb-btns"><button class="btn pri" data-contact="close">Back to the movies</button></div>
    </section>`;
  }
  const sending = c.step === "sending";
  const left = MAX_TEXT - [...c.text].length;
  const ready = Boolean(c.kind) && [...c.text.trim()].length >= MIN_MESSAGE && !sending;
  return `<div class="fb-bg" data-contact="close"></div>
  <section class="fb-card" role="dialog" aria-modal="true" aria-labelledby="ct-title">
    <button class="fb-x" data-contact="close" aria-label="Close">${ICONS.close}</button>
    <div class="fb-head">${markey("happy", 52)}<div><p class="fb-kicker">Contact us</p>
      <h2 id="ct-title" tabindex="-1">Tell the team</h2></div></div>
    <p class="fb-lede">Found a bug, have an idea, or stuck on something? Pick what it is, then write it down.</p>
    <p class="fb-label" id="ct-kind-label">What is it?</p>
    <div class="ct-kinds" role="radiogroup" aria-labelledby="ct-kind-label">
      ${Object.entries(CONTACT_KINDS).map(([k, name]) => `<button type="button" role="radio" class="ct-kind${c.kind === k ? " on" : ""}" data-ct-kind="${k}"
        aria-checked="${c.kind === k}">${esc(name)}</button>`).join("")}
    </div>
    <label class="fb-label" for="ct-text">Your message</label>
    <textarea id="ct-text" rows="5" maxlength="${MAX_TEXT}" data-cap="message"
      placeholder="${c.kind === "bug" ? "What happened, and what did you expect? Which page were you on?" : "Write it here..."}" ${sending ? "disabled" : ""}>${esc(c.text)}</textarea>
    <p class="fb-count meta" aria-live="polite">${left < 150 ? `${left} characters left` : ""}</p>
    ${c.error ? `<p class="err" role="alert">${esc(c.error)}</p>` : ""}
    <p class="fb-fine meta">This goes to the MovieMarkey team, linked to your account so we can follow up if needed. It shows in Copy my data, and Delete my account erases it.</p>
    <div class="fb-btns">
      <button class="btn pri" data-contact="send" ${ready ? "" : "disabled"}>${sending ? "Sending..." : "Send"}</button>
      <button class="btn" data-contact="close" ${sending ? "disabled" : ""}>Cancel</button>
    </div>
  </section>`;
}

// A key pressed while the form is open (root is the form's current one).
function contactKey(ev, { root, close, send, pick }) {
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopImmediatePropagation();
    close();
    return;
  }
  if (ev.key === "Tab") {
    const card = root?.querySelector(".fb-card");
    const go = card && nextStop(tabStops(card), document.activeElement, ev.shiftKey);
    if (go) {
      ev.preventDefault();
      go.focus();
    }
    ev.stopImmediatePropagation();
    return;
  }
  const kind = ev.target.closest?.("[data-ct-kind]");
  if (kind && ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(ev.key)) {
    ev.preventDefault();
    const keys = Object.keys(CONTACT_KINDS);
    const i = keys.indexOf(kind.dataset.ctKind) + (ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : -1);
    pick(keys[(i + keys.length) % keys.length], true);
  } else if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey) && ev.target.id === "ct-text") {
    ev.preventDefault();
    send();
  }
  if (ev.target.closest?.("#ct")) ev.stopImmediatePropagation(); // typing here isn't a page shortcut
}

export function bindContact({ store, ui, render }) {
  let c = fresh();
  let root = null;
  let cameFrom = null;

  const draw = () => {
    if (!c.open) return;
    if (!root) {
      root = document.createElement("div");
      root.id = "ct";
      root.className = "fb";
      document.body.append(root);
    }
    redrawKeepingCaret(root, contactView(c), "ct-text");
  };

  function open({ from = null } = {}) {
    if (c.open || !store.canContact?.()) return false;
    cameFrom = from;
    // Close Settings (or anything else) underneath, as the feedback card does.
    Object.assign(ui, { settings: false, sheet: null, privacy: false, starter: null, profileEdit: null, confirmDelete: false });
    render();
    c = { ...fresh(), open: true };
    draw();
    document.body.classList.add("fb-on");
    play("whoosh");
    root.querySelector(".ct-kind")?.focus({ preventScroll: true });
    return true;
  }

  function close() {
    if (!c.open || c.step === "sending") return;
    c = fresh();
    root?.remove();
    root = null;
    document.body.classList.remove("fb-on");
    const back = cameFrom && document.querySelector(cameFrom);
    (back || document.querySelector(".gear"))?.focus?.({ preventScroll: true });
  }

  async function send() {
    if (c.step !== "form") return;
    const t = root?.querySelector("#ct-text");
    if (t) c.text = t.value;
    if (!c.kind || [...c.text.trim()].length < MIN_MESSAGE) return;
    Object.assign(c, { step: "sending", error: "" });
    draw();
    const r = await store.sendContact({ kind: c.kind, text: c.text });
    if (!c.open) return;
    if (r.ok) {
      c.step = "done";
      play("chime");
      draw();
      root.querySelector("#ct-title")?.focus({ preventScroll: true });
      return;
    }
    Object.assign(c, { step: "form", error: r.code === "limit"
      ? LIMITS.sentADay.says
      : "Couldn't send it. Check your connection and try again." });
    draw();
  }

  const pick = (k, focus = false) => {
    const t = root?.querySelector("#ct-text");
    if (t) c.text = t.value;
    c.kind = k;
    draw();
    if (focus) root.querySelector(`[data-ct-kind="${k}"]`)?.focus();
  };

  document.addEventListener("click", (ev) => {
    const opener = ev.target.closest?.("[data-contact='open']");
    if (opener && !opener.closest("#ct")) {
      ev.preventDefault();
      open({ from: opener.id ? `#${CSS.escape(opener.id)}` : null });
      return;
    }
    if (!c.open || !ev.target.closest?.("#ct")) return;
    const kind = ev.target.closest("[data-ct-kind]");
    if (kind) {
      pick(kind.dataset.ctKind);
      return;
    }
    const what = ev.target.closest("[data-contact]")?.dataset.contact;
    if (what === "send") send();
    else if (what === "close") close();
  });
  document.addEventListener("input", (ev) => {
    if (ev.target.id !== "ct-text" || !c.open) return;
    c.text = ev.target.value;
    const left = MAX_TEXT - [...c.text].length;
    const n = root?.querySelector(".fb-count");
    if (n) n.textContent = left < 150 ? `${left} characters left` : "";
    const b = root?.querySelector("[data-contact='send']"); // Send wakes up once there is something to send
    if (b) b.disabled = !(c.kind && [...c.text.trim()].length >= MIN_MESSAGE);
  });
  window.addEventListener("keydown", (ev) => {
    if (c.open) contactKey(ev, { root, close, send, pick });
  }, true);

  openFromAddress({ store, open });

  return { open, close, isOpen: () => c.open };
}

// "#contact" (the FAQ links here): open the form once we know who's signed in, then
// swap the address back to Home so Back and Refresh don't open it again.
function openFromAddress({ store, open }) {
  const fromAddress = () => {
    if (location.hash !== "#contact") return false;
    if (!store.state.meId || !store.canContact?.()) return false;
    try {
      history.replaceState(null, "", "#home");
    } catch { /* address can't change */ }
    open();
    return true;
  };
  window.addEventListener("hashchange", fromAddress);
  const unsub = store.subscribe?.(() => {
    if (fromAddress() || location.hash !== "#contact") unsub?.();
  });
  fromAddress();
}
