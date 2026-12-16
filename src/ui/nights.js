// Movie nights on the page (the thinking is logic/friends/nights.js, the saving is store/store.js):
//   nightBlock      "Plan a movie night" on a movie: day and time, a note, which friends
//   nightsSection   "Movie nights" on the Friends tab: answer invites, see who's going,
//                   chat about the night, cancel one you host
//   nightQuick      the small calendar button on a movie card
//   bindNights      the taps and typing for all of the above
//
// Everything here uses its own data-night-* attributes and its own listeners, so the big
// events file (ui/events.js) doesn't need to know movie nights exist.
import { esc, avatar, poster, ICONS, whoLink, emptyState } from "./dom.js";
import { upcomingNights, defaultNightTime, fromLocalInput, toLocalInput, whenText, checkNight, MAX_GUESTS, NOTE_MAX, COMMENT_MAX } from "../logic/friends/nights.js";
import { play } from "./sound.js";
import { wordProblem } from "../logic/words.js";
import { LIMITS } from "../logic/limits.js";

const on = (ctx) => ctx.state.nightsOn && ctx.state.mode === "shared";
const mine = (ctx) => upcomingNights(ctx.state.nights, ctx.state.meId);

// ---- on a movie card: a small calendar button ---------------------------------
// It opens the movie with the planner already open (data-open does the opening, in
// ui/events.js; data-night-plan opens the planner, in bindNights below).
export function nightQuick(ctx, movie) {
  if (!on(ctx) || !ctx.friends.length) return "";
  return `<button class="qbtn" data-open="${esc(movie.id)}" data-night-plan="${esc(movie.id)}" aria-label="Plan a movie night for ${esc(movie.title)}"
    data-tip="Plan a movie night">${ICONS.calendar}</button>`;
}

// The "Plan a movie night" button in a movie's Friends section: opens the planner below.
export function nightButton(ctx, id) {
  if (!on(ctx) || !ctx.friends.length || ctx.ui.night?.id === id) return "";
  return `<button class="btn sm" data-night-plan="${esc(id)}">${ICONS.calendar}<span>Plan a movie night</span></button>`;
}

// ---- on a movie: plan a night ---------------------------------------------------
export function nightBlock(ctx, id) {
  if (!on(ctx)) return "";
  const form = ctx.ui.night?.id === id ? ctx.ui.night : null;
  if (!ctx.friends.length) {
    return `<div class="blk"><h3>Movie night</h3>
      <p class="sub">Plan a night to watch this with friends. <a href="#friends" data-night-go>Add a friend</a> first, then you can invite them.</p></div>`;
  }
  if (!form) {
    // One button, then a "sure?" box, so a stray tap does nothing (it only opens the planner below).
    const m = ctx.byId.get(id);
    return ctx.ui.nightAsk === id
      ? `<div class="blk nt-ask rm-confirm" role="alertdialog" aria-label="Start a movie night"><p>Start a movie night for ${esc(m?.title || "this movie")}?</p>
        <div class="btns"><button class="btn sm pri" data-night-plan="${esc(id)}">Yes, start it</button>
        <button class="btn sm ghost" data-night-act="ask-cancel">Not now</button></div></div>`
      : `<div class="blk nt-ask"><button class="btn" data-night-ask="${esc(id)}">${ICONS.calendar}<span>Start a movie night</span></button></div>`;
  }
  const picked = new Set(form.invite);
  return `<form class="blk form night-form" id="night-form" data-night-form="${esc(id)}">
    <h3>Plan a movie night</h3>
    <div class="two">
      <label>When<input id="night-when" type="datetime-local" data-night-field="when" value="${esc(form.when)}" min="${esc(toLocalInput(Date.now()))}" required></label>
      <label>Note (optional)<input id="night-note" data-night-field="note" maxlength="${NOTE_MAX}" data-cap="nightNote" value="${esc(form.note)}" placeholder="My place. Bring snacks."></label>
    </div>
    <fieldset class="night-pick"><legend>Who's invited?</legend>
      ${ctx.friends.map((f) => `<label class="night-friend"><input type="checkbox"
        data-night-invite="${esc(f.id)}"${picked.has(f.id) ? " checked" : ""}>${avatar(ctx.profileOf(f.id))}<span>${esc(ctx.nameOf(f.id))}</span></label>`).join("")}
    </fieldset>
    ${form.error ? `<p class="sub err" role="alert">${esc(form.error)}</p>` : ""}
    <div class="btns"><button class="btn sm pri" type="submit"${form.saving ? " disabled" : ""}>${ICONS.calendar}<span>${form.saving ? "Saving…" : "Save movie night"}</span></button>
      <button class="btn sm" type="button" data-night-act="form-close">Cancel</button></div>
    <p class="meta">Only you and the friends you invite can see this night. They'll find it on their Friends tab.</p>
  </form>`;
}

// ---- on the Friends tab: the list -----------------------------------------------
export function nightsSection(ctx) {
  if (!on(ctx)) return "";
  const list = mine(ctx);
  if (!list.length) {
    return ctx.friends.length ? `<h3 class="h3" id="nights">Movie nights</h3>
      ${emptyState({ small: true, mood: "happy", title: "Nothing planned yet", text: "Open any movie and tap <b>Plan a movie night</b> to pick a time and invite friends.", actions: `<a class="btn sm"
        href="#library">Pick from my Library</a>` })}` : "";
  }
  return `<h3 class="h3" id="nights">Movie nights</h3><ul class="nights">${list.map((n) => nightCard(ctx, n)).join("")}</ul>`;
}

const REPLY_WORD = { going: "going", no: "can't make it", invited: "hasn't answered" };

function nightCard(ctx, n) {
  const m = ctx.byId.get(n.movieId);
  const id = esc(n.id);
  const title = m ? esc(m.title) : "A movie";
  const guests = n.invites.map((i) => {
    const you = i.person === ctx.state.meId;
    return `<li class="guest ${i.reply}">${whoLink(ctx, i.person, avatar(ctx.profileOf(i.person)))}<span><b>${you ? "You" : whoLink(ctx, i.person, esc(ctx.nameOf(i.person)))}</b>
      <span class="meta">${you && i.reply === "invited" ? "haven't answered" : REPLY_WORD[i.reply]}</span></span></li>`;
  }).join("");
  const answer = n.hosting ? `<button class="btn sm" data-night-act="cancel" data-night="${id}">Cancel this night</button>`
    : `<button class="btn sm${n.myReply === "going" ? " pri" : ""}" data-night-act="reply" data-reply="going" data-night="${id}"
      aria-pressed="${n.myReply === "going"}">${n.myReply === "going" ? "✓ Going" : "Going"}</button>
       <button class="btn sm${n.myReply === "no" ? " pri" : ""}" data-night-act="reply" data-reply="no" data-night="${id}"
         aria-pressed="${n.myReply === "no"}">${n.myReply === "no" ? "✓ Can't make it" : "Can't make it"}</button>`;
  const confirm = ctx.ui.nightCancel === n.id;
  return `<li class="night${n.myReply === "invited" ? " new" : ""}">
    ${m ? poster(m, { size: "sm" }) : ""}
    <div class="night-b">
      <p class="night-when">${ICONS.calendar}<span>${esc(whenText(n.at))}</span></p>
      <strong class="night-t">${title}</strong>
      <span class="meta">${n.hosting ? "You're hosting" : `${esc(ctx.nameOf(n.host))} invited you`} · ${n.going.length} going${m?.runtime ? ` · ${m.runtime} min` : ""}</span>
      ${n.note ? `<p class="night-note">“${esc(n.note)}”</p>` : ""}
      <ul class="guests"><li class="guest going">${whoLink(ctx, n.host, avatar(ctx.profileOf(n.host)))}<span><b>${n.hosting ? "You" : whoLink(ctx, n.host, esc(ctx.nameOf(n.host)))}</b>
        <span class="meta">hosting</span></span></li>${guests}</ul>
      ${confirm ? `<div class="btns"><span class="sub">Cancel it for everyone? The chat goes too.</span>
          <button class="btn sm danger-btn" data-night-act="cancel-yes" data-night="${id}">Yes, cancel it</button>
          <button class="btn sm" data-night-act="cancel-no">Keep it</button></div>`
        : `<div class="btns">${answer}</div>`}
      ${chat(ctx, n)}
    </div>
  </li>`;
}

// The night's chat: short text, oldest at the top, newest at the bottom. Text only: a
// link someone types stays plain text, and nothing is fetched to preview it.
function chat(ctx, n) {
  const id = esc(n.id);
  const draft = ctx.ui.nightDrafts?.[n.id] || "";
  return `<div class="night-chat">
    ${n.comments.length ? `<ul class="says-list" id="night-chat-${id}">${n.comments.map((c) => {
      const you = c.person === ctx.state.meId;
      return `<li class="${you ? "me" : ""}"><b>${you ? "You" : esc(ctx.nameOf(c.person))}</b> <span class="say">${esc(c.text)}</span>
        <span class="meta">${esc(new Date(c.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}</span>
        ${you ? `<button class="link say-x" data-night-act="unsay" data-night="${id}" data-comment="${esc(c.id)}" aria-label="Delete your message">Delete</button>` : ""}</li>`;
    }).join("")}</ul>` : ""}
    <form class="night-say" data-night-say="${id}">
      <label class="sr" for="night-say-${id}">Message everyone in this movie night</label>
      <input id="night-say-${id}" data-night-draft="${id}" maxlength="${COMMENT_MAX}" data-cap="nightChat" autocomplete="off" placeholder="Say something about the night" value="${esc(draft)}">
      <button class="btn sm" type="submit" aria-label="Send">${ICONS.send}</button>
    </form>
  </div>`;
}

// ---- taps and typing ------------------------------------------------------------
// Sending the planner form, or a chat line under a movie night.
async function onNightSubmit(ev, { store, ui, render, toast, getCtx }) {
  const form = ev.target;
  if (form.dataset?.nightForm && ui.night) {
    ev.preventDefault();
    const f = ui.night;
    const at = fromLocalInput(f.when);
    const wrong = checkNight({ at, invite: f.invite, friends: getCtx().rel.friends });
    if (wrong) {
      f.error = wrong;
      render();
      return;
    }
    f.saving = true;
    f.error = "";
    render();
    const problem = await store.planNight({ movieId: f.id, at, note: f.note, invite: f.invite });
    if (problem) {
      f.saving = false;
      f.error = problem;
      render();
      return;
    }
    ui.night = null;
    play("chime");
    toast("Movie night planned! Your friends will see it on their Friends tab.");
    render();
  }
  if (form.dataset?.nightSay) {
    ev.preventDefault();
    const nightId = form.dataset.nightSay;
    const words = (ui.nightDrafts?.[nightId] ?? form.querySelector("input")?.value ?? "").trim();
    if (!words) return;
    const bad = wordProblem(words); // the block list (NOD-497)
    if (bad) {
      toast(bad);
      return;
    }
    ui.nightDrafts = { ...ui.nightDrafts, [nightId]: "" };
    render();
    if (!(await store.sayInNight(nightId, words))) {
      ui.nightDrafts = { ...ui.nightDrafts, [nightId]: words }; // give the words back to try again
      toast("That didn't send. Try again.");
      render();
    }
  }
}

export function bindNights({ store, ui, render, toast, getCtx }) {
  const openForm = (id) => {
    ui.nightAsk = null;
    if (ui.night?.id !== id) ui.night = { id, when: defaultNightTime(), note: "", invite: [], saving: false, error: "" };
    render();
    // The planner sits below the movie's details, so bring it into view once it's drawn.
    setTimeout(() => document.getElementById("night-form")?.scrollIntoView?.({ block: "center", behavior: "smooth" }), 260);
  };

  document.addEventListener("click", (ev) => {
    const ask = ev.target.closest("[data-night-ask]");
    if (ask) {
      play("click");
      ui.nightAsk = ask.dataset.nightAsk;
      render();
      return;
    }
    const plan = ev.target.closest("[data-night-plan]");
    if (plan) {
      play("click");
      openForm(plan.dataset.nightPlan);
      return;
    }
    if (ev.target.closest("[data-night-go]")) {
      // A link to the Friends tab from inside a movie: close the movie so the tab shows.
      Object.assign(ui, { sheet: null, friend: null });
      render();
      return;
    }
    const t = ev.target.closest("[data-night-act]");
    if (!t) return;
    const d = t.dataset;
    play("click");
    if (d.nightAct === "ask-cancel") {
      ui.nightAsk = null;
      render();
      return;
    }
    if (d.nightAct === "form-close") {
      ui.night = null;
      render();
    }
    if (d.nightAct === "reply") {
      // Tapping the lit answer again takes it back to "hasn't answered".
      const now = mineOf(d.night)?.myReply;
      const reply = now === d.reply ? "invited" : d.reply;
      store.replyNight(d.night, reply).then((ok) => toast(!ok ? "That didn't save. Try again." : reply === "going" ? "You're going!" : reply === "no" ? "Marked as can't make it" : "Answer cleared"));
    }
    if (d.nightAct === "cancel") {
      ui.nightCancel = d.night;
      render();
    }
    if (d.nightAct === "cancel-no") {
      ui.nightCancel = null;
      render();
    }
    if (d.nightAct === "cancel-yes") {
      ui.nightCancel = null;
      store.cancelNight(d.night).then((ok) => toast(ok ? "Movie night cancelled" : "That didn't cancel. Try again."));
    }
    if (d.nightAct === "unsay") store.unsayInNight(d.night, d.comment);
  });
  const mineOf = (nightId) => upcomingNights(store.state.nights, store.state.meId).find((n) => n.id === nightId);

  // Typing is kept as you go, because the page redraws whenever saved data changes
  // (a friend answering, a new chat line) and a redraw would wipe a half-typed box.
  document.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.dataset?.nightField && ui.night) ui.night[t.dataset.nightField] = t.value;
    if (t.dataset?.nightDraft) ui.nightDrafts = { ...ui.nightDrafts, [t.dataset.nightDraft]: t.value };
  });
  document.addEventListener("change", (ev) => {
    const id = ev.target.dataset?.nightInvite;
    if (!id || !ui.night) return;
    const set = new Set(ui.night.invite);
    if (ev.target.checked) set.add(id);
    else set.delete(id);
    ui.night.invite = [...set];
    ui.night.error = set.size > MAX_GUESTS ? LIMITS.nightGuests.says : "";
    render();
  });

  document.addEventListener("submit", (ev) => onNightSubmit(ev, { store, ui, render, toast, getCtx }));
}
