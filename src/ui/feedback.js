// Feedback (NOD-458): "How's MovieMarkey treating you?" A small card from Markey with
// 1 to 5 stars and a box for what to build or fix next. It goes to the MovieMarkey team
// (supabase/migrations/0016_feedback.sql), who read it to pick the next jobs.
//
// Two ways it opens:
//   by itself   once someone has really used the site (logic/feedback.js decides), only
//               when nothing else is going on: no panel, overlay or tour open, not typing,
//               not swiping, and only after the page has sat still for IDLE_MS.
//   by hand     any button with data-fb="open" (Settings has one), any time.
//
// It looks after itself: its own box on the page (#fb), its own taps and keys. Website
// only: the Claude-artifact version has no feedback table, so nothing shows there.
//
// What the device keeps (key ASK_KEY): how many times it asked, until when "Not now"
// holds, and whether you said "Don't ask again" or already sent one. Nothing else.
//
// If you do this: let it open by itself while a movie, Settings or the tour is open
// Then this happens: it pops up over what someone is doing, which is exactly the
// annoying kind of "rate us" box. busy() below must stay strict.
import { esc, ICONS, markey } from "./dom.js";
import { panelOpen } from "./closing.js";
import { tabStops, nextStop, redrawKeepingCaret } from "./panel-focus.js";
import { play } from "./sound.js";
import { shouldAsk, afterAsk, countAsk, cleanAskState, usage, MAX_TEXT, STAR_WORDS } from "../logic/feedback.js";
import { LIMITS } from "../logic/limits.js";

export const ASK_KEY = "moviemarkey:feedback-ask";
const IDLE_MS = 4000; // the page must sit still this long before it asks by itself

const readAsk = () => {
  try {
    return cleanAskState(JSON.parse(localStorage.getItem(ASK_KEY) || "null"));
  } catch {
    return cleanAskState(null);
  }
};
const writeAsk = (s) => {
  try {
    localStorage.setItem(ASK_KEY, JSON.stringify(s));
  } catch { /* blocked: it may ask again next visit */ }
};

const fresh = () => ({ open: false, auto: false, stars: 0, text: "", step: "form", error: "" }); // step: form | sending | done

export function feedbackButton(label = "Send feedback") {
  return `<button class="btn sm" id="fb-open" data-fb="open">${esc(label)}</button>`;
}

function starsRow(fb) {
  return `<div class="fb-stars" role="radiogroup" aria-label="Your rating for MovieMarkey">
    ${[1, 2, 3, 4, 5].map((n) => `<button type="button" role="radio" class="fb-star${n <= fb.stars ? " on" : ""}" data-fb-star="${n}"
      aria-checked="${fb.stars === n}" aria-label="${n} star${n === 1 ? "" : "s"}: ${STAR_WORDS[n]}" tabindex="${(fb.stars || 1) === n ? 0 : -1}">★</button>`).join("")}
  </div>
  <p class="fb-word" aria-hidden="true">${fb.stars ? STAR_WORDS[fb.stars] : "Tap a star"}</p>`;
}

export function feedbackView(fb, { movies = 0 } = {}) {
  if (fb.step === "done") {
    return `<div class="fb-bg" data-fb="close"></div>
    <section class="fb-card fb-done" role="dialog" aria-modal="true" aria-labelledby="fb-title">
      <div class="fb-head">${markey("wow", 52)}<div><p class="fb-kicker">Sent</p><h2 id="fb-title" tabindex="-1">Thank you!</h2></div></div>
      <p class="fb-lede">The MovieMarkey team got it. Ideas like yours decide what gets built next.</p>
      <div class="fb-btns"><button class="btn pri" data-fb="close">Back to the movies</button></div>
    </section>`;
  }
  const sending = fb.step === "sending";
  const left = MAX_TEXT - [...fb.text].length;
  return `<div class="fb-bg" data-fb="${fb.auto ? "later" : "close"}"></div>
  <section class="fb-card" role="dialog" aria-modal="true" aria-labelledby="fb-title" aria-describedby="fb-lede">
    <button class="fb-x" data-fb="${fb.auto ? "later" : "close"}" aria-label="Close">${ICONS.close}</button>
    <div class="fb-head">${markey("happy", 52)}<div><p class="fb-kicker">${fb.auto ? "A quick favour" : "Feedback"}</p>
      <h2 id="fb-title" tabindex="-1">How's MovieMarkey treating you?</h2></div></div>
    <p class="fb-lede" id="fb-lede">${fb.auto && movies ? `You've marked ${movies} movies, so you know the place. ` : ""}Tell us what's great, what's broken, and what you'd love next.</p>
    ${starsRow(fb)}
    <label class="fb-label" for="fb-text">What should we build or fix next?</label>
    <textarea id="fb-text" rows="4" maxlength="${MAX_TEXT}" data-cap="message" placeholder="A feature you wish existed, a bug that bugs you..." ${sending ? "disabled" : ""}>${esc(fb.text)}</textarea>
    <p class="fb-count meta" aria-live="polite">${left < 150 ? `${left} characters left` : ""}</p>
    ${fb.error ? `<p class="err" role="alert">${esc(fb.error)}</p>` : ""}
    <p class="fb-fine meta">This goes to the MovieMarkey team, linked to your account. It shows in Copy my data, and Delete my account erases it.</p>
    <div class="fb-btns">
      <button class="btn pri" data-fb="send" ${fb.stars && !sending ? "" : "disabled"}>${sending ? "Sending..." : "Send"}</button>
      <button class="btn" data-fb="${fb.auto ? "later" : "close"}" ${sending ? "disabled" : ""}>Not now</button>
      ${fb.auto ? `<button class="link" data-fb="never" ${sending ? "disabled" : ""}>Don't ask again</button>` : ""}
    </div>
  </section>`;
}

// A key pressed while the card is open (fb and root are the card's current ones).
function feedbackKey(ev, fb, { root, close, send, pickStar }) {
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopImmediatePropagation();
    close(fb.step === "done" ? "sent" : fb.auto ? "later" : "close");
    return;
  }
  if (ev.key === "Tab") {
    const card = root?.querySelector(".fb-card");
    const go = card && nextStop(tabStops(card).filter((el) => !el.matches(".fb-star[tabindex='-1']")), document.activeElement, ev.shiftKey);
    if (go) {
      ev.preventDefault();
      go.focus();
    }
    ev.stopImmediatePropagation();
    return;
  }
  const star = ev.target.closest?.("[data-fb-star]");
  if (star && ["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown"].includes(ev.key)) {
    ev.preventDefault();
    pickStar((fb.stars || Number(star.dataset.fbStar)) + (ev.key === "ArrowRight" || ev.key === "ArrowUp" ? 1 : -1), true);
  } else if (star && /^[1-5]$/.test(ev.key)) {
    ev.preventDefault();
    pickStar(Number(ev.key), true);
  } else if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey) && ev.target.id === "fb-text") {
    ev.preventDefault();
    send();
  }
  if (ev.target.closest?.("#fb")) ev.stopImmediatePropagation(); // typing here isn't a page shortcut
}

export function bindFeedback({ store, ui, render }) {
  let fb = fresh();
  let root = null;
  let cameFrom = null;

  const draw = () => {
    if (!fb.open) return;
    if (!root) {
      root = document.createElement("div");
      root.id = "fb";
      root.className = "fb";
      document.body.append(root);
    }
    redrawKeepingCaret(root, feedbackView(fb, { movies: usage(store.state.me?.entries).movies }), "fb-text");
  };

  function open({ auto = false, from = null } = {}) {
    if (fb.open || !store.canFeedback?.()) return false;
    cameFrom = from;
    if (!auto) {
      // Close Settings (or anything else) underneath, as Import from Letterboxd does.
      Object.assign(ui, { settings: false, sheet: null, privacy: false, starter: null, profileEdit: null, confirmDelete: false });
      render();
    }
    fb = { ...fresh(), open: true, auto };
    if (auto) writeAsk(countAsk(readAsk()));
    draw();
    document.body.classList.add("fb-on");
    play("whoosh");
    (root.querySelector(".fb-star[tabindex='0']") || root.querySelector("#fb-title"))?.focus({ preventScroll: true });
    return true;
  }

  // how: "sent" | "never" | "later" | "close" (opened by hand: changes nothing about asking)
  function close(how = "close") {
    if (!fb.open || fb.step === "sending") return;
    if (fb.auto && how !== "close") writeAsk(afterAsk(readAsk(), how));
    else if (how === "sent") writeAsk(afterAsk(readAsk(), "sent")); // sent by hand: no need to ask later
    fb = fresh();
    root?.remove();
    root = null;
    document.body.classList.remove("fb-on");
    const back = cameFrom && document.querySelector(cameFrom);
    (back || document.querySelector(".gear"))?.focus?.({ preventScroll: true });
  }

  async function send() {
    if (fb.step !== "form" || !fb.stars) return;
    const t = root?.querySelector("#fb-text");
    if (t) fb.text = t.value;
    Object.assign(fb, { step: "sending", error: "" });
    draw();
    const r = await store.sendFeedback({ stars: fb.stars, text: fb.text });
    if (!fb.open) return;
    if (r.ok) {
      fb.step = "done";
      writeAsk(afterAsk(readAsk(), "sent"));
      play("chime");
      draw();
      root.querySelector("#fb-title")?.focus({ preventScroll: true });
      return;
    }
    Object.assign(fb, { step: "form", error: r.code === "limit"
      ? LIMITS.sentADay.says
      : "Couldn't send it. Check your connection and try again." });
    draw();
  }

  const pickStar = (n, focus = false) => {
    const t = root?.querySelector("#fb-text");
    if (t) fb.text = t.value;
    fb.stars = Math.max(1, Math.min(5, n));
    play("star");
    draw();
    if (focus) root.querySelector(`[data-fb-star="${fb.stars}"]`)?.focus();
  };

  document.addEventListener("click", (ev) => {
    const opener = ev.target.closest?.("[data-fb='open']");
    if (opener && !opener.closest("#fb")) {
      ev.preventDefault();
      open({ from: opener.id ? `#${CSS.escape(opener.id)}` : null });
      return;
    }
    if (!fb.open || !ev.target.closest?.("#fb")) return;
    const star = ev.target.closest("[data-fb-star]");
    if (star) {
      pickStar(Number(star.dataset.fbStar));
      return;
    }
    const what = ev.target.closest("[data-fb]")?.dataset.fb;
    if (what === "send") send();
    else if (what === "close" || what === "later" || what === "never") close(fb.step === "done" ? "sent" : what);
  });
  document.addEventListener("input", (ev) => {
    if (ev.target.id !== "fb-text" || !fb.open) return;
    fb.text = ev.target.value;
    const left = MAX_TEXT - [...fb.text].length;
    const c = root?.querySelector(".fb-count");
    if (c) c.textContent = left < 150 ? `${left} characters left` : "";
  });
  // Keys are caught first (capture) so the page's own shortcuts stay quiet while it's open.
  window.addEventListener("keydown", (ev) => {
    if (fb.open) feedbackKey(ev, fb, { root, close, send, pickStar });
  }, true);

  askWhenStill({ store, ui, isOpen: () => fb.open, open });

  return { open, close, isOpen: () => fb.open };
}

// Asking by itself: once someone has really used the site (logic/feedback.js shouldAsk), the
// card opens on its own, but only after the page has been still for a while.
function askWhenStill({ store, ui, isOpen, open }) {
  let asked = false; // asked by itself already on this visit
  let timer = null;
  // Something else has the person's attention: a panel, an overlay (Letterboxd,
  // the tour...), the sign-in screen, the quick start, or a box they're typing in.
  const busy = () => {
    if (isOpen() || ui.signIn || ui.quick || panelOpen(ui)) return true;
    if (document.visibilityState === "hidden") return true;
    if (document.body.classList.contains("no-scroll") || document.body.classList.contains("lb-on")) return true;
    if (document.querySelector("[data-tour], .tour, .onboard")) return true;
    if ([...document.querySelectorAll("[aria-modal='true']")].some((el) => !el.closest("[hidden]"))) return true;
    const a = document.activeElement;
    return Boolean(a && (a.matches?.("input, textarea, select") || a.isContentEditable));
  };
  const check = () => {
    timer = null;
    if (asked || !store.canFeedback?.() || !store.state.meId || store.state.mode === "offline") return;
    if (!shouldAsk(store.state.me?.entries, readAsk())) return;
    if (busy()) {
      later();
      return;
    }
    asked = true;
    open({ auto: true });
  };
  // Every change (a mark, a redraw) restarts the wait, so it only asks once the page is still.
  const later = () => {
    if (asked) return;
    clearTimeout(timer);
    timer = setTimeout(check, IDLE_MS);
  };
  store.subscribe(later);
  for (const t of ["click", "keydown", "scroll", "touchstart"]) window.addEventListener(t, later, { passive: true, capture: true });
}
