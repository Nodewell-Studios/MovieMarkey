// The notification bell in the header: one place for everything friends did that involves
// you. Friend requests, movies sent to you, replies to movie notes, movie night invites and
// answers, and reviews you're allowed to read. The bell's number is the
// ONLY "something's waiting" number on the site (the browser tab's "(3)" is the same one).
//   what goes in the list    logic/friends/inbox.js (worked out from data the site already has)
//   what you've read         kept on THIS device only (localStorage), never in the database
//
// A line counts as read when you tap it or press one of its buttons, not when you open the
// bell, so a quick peek doesn't wipe what you haven't looked at. "Mark all read" clears the
// lot. Things that need an answer (a friend request or a movie night invite) keep
// their buttons until you answer them.
//
// If you do this: go back to reading everything when the bell opens
// Then this happens: one accidental tap on the bell and every new line looks old.
//
// The buttons inside a line reuse the site's own actions (data-action, data-night-act,
// data-open), so "Accept" here does exactly what "Accept" on the Friends tab does.
//
// If you do this: save "read" to the database instead of this device
// Then this happens: it becomes stored data about you, which needs a database change and a
// new row in the Privacy Policy and "What we store".
import { esc, avatar, poster, starText, markey, ICONS, setAttr, setHidden, setText } from "./dom.js";
import { buildInbox, cleanMemory, markRead, unreadCount, agoShort, lineWords, bellSections } from "../logic/friends/inbox.js";
import { whenText } from "../logic/friends/nights.js";
import { snippet } from "../logic/friends/friend-lists.js";
import { motionOff } from "./settings/prefs.js";
import { pushStatus, turnOnPush, turnOffPush } from "./settings/push.js";

const KEY = (meId) => `moviemarkey:bell:${meId}`;
const QUOTE_MAX = 110;

// Forget what this device remembers about the bell (signing out, deleting your data).
export function forgetBell() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("moviemarkey:bell:")) localStorage.removeItem(k);
  } catch { /* storage blocked: nothing was kept */ }
}

// ---- one line ---------------------------------------------------------------------
// A line's own buttons: Accept or Ignore a request, Going or Can't make it, Mark it.
function lineActs(item) {
  if (item.kind === "request") return `<button class="btn xs see-through" data-action="friend-add"
    data-id="${esc(item.who)}">Accept</button><button class="btn xs" data-action="friend-ignore" data-id="${esc(item.who)}">Ignore</button>`;
  if (item.kind === "invite") return `<button class="btn xs see-through" data-night-act="reply" data-reply="going"
    data-night="${esc(item.nightId)}">Going</button><button class="btn xs" data-night-act="reply" data-reply="no" data-night="${esc(item.nightId)}">Can't make it</button>`;
  if (item.kind === "sent" && item.canMark) return `<button class="btn xs see-through" data-action="inbox-add" data-rec="${esc(item.recId)}" data-id="${esc(item.movieId)}">Mark it</button>`;
  return "";
}

// Where a line takes you:
//   a movie     (sent, watched, review, reaction, or a reply whose thread has left Home)
//   Home        a reply whose thread is on Home, so you can answer it
//   Friends     requests, a new friend's page, movie nights
function lineView(ctx, item) {
  const isNew = item.unread;
  const m = item.movieId ? ctx.byId.get(item.movieId) : null;
  const name = item.who ? ctx.nameOf(item.who) : "";
  const w = lineWords(item, name, m?.title);
  const key = esc(item.key);
  const onHome = item.kind === "reply" && (ctx.notes.some((t) => t.rec.id === item.recId) || ctx.inbox.some((r) => r.id === item.recId));
  const opensMovie = m && (["sent", "watched", "review", "reaction"].includes(item.kind) || (item.kind === "reply" && !onHome));

  const stars = item.rating && (item.kind === "watched" || item.kind === "review") ? ` <span class="bell-stars" aria-label="${esc(item.rating)} stars">${starText(item.rating)}</span>` : "";
  const words = `${w.who ? `<b>${esc(w.who)}</b> ` : ""}${esc(w.did)}${w.title ? ` <b>${esc(w.title)}</b>` : ""}${esc(w.tail)}${item.kind === "watched" && stars ? ` and gave it${stars}` : ""}`;
  const quote = item.text ? `<span class="bell-q">${item.kind === "review" ? stars : ""}“${esc(snippet(item.text, QUOTE_MAX))}”</span>` : "";
  const more = item.more > 0 ? ` · ${item.more} more before it` : "";
  const night = item.nightAt ? `<span class="bell-night">${ICONS.calendar}${esc(whenText(item.nightAt))}</span>` : "";
  const when = `<span class="bell-when">${item.who && m ? avatar(ctx.profileOf(item.who)) : ""}<span>${esc(agoShort(item.at))}${esc(more)}</span>${night}</span>`;

  const thumb = m ? poster(m, { size: "xs" }) : item.who ? avatar(ctx.profileOf(item.who)) : `<span class="av initial" aria-hidden="true">${ICONS.calendar}</span>`;
  const acts = lineActs(item);
  return `<li class="bell-i${isNew ? " new" : ""}" data-kind="${esc(item.kind)}" data-key="${key}">
    <span class="bell-th">${thumb}</span>
    <button class="bell-main" id="bell-go-${key.replace(/[^a-z0-9-]/gi, "-")}" data-bell-go="${key}"${opensMovie ? ` data-open="${esc(m.id)}"` : ""}>
      <span class="bell-t">${words}</span>${quote}${when}
    </button>
    ${isNew ? `<span class="bell-dot"><span class="sr">New</span></span>` : ""}
    ${acts ? `<span class="bell-acts">${acts}</span>` : ""}
  </li>`;
}

// The pop-ups switch for this device (ui/settings/push.js), at the bottom of the panel.
const PUSH_ROW = {
  off: ["Get a pop-up on this device when a friend sends you something.", `<button class="btn xs pri" data-push="on">Turn on</button>`],
  on: ["Pop-ups are on for this device.", `<button class="btn xs" data-push="off">Turn off</button>`],
  busy: ["One moment…", ""],
  "ios-install": ["To get pop-ups on iPhone, add MovieMarkey to your Home Screen first (Share, then Add to Home Screen).", ""],
  denied: ["Pop-ups are blocked for this site. You can allow them in your browser's site settings.", ""],
};
function pushRow(push) {
  const row = PUSH_ROW[push];
  return row ? `<div class="bell-push"><span>${ICONS.bell || ""}${esc(row[0])}</span>${row[1]}</div>` : "";
}

// The whole panel: New first, then Today, This week and Earlier.
//   push   this device's pop-ups state (ui/settings/push.js), or null to show no switch
function bellView(ctx, items, now = Date.now(), push = null) {
  const n = unreadCount(items);
  const hint = ctx.friends.length
    ? "When a friend sends you a movie, replies to a note or plans a movie night, it lands here."
    : `Friend requests, movies friends send you and movie night invites land here. <a href="#friends" data-bell-close>Add a friend</a> to get started.`;
  const body = items.length
    ? bellSections(items, now).map((sec) => `<h3 class="bell-sec">${sec.title}</h3><ul class="bell-list">${sec.items.map((i) => lineView(ctx, i)).join("")}</ul>`).join("")
    : `<div class="bell-empty">${markey("sleepy", 56)}<p><b>All quiet</b></p>
        <p class="sub">${hint}</p></div>`;
  return `<div class="bell-h"><h2 id="bell-title">Notifications</h2>${n ? `<span class="bell-count">${n} new</span>` : ""}
      ${n ? `<button class="bell-all" id="bell-all" data-bell-all>Mark all read</button>` : ""}
      <button class="bell-x" data-bell-close aria-label="Close notifications">${ICONS.close}</button></div>
    <div class="bell-scroll" id="bell-scroll">${body}</div>
    ${pushRow(push)}<p class="bell-foot">What you've read is remembered on this device only.</p>`;
}

// ---- wiring ---------------------------------------------------------------------
// What this device remembers reading. firstRun: nothing was remembered yet.
function readMemory(meId) {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY(meId)) || "null");
  } catch { /* blocked or broken: start fresh */ }
  return { memory: cleanMemory(raw), firstRun: !raw };
}

// The red number on the bell, and what a screen reader hears for the button.
function showCount(btn, badge, n) {
  setHidden(badge, !n);
  setText(badge, n > 9 ? "9+" : String(n));
  // The browser tab's "(3)" uses this number too (ui/app/chrome.js listens for it).
  if (badge.dataset.n !== String(n)) {
    badge.dataset.n = String(n);
    document.dispatchEvent(new CustomEvent("bell-count"));
  }
  setAttr(btn, "aria-label", n ? `Notifications, ${n} new` : "Notifications");
  setAttr(btn, "title", n ? `${n} new notification${n === 1 ? "" : "s"}` : "Notifications");
}
function ring(btn) {
  btn.classList.remove("ring");
  void btn.offsetWidth;
  btn.classList.add("ring");
}

// The open list's new HTML, keeping the keyboard's place and how far down it was scrolled.
function redrawPanel(panel, html) {
  const focusId = panel.contains(document.activeElement) ? document.activeElement.id : null;
  const hadFocus = panel.contains(document.activeElement) || document.activeElement === panel;
  const top = document.querySelector("#bell-scroll")?.scrollTop || 0;
  panel.innerHTML = html;
  const scroll = document.querySelector("#bell-scroll");
  if (scroll) scroll.scrollTop = top;
  if (hadFocus) ((focusId && document.getElementById(focusId)) || panel).focus({ preventScroll: true });
}

// After the page has drawn, bring a spot into view and light it for a moment.
const pointAt = (find) => setTimeout(() => {
  const el = find();
  if (!el) return;
  el.scrollIntoView?.({ block: "center", behavior: motionOff() ? "auto" : "smooth" });
  el.classList.add("bell-here");
  setTimeout(() => el.classList.remove("bell-here"), 2200);
}, 120);
const goTab = (tab, render) => {
  if (window.location.hash === `#${tab}`) render();
  else window.location.hash = `#${tab}`;
};

// Tapping a line takes you to it: a friend request to Friends, a reply to Home, a night to its card.
function goToLine(item, { ui, render }) {
  if (item.kind === "request") {
    ui.friend = null;
    goTab("friends", render);
  }
  else if (item.kind === "accepted") {
    Object.assign(ui, { friend: item.who, friendTab: "all", unfriend: null });
    goTab("friends", render);
  }
  else if (item.kind === "reply") {
    goTab("home", render);
    pointAt(() => document.getElementById(`reply-${String(item.recId).replace(/[^a-z0-9-]/gi, "-")}`)?.closest(".rec"));
  } else if (item.nightId) {
    ui.friend = null;
    goTab("friends", render);
    pointAt(() => document.querySelector(`.nights [data-night="${CSS.escape(item.nightId)}"]`)?.closest(".night") || document.getElementById("nights"));
  }
}

// A tap anywhere on the page while the bell is about: the bell itself opens or closes it, a
// tap outside puts it away, and inside the panel a line, a button or the push switch acts.
// b is bindBell's own (b.isOpen() and b.items() are read fresh each time).
function bellTap(t, b) {
  if (t.closest?.("#bell")) {
    if (b.isOpen()) b.close();
    else b.show();
    return;
  }
  if (!b.isOpen()) return;
  // A tap anywhere else puts it away.
  if (!t.closest?.("#bell-wrap")) {
    b.close(false);
    return;
  }
  if (t.closest("[data-bell-close]")) {
    b.close(!t.closest("a"));
    return;
  }
  const sw = t.closest("[data-push]");
  if (sw) {
    b.flipPush(sw);
    return;
  }
  if (t.closest("[data-bell-all]")) {
    b.read(b.items().map((i) => i.key));
    b.panel.focus({ preventScroll: true });
    return;
  }
  // Accept, Going, Join, Mark it: answering a line reads it. The site's own actions do
  // the rest, and the list redraws itself.
  const acted = t.closest(".bell-acts button");
  if (acted) {
    b.read([acted.closest(".bell-i")?.dataset.key].filter(Boolean));
    return;
  }
  const line = t.closest("[data-bell-go]");
  if (line) b.read([line.dataset.bellGo]);
  // A poster or a line that opens a movie: the movie page takes over (ui/events.js opens it).
  if (t.closest(".bell-th [data-open]") || line?.dataset.open !== undefined) {
    b.close(false);
    return;
  }
  if (line) {
    const item = b.items().find((i) => i.key === line.dataset.bellGo);
    b.close(false);
    if (item) goToLine(item, b);
  }
}

export function bindBell({ store, ui, render, getCtx, toast: showToast }) {
  const $ = (s) => document.querySelector(s);
  const wrap = $("#bell-wrap");
  const btn = $("#bell");
  const panel = $("#bell-panel");
  const badge = $("#bell-badge");
  if (!wrap || !btn || !panel || !badge) return;

  let open = false;
  let push = null;         // this device's pop-ups state, worked out when the bell opens
  let memory = null;       // what this device remembers, for `memoryOf`
  let memoryOf = null;     // whose memory it is
  let firstRun = false;    // nothing was remembered when the page opened
  let items = [];
  let lastHtml = "";
  let lastCount = null;
  const born = Date.now(); // no ringing while the page is still loading its data

  const load = (meId) => {
    memoryOf = meId;
    ({ memory, firstRun } = readMemory(meId));
  };
  const save = () => {
    try {
      localStorage.setItem(KEY(memoryOf), JSON.stringify(memory));
    } catch { /* not saved: still right until the page closes */ }
  };

  function refresh() {
    const state = store.state;
    const on = !ui.signIn && state.mode === "shared" && Boolean(state.meId);
    wrap.hidden = !on;
    if (!on) {
      if (open) close(false);
      return;
    }
    if (memoryOf !== state.meId) load(state.meId);
    const ctx = getCtx();
    const built = buildInbox({
      meId: state.meId, me: state.me, rel: ctx.rel, people: state.people,
      mySent: state.mySent, replies: state.replies, nights: state.nights,
      reactions: state.reactions, myReviews: state.myReviews,
      knows: (id) => ctx.byId.has(id) && !ctx.isExcluded(ctx.byId.get(id)),
      memory, firstRun, off: state.me.settings?.bellOff || [],
    });
    items = built.items;
    memory = built.memory;
    if (built.changed) save();

    const n = unreadCount(items);
    showCount(btn, badge, n);
    // Something new arrived while you were looking at the page: the bell gives a small ring.
    if (lastCount !== null && n > lastCount && Date.now() - born > 5000 && !motionOff()) ring(btn);
    lastCount = n;

    if (open) {
      const html = bellView(ctx, items, Date.now(), push);
      if (html !== lastHtml) {
        redrawPanel(panel, html);
        lastHtml = html;
      }
    }
  }

  function show() {
    if (open) return;
    open = true;
    lastHtml = "";
    panel.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    document.body.classList.add("bell-open");
    refresh();
    pushStatus(store).then((p) => {
      push = p;
      if (open) refresh();
    });
    panel.focus({ preventScroll: true });
  }
  function close(refocus = true) {
    if (!open) return;
    open = false;
    panel.hidden = true;
    panel.innerHTML = "";
    lastHtml = "";
    btn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("bell-open");
    if (refocus) btn.focus({ preventScroll: true });
  }

  // Marks lines as read on this device and redraws the number.
  function read(keys) {
    const fresh = keys.filter((k) => items.some((i) => i.key === k && i.unread));
    if (!fresh.length) return;
    memory = markRead(memory, fresh);
    save();
    later(); // after the click has finished, so the site's own button handlers still see the button
  }

  // The push switch in the panel: this device's pop-ups on or off.
  function flipPush(sw) {
    const on = sw.dataset.push === "on";
    push = "busy";
    refresh();
    (on ? turnOnPush(store) : turnOffPush(store).then(() => "")).then(async (problem) => {
      if (problem) showToast?.(problem);
      push = await pushStatus(store);
      if (open) refresh();
    });
  }
  const taps = { ui, render, panel, show, close, read, flipPush, isOpen: () => open, items: () => items };
  document.addEventListener("click", (ev) => bellTap(ev.target, taps));

  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape" || !open) return;
    ev.stopPropagation();
    close();
  }, true);

  // Keyboard: tabbing out of the bell puts it away.
  wrap.addEventListener("focusout", (ev) => {
    if (open && ev.relatedTarget && !wrap.contains(ev.relatedTarget)) close(false);
  });
  window.addEventListener("hashchange", () => close(false));

  const later = afterEveryRedraw(refresh);
  return { refresh, isOpen: () => open };
}

// The page redraws after every change of saved data and whenever a friend's name
// arrives. Each redraw replaces what's inside #view, so watching that is enough to keep
// the bell's number right, without app.js having to know the bell exists.
// Answers the function to call for one more run (once per moment, however often it's asked).
function afterEveryRedraw(refresh) {
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    Promise.resolve().then(() => {
      queued = false;
      try {
        refresh();
      } catch (e) {
        console.error(e);
      }
    });
  };
  const view = document.querySelector("#view");
  try {
    if (view) new MutationObserver(later).observe(view, { childList: true });
  } catch { /* very old browser: no bell number */ }
  // A redraw that changed nothing on screen leaves #view alone (app.js), so app.js also says
  // "mm-drawn" after every redraw.
  document.addEventListener("mm-drawn", later);
  return later;
}
