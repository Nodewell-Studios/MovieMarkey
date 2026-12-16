// Glass dropdowns instead of the browser's own <select> list (light-blue highlight, plain list).
//
// Every tab's HTML, and every panel's, passes through glassSelects() before it goes on the page
// (same trick as info.js). Each <select> stays in the page, hidden, as the real value-holder:
// everything that reads it or listens for its "change" keeps working. Beside it we draw a button
// (shows the chosen option) and a listbox in the glass style (styles/glass.css).
//
// If you do this: delete the hidden <select> and keep only the button
// Then this happens: Library sorting, the genre filter and every other change handler stop
// hearing anything, because they listen for the <select>'s "change".
//
// Keyboard: Enter / Space / ArrowDown on the button opens it; arrows, Home, End and letters
// move; Enter or Space picks; Esc closes (and only closes the list, not the movie page behind it).
// Screen readers: the button is a "listbox" popup button, the options are role=option, the
// chosen one has aria-selected and a ✓.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// key (optional): put in front of the ids made for dropdowns that have none, so two pieces of
// one page drawn separately (ui/app/parts.js) never make the same id.
export function glassSelects(html, key = "") {
  if (!html || !html.includes("<select")) return html;
  const t = document.createElement("template");
  t.innerHTML = html;
  let n = 0;
  for (const sel of t.content.querySelectorAll("select")) {
    if (sel.multiple || sel.size > 1 || sel.hasAttribute("data-native") || sel.closest(".gsel")) continue;
    const opts = [...sel.options];
    if (!opts.length) continue;
    const id = sel.id || `gs${key}${++n}`;
    const label = (sel.id && t.content.querySelector(`label[for="${sel.id}"]`)?.textContent.trim()) || sel.getAttribute("aria-label") || "";
    const cur = opts.find((o) => o.selected) || opts[0];
    sel.setAttribute("tabindex", "-1");
    sel.setAttribute("aria-hidden", "true");
    sel.classList.add("gsel-native");
    const wrap = document.createElement("span");
    wrap.className = "gsel";
    wrap.innerHTML = `<button type="button" class="gsel-btn" id="${esc(id)}-btn" aria-haspopup="listbox" aria-expanded="false"
      aria-controls="${esc(id)}-list"${label ? ` aria-label="${esc(label)}: ${esc(cur.textContent)}"` : ""}><span>${esc(cur.textContent)}</span><i class="gsel-chev" aria-hidden="true"></i></button>
      <ul class="gsel-list glass" id="${esc(id)}-list" role="listbox" tabindex="-1" hidden${label ? ` aria-label="${esc(label)}"` : ""}>${opts.map((o, i) =>
        `<li role="option" tabindex="-1" data-i="${i}" aria-selected="${o === cur}"${o.disabled ? ` aria-disabled="true"` : ""}><span class="gsel-tick"
          aria-hidden="true">${o === cur ? "✓" : ""}</span><span>${esc(o.textContent)}</span></li>`).join("")}</ul>`;
    sel.replaceWith(wrap);
    wrap.prepend(sel);
  }
  return t.innerHTML;
}

const close = (wrap, refocus = false) => {
  const list = wrap.querySelector(".gsel-list");
  if (!list || list.hidden) return;
  list.hidden = true;
  const btn = wrap.querySelector(".gsel-btn");
  btn.setAttribute("aria-expanded", "false");
  if (refocus) btn.focus();
};
const closeAll = (except) => {
  for (const w of document.querySelectorAll(".gsel")) if (w !== except) close(w);
};

function openList(wrap) {
  closeAll(wrap);
  const list = wrap.querySelector(".gsel-list");
  const btn = wrap.querySelector(".gsel-btn");
  list.hidden = false;
  btn.setAttribute("aria-expanded", "true");
  const r = btn.getBoundingClientRect();
  wrap.classList.toggle("gsel-up", r.bottom + 300 > innerHeight && r.top > 300); // flip above when there's no room below
  const on = list.querySelector('[aria-selected="true"]') || list.firstElementChild;
  on?.focus({ preventScroll: false });
  on?.scrollIntoView({ block: "nearest" });
}

function pick(wrap, li) {
  if (!li || li.getAttribute("aria-disabled") === "true") return;
  const sel = wrap.querySelector("select");
  const opt = sel.options[Number(li.dataset.i)];
  if (!opt) return;
  close(wrap, true);
  if (sel.value === opt.value && opt.selected) return;
  sel.value = opt.value;
  sel.dispatchEvent(new Event("input", { bubbles: true }));
  sel.dispatchEvent(new Event("change", { bubbles: true }));
}

export function bindGlassSelect() {
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.(".gsel-btn");
    if (btn) {
      e.preventDefault();
      const wrap = btn.closest(".gsel");
      if (wrap.querySelector(".gsel-list").hidden) openList(wrap);
      else close(wrap);
      return;
    }
    const li = e.target.closest?.(".gsel-list [role=option]");
    if (li) {
      e.preventDefault();
      pick(li.closest(".gsel"), li);
      return;
    }
    closeAll();
  }, true);
  document.addEventListener("keydown", (e) => {
    const wrap = e.target.closest?.(".gsel");
    if (!wrap) return;
    const list = wrap.querySelector(".gsel-list");
    const isBtn = e.target.classList?.contains("gsel-btn");
    if (isBtn) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        openList(wrap);
      }
      return;
    }
    const items = [...list.querySelectorAll("[role=option]")];
    const at = items.indexOf(document.activeElement);
    const go = (i) => {
      const el = items[Math.max(0, Math.min(items.length - 1, i))];
      el?.focus();
      el?.scrollIntoView({ block: "nearest" });
    };
    if (e.key === "ArrowDown") {
      e.preventDefault();
      go(at + 1);
    }
    else if (e.key === "ArrowUp") {
      e.preventDefault();
      go(at - 1);
    }
    else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    }
    else if (e.key === "End") {
      e.preventDefault();
      go(items.length - 1);
    }
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      pick(wrap, items[at]);
    }
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      close(wrap, true);
    }
    else if (e.key === "Tab") close(wrap);
    else if (e.key.length === 1 && /\S/.test(e.key)) { // letters jump to the next option starting with it
      const k = e.key.toLowerCase();
      const next = [...items.slice(at + 1), ...items.slice(0, at + 1)].find((li) => li.textContent.replace("✓", "").trim().toLowerCase().startsWith(k));
      next?.focus();
    }
  }, true);
}
