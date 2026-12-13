// Info icons instead of grey subtitle text (Titus: "the sub title text under things needs to
// go, change it out for an icon that hovering over or clicking on shows that info").
//
// Every tab's HTML, and every panel's (a movie, Settings), passes through withInfo() before it
// goes on the page. A plain grey helper line (p.sub, p.meta, a Home row's p.shelf-note, a
// Settings section's note, the grey line under a Settings row) is folded away, and a small ⓘ
// goes at the end of its heading. Pointing at the ⓘ (computer) or tapping it (phone) shows the
// line again as a little bubble under the heading. Tap again to put it away.
//
// Lines that are NOT folded, on purpose:
//   - error messages (.err): you must see those
//   - lines with a link or button inside: you'd have to open the bubble to reach the button
//   - lines with an id: those are live messages the page writes into ("TV linked!")
//   - lines with a class of their own that hold data ("You watched this today"), see DATA_P
//   - the TMDB credit (.credit): TMDB's rules say it must be shown
//   - anything in a movie's header (.sh-head): "Directed by" is a fact, not a helper line
//   - lines with no heading above them (empty-state text, card text)
//   - anything inside an empty state or a "this page can't show" page (.mm-empty, .oops):
//     that line is the whole point of the spot, so it must be seen
//
// If you do this: build the ⓘ after the HTML is on the page, instead of in withInfo()
// Then this happens: every redraw (a rating, a new friend) rebuilds the tab and the bubble
// you opened snaps shut. withInfo() remembers which ones are open (by their words).
import { ICONS } from "./dom.js";

const open = new Set(); // the words of each bubble you've opened, so a redraw keeps it open
const words = (el) => el.textContent.replace(/\s+/g, " ").trim();
const HEAD = "h2, h3, h4, header, .sec-h, .shelf-h, .lst-blk-h";

// Which grey lines fold. Only plain helper lines: a line with its own extra class is usually
// data ("You watched this today", "23 movies to go"), so it stays, except the notes listed.
const NOTE = "p.sub, p.shelf-note, p.meta, .set-note, .set-row > b + span.meta, .tgl > span > b + span.meta";
const DATA_P = /\b(err|pulse|when|vs|fr-avg|guess|taste-progress|histo-top|hidden-note|recap-month|bubble|none)\b/;

// html: a tab or a panel, as HTML. key: a short word so the view's and the panel's ⓘ ids differ.
export function withInfo(html, key = "v") {
  if (!html || !/sub|note|meta|why/.test(html)) return html;
  const t = document.createElement("template");
  t.innerHTML = html;
  let n = 0;
  const btnOf = new Map(); // heading -> its ⓘ, so two lines under one heading share one ⓘ
  for (const el of t.content.querySelectorAll(NOTE)) {
    if (el.id || el.closest(".credit, .info-say, .oops, .mm-empty, .sh-head") || DATA_P.test(el.className)) continue; // .sh-head: a movie's own facts ("Directed by")
    if (el.querySelector("a, button, input, select, textarea, label")) continue;
    if (!words(el)) continue;
    // Find the heading this line belongs to: the <b> of a settings row, or a heading above.
    let h = null;
    let host = null;
    if (el.matches(".set-note")) { host = el.parentElement; h = host.querySelector("h2, h3, h4"); }
    else if (el.matches("span.meta")) { host = el.parentElement; h = el.previousElementSibling; }
    else {
      for (let prev = el.previousElementSibling, i = 0; prev && i < 8 && !host; prev = prev.previousElementSibling, i++) {
        if (prev.matches(HEAD)) host = prev;
      }
      if (!host) continue;
      h = host.matches("h2, h3, h4") ? host : host.querySelector("h2, h3, h4");
    }
    if (!h) continue;
    const id = `info-${key}${++n}`;
    const isOpen = open.has(words(el));
    el.id = id;
    el.classList.add("info-say");
    if (!isOpen) el.classList.add("info-shut");
    host.classList.add("info-host");
    const btn = btnOf.get(h);
    if (btn) { // a second line under the same heading: the same ⓘ opens both, shown together
      btn.dataset.info += ` ${id}`;
      btn.setAttribute("aria-controls", btn.dataset.info);
      const ids = btn.dataset.info.split(" ");
      if (el.matches("p")) t.content.getElementById(ids[ids.length - 2])?.after(el);
      continue;
    }
    if (el.matches("p") && host.nextElementSibling !== el && host.parentElement === el.parentElement) host.after(el); // the bubble opens right under its heading
    h.insertAdjacentHTML("beforeend", `<button type="button" class="info-i" data-info="${id}" aria-controls="${id}" aria-expanded="${isOpen}" aria-label="More about ${words(h).replace(/"/g, "")}">${ICONS.info}</button>`);
    btnOf.set(h, h.lastElementChild);
  }
  // A poster's "why" caption on Home ("Because you loved Heat", cut off at "Because you lo…"
  // on a phone): the ⓘ takes its place, and the words pop up over the poster.
  for (const w of t.content.querySelectorAll("p.cap > span.why:only-child")) {
    if (!words(w)) continue;
    const id = `info-${key}${++n}`;
    const isOpen = open.has(words(w));
    w.id = id;
    w.className = `why info-say cap-say${isOpen ? "" : " info-shut"}`;
    w.parentElement.classList.add("cap-why", "info-host");
    w.insertAdjacentHTML("beforebegin", `<button type="button" class="info-i" data-info="${id}" aria-controls="${id}" aria-expanded="${isOpen}" aria-label="Why this pick?">${ICONS.info}<span class="cap-why-t">Why?</span></button>`);
  }
  return t.innerHTML;
}

const saysOf = (b) => b.dataset.info.split(" ").map((id) => document.getElementById(id)).filter(Boolean);

export function bindInfo() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-info]");
    if (!b) return;
    e.preventDefault(); // also stops a settings switch flipping: some ⓘ sit inside its label
    e.stopPropagation(); // the ⓘ sits inside headings that may be links (Home's "Because you loved")
    const says = saysOf(b);
    if (!says.length) return;
    const show = says[0].classList.contains("info-shut");
    for (const p of says) {
      p.classList.toggle("info-shut", !show);
      if (show) open.add(words(p)); else open.delete(words(p));
    }
    b.setAttribute("aria-expanded", String(show));
  }, true);
  // Computers: pointing at the ⓘ peeks at the words; moving away puts them back.
  const peek = (e, on) => {
    if (e.pointerType !== "mouse") return;
    const b = e.target.closest?.("[data-info]");
    if (b && !b.contains(e.relatedTarget)) for (const p of saysOf(b)) p.classList.toggle("info-peek", on);
  };
  document.addEventListener("pointerover", (e) => peek(e, true));
  document.addEventListener("pointerout", (e) => peek(e, false));
}
