// Info icons instead of grey subtitle text (Titus: "the sub title text under things needs to
// go, change it out for an icon that hovering over or clicking on shows that info").
//
// Every tab's HTML passes through withInfo() before it goes on the page. A plain grey line
// right under a heading (p.sub, or a Home row's p.shelf-note) is folded away, and a small ⓘ
// button goes at the end of that heading. Pointing at the ⓘ (computer) or tapping it (phone)
// shows the line again as a little bubble. Tap again to put it away.
//
// Lines that are NOT folded, on purpose:
//   - error messages (p.sub.err): you must see those
//   - lines with a link or button inside: you'd have to open the bubble to reach the button
//   - lines that don't sit right under a heading (empty-state text, card text)
//
// If you do this: build the ⓘ after the HTML is on the page, instead of in withInfo()
// Then this happens: every redraw (a rating, a new friend) rebuilds the tab and the bubble
// you opened snaps shut. withInfo() remembers which ones are open (by their words).
import { ICONS } from "./dom.js";

const open = new Set(); // the words of each bubble you've opened, so a redraw keeps it open

export function withInfo(html) {
  if (!html || (!html.includes("sub") && !html.includes("shelf-note") && !html.includes("why"))) return html;
  const t = document.createElement("template");
  t.innerHTML = html;
  let n = 0;
  for (const p of t.content.querySelectorAll("p.sub, p.shelf-note")) {
    if (p.classList.contains("err") || p.querySelector("a, button, input, select, textarea")) continue;
    const head = p.previousElementSibling;
    if (!head || !head.matches("h2, h3, .sec-h, .shelf-h")) continue;
    const h = head.matches("h2, h3") ? head : head.querySelector("h2, h3");
    const words = p.textContent.replace(/\s+/g, " ").trim();
    if (!h || !words) continue;
    const id = `info-${++n}`;
    const isOpen = open.has(words);
    p.id = id;
    p.classList.add("info-say");
    if (!isOpen) p.classList.add("info-shut");
    head.classList.add("info-host");
    h.insertAdjacentHTML("beforeend", ` <button type="button" class="info-i" data-info="${id}" aria-controls="${id}" aria-expanded="${isOpen}" aria-label="What's this?">${ICONS.info}</button>`);
  }
  // A poster's "why" caption on Home ("Because you loved Heat", cut off at "Because you lo…"
  // on a phone): the ⓘ takes its place, and the words pop up over the poster.
  for (const w of t.content.querySelectorAll("p.cap > span.why:only-child")) {
    const words = w.textContent.replace(/\s+/g, " ").trim();
    if (!words) continue;
    const id = `info-${++n}`;
    const isOpen = open.has(words);
    w.id = id;
    w.className = `why info-say cap-say${isOpen ? "" : " info-shut"}`;
    w.parentElement.classList.add("cap-why", "info-host");
    w.insertAdjacentHTML("beforebegin", `<button type="button" class="info-i" data-info="${id}" aria-controls="${id}" aria-expanded="${isOpen}" aria-label="Why this pick?">${ICONS.info}<span class="cap-why-t">Why?</span></button>`);
  }
  return t.innerHTML;
}

export function bindInfo() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-info]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation(); // the ⓘ sits inside headings that may be links (Home's "Because you loved")
    const p = document.getElementById(b.dataset.info);
    if (!p) return;
    const words = p.textContent.replace(/\s+/g, " ").trim();
    const show = p.classList.contains("info-shut");
    p.classList.toggle("info-shut", !show);
    b.setAttribute("aria-expanded", String(show));
    if (show) open.add(words); else open.delete(words);
  }, true);
}
