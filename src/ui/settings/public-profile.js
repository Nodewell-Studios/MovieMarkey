// Settings → Privacy → "Public profile link" (NOD-443), website only.
// Off by default. Turning it on saves a copy of the safe parts of your taste (see
// logic/friends/public-profile.js) under a handle, and gives you a link anyone can open
// (src/public/u.js draws it). Turning it off deletes that copy, so the link stops at once.
//
// While it's on, the copy follows your record: change your favourite four or equip a
// badge, and a few seconds later the public page shows it too.
//
// If you do this: save the copy on every change straight away
// Then this happens: rating ten movies in a row sends ten saves. It waits until things
// settle (SETTLE ms) and only saves when the copy actually changed.
import { esc, ICONS } from "../dom.js";
import { equippedBadges } from "../views/achievements.js";
import { WORDS_MSG } from "../../logic/words.js";
import { snapshot, sameSnapshot, publicLink, cleanHandle, handleProblem, suggestHandle, retryHandle, SEES, NEVER } from "../../logic/friends/public-profile.js";
import { LIMITS } from "../../logic/limits.js";

const SETTLE = 2500;

// The copy strangers should see right now, from your record.
function currentSnapshot(ctx) {
  const me = ctx.state.me;
  return snapshot({
    profile: me.profile || {},
    badges: equippedBadges(me.profile?.showcase || [], me.badges || {}).map((a) => a.id),
    taste: ctx.taste,
    byId: ctx.byId,
  });
}

// ui.pub: { ready, broken, row (null = off), busy, editing, draft, err }
export function publicBlock(ctx) {
  const pub = ctx.ui.pub || {};
  const on = Boolean(pub.row);
  const link = on ? publicLink(pub.row.handle) : "";
  const status = !pub.ready ? "Checking…" : pub.broken ? "Public links aren't available right now. Try again later."
    : on ? "On" : "Off";
  return `<div class="set-sub pub" id="pub">
    <h4>Public profile link</h4>
    <label class="tgl" for="set-public">
      <span><b>Share my profile with a link</b><span class="meta" id="pub-status">${status}</span></span>
      <input type="checkbox" id="set-public" ${on ? "checked" : ""} ${!pub.ready || pub.broken || pub.busy ? "disabled" : ""} aria-describedby="pub-status pub-what"><span class="knob"
        aria-hidden="true"></span></label>
    ${on ? `<div class="pub-link">
        <input id="pub-link" value="${esc(link)}" readonly aria-label="Your public profile link">
        <div class="btns">
          <button class="btn sm pri" type="button" data-pub="copy">Copy link</button>
          <a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener">See it as a stranger</a>
          ${typeof navigator !== "undefined" && navigator.share ? `<button class="btn sm" type="button" data-pub="share">Share</button>` : ""}
        </div>
      </div>
      ${pub.editing ? `<form class="pub-edit" data-pub-form novalidate>
          <label for="pub-handle">Your link name</label>
          <div class="pub-handle"><span class="meta" aria-hidden="true">u.html#</span>
            <input id="pub-handle" value="${esc(pub.draft ?? pub.row.handle)}" maxlength="${LIMITS.handle.max}" data-cap="handle" autocomplete="off" autocapitalize="none" spellcheck="false"
              aria-describedby="pub-handle-msg"${pub.err ? ' aria-invalid="true"' : ""}></div>
          <p id="pub-handle-msg" class="${pub.err ? "err" : "meta"}">${esc(pub.err || "3 to 30 letters, numbers or dashes. The old link stops working.")}</p>
          <div class="btns"><button class="btn sm pri"
            type="submit" ${pub.busy ? "disabled" : ""}>${pub.busy ? "Saving…" : "Save"}</button><button class="btn sm" type="button" data-pub="cancel">Cancel</button></div>
        </form>`
        : `<button class="link" type="button"
          data-pub="edit">Change the link name</button>${pub.err ? `<p class="err">${esc(pub.err)}</p>` : ""}`}` : pub.err ? `<p class="err">${esc(pub.err)}</p>` : ""}
    <details class="pub-what-d"${pub.whatOpen ? " open" : ""}><summary data-pub-what>${ICONS.info}<span>What does the link show?</span></summary>
    <div class="pub-what" id="pub-what">
      <div><b>${on ? "Anyone with the link sees" : "If you turn it on, anyone with the link sees"}</b><ul>${SEES.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>
      <div><b>Never shown</b><ul class="no">${NEVER.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>
    </div></details>
  </div>`;
}

// Turning the link on and off, changing its name, and copying it. p is bindPublicProfile's own.
// Save under a handle, trying a few others if the suggestion is taken.
async function turnOn({ store, ui, render, toast, getCtx }) {
  ui.pub.busy = true;
  ui.pub.err = "";
  render();
  let name = "";
  try {
    name = (await store.names([store.state.meId]))?.[store.state.meId]?.name || "";
  } catch { /* a handle without the name */ }
  const snap = currentSnapshot(getCtx());
  let handle = suggestHandle(name);
  let r;
  for (let tries = 0; tries < 5; tries++) {
    r = await store.savePublic({ handle, ...snap });
    if (r.code !== "taken") break;
    handle = retryHandle(suggestHandle(name));
  }
  ui.pub.busy = false;
  if (r.ok) {
    ui.pub.row = { handle, ...snap };
    toast("Your profile link is on");
  }
  else ui.pub.err = "Couldn't turn it on. Check your connection and try again.";
  render();
}

async function turnOff({ store, ui, render, toast }) {
  ui.pub.busy = true;
  ui.pub.err = "";
  render();
  const r = await store.removePublic();
  ui.pub.busy = false;
  if (r.ok) {
    ui.pub.row = null;
    ui.pub.editing = false;
    toast("Your profile link is off. The link no longer works.");
  }
  else ui.pub.err = "Couldn't turn it off. Check your connection and try again.";
  render();
}

async function saveHandle({ store, ui, render, toast }) {
  const handle = cleanHandle(ui.pub.draft ?? ui.pub.row.handle);
  const problem = handleProblem(handle);
  if (problem) {
    ui.pub.err = problem;
    render();
    return;
  }
  if (handle === ui.pub.row.handle) {
    ui.pub.editing = false;
    ui.pub.err = "";
    render();
    return;
  }
  ui.pub.busy = true;
  ui.pub.err = "";
  render();
  const row = { ...ui.pub.row, handle };
  const r = await store.savePublic(row);
  ui.pub.busy = false;
  if (r.ok) {
    ui.pub.row = row;
    ui.pub.editing = false;
    ui.pub.draft = null;
    toast("Link name changed");
  }
  else ui.pub.err = r.code === "taken" ? `Someone already has “${handle}”. Try another.` : r.code === "words" ? WORDS_MSG : "Couldn't save it. Check your connection and try again.";
  render();
}

async function copy({ ui, toast }) {
  const link = publicLink(ui.pub.row.handle);
  try {
    await navigator.clipboard.writeText(link);
    toast("Link copied");
  }
  catch {
    const box = document.getElementById("pub-link");
    box?.focus();
    box?.select();
    toast("Select the link and copy it");
  }
}

export function bindPublicProfile({ store, ui, render, toast, getCtx }) {
  const p = { store, ui, render, toast, getCtx };
  ui.pub = { ready: false, broken: false, row: null, busy: false, editing: false, draft: null, err: "" };
  let asked = false;
  let timer = null;
  let saving = false;

  // Read your row once, when the page has connected to the website's database.
  async function load() {
    asked = true;
    try {
      ui.pub.row = await store.readPublic();
    } catch {
      ui.pub.broken = true;
    }
    ui.pub.ready = true;
    render();
  }

  // Keep the public copy in step with your record (see the note at the top).
  async function sync() {
    if (!ui.pub.row || ui.pub.busy || saving) return;
    const snap = currentSnapshot(getCtx());
    if (sameSnapshot(snap, ui.pub.row)) return;
    saving = true;
    const row = { ...ui.pub.row, ...snap };
    const r = await store.savePublic(row);
    saving = false;
    if (!r.ok || !ui.pub.row) return;
    // Blocking someone gave the link a new name while this saved the old one (NOD-539): save the new one again.
    if (ui.pub.row.handle !== row.handle) store.savePublic({ ...ui.pub.row, ...snap });
    ui.pub.row = { ...ui.pub.row, ...snap };
  }

  store.subscribe(() => {
    const s = store.state;
    if (s.mode !== "shared") return;
    if (!asked) {
      load();
      return;
    }
    if (!ui.pub.row) return;
    clearTimeout(timer);
    timer = setTimeout(sync, SETTLE);
  });

  // "What does the link show?" stays open (or shut) when Settings redraws.
  document.addEventListener("toggle", (ev) => {
    if (ev.target.classList?.contains("pub-what-d")) ui.pub.whatOpen = ev.target.open;
  }, true);
  document.addEventListener("change", (ev) => {
    if (ev.target.id !== "set-public" || ui.pub.busy) return;
    if (ev.target.checked) turnOn(p);
    else turnOff(p);
  });
  document.addEventListener("input", (ev) => {
    if (ev.target.id === "pub-handle") ui.pub.draft = ev.target.value; // no redraw: the box keeps your cursor
  });
  document.addEventListener("submit", (ev) => {
    if (!(ev.target instanceof Element) || !ev.target.matches("[data-pub-form]")) return;
    ev.preventDefault();
    if (!ui.pub.busy) saveHandle(p);
  });
  document.addEventListener("click", (ev) => {
    const b = ev.target instanceof Element && ev.target.closest("[data-pub]");
    if (!b || !ui.pub.row) return;
    const act = b.dataset.pub;
    if (act === "copy") copy(p);
    else if (act === "share") navigator.share?.({ title: "My movie taste on MovieMarkey", url: publicLink(ui.pub.row.handle) }).catch(() => {});
    else if (act === "edit") {
      ui.pub.editing = true;
      ui.pub.draft = ui.pub.row.handle;
      ui.pub.err = "";
      render();
      requestAnimationFrame(() => document.getElementById("pub-handle")?.focus());
    } else if (act === "cancel") {
      ui.pub.editing = false;
      ui.pub.draft = null;
      ui.pub.err = "";
      render();
    }
  });
}
