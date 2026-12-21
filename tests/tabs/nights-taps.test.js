// The taps and typing for movie nights (bindNights in src/ui/nights.js), with a pretend store:
// opening the planner, picking friends, planning, answering an invite, cancelling, and the
// night's chat. The buttons carry the same data-night-* marks the real screens draw.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser, tap, type } from "../helpers/browser.js";
import { pause, until } from "../wait.js";
import { MAX_GUESTS } from "../../src/logic/friends/nights.js";
import { BLOCKED } from "../../src/data/blocked-words.js";

const HOUR = 60 * 60 * 1000;
const FRIENDS = Array.from({ length: MAX_GUESTS + 1 }, (_, i) => `f${i}`);

const PAGE = `
  <button data-night-plan="heat-1995" id="plan">Plan a movie night</button>
  <button data-night-act="ask-cancel" id="ask-cancel">Not now</button>
  <a data-night-go href="#friends" id="go">See it on Friends</a>
  <form data-night-form="heat-1995" id="night-form">
    <input data-night-field="when" id="when"><input data-night-field="note" id="note">
    ${FRIENDS.map((f) => `<input type="checkbox" data-night-invite="${f}" id="inv-${f}">`).join("")}
    <button type="button" data-night-act="form-close" id="close">Close</button>
  </form>
  <button data-night-act="reply" data-night="n1" data-reply="going" id="going">Going</button>
  <button data-night-act="reply" data-night="n1" data-reply="no" id="cant">Can't make it</button>
  <button data-night-act="cancel" data-night="n1" id="cancel">Cancel night</button>
  <button data-night-act="cancel-no" id="keep">Keep it</button>
  <button data-night-act="cancel-yes" data-night="n1" id="yes">Yes, cancel it</button>
  <button data-night-act="unsay" data-night="n1" data-comment="c1" id="unsay">Delete</button>
  <form data-night-say="n1" id="say"><input data-night-draft="n1" id="draft"></form>
  <button id="other">Other</button>`;

async function nights(t, answers = {}) {
  const { window, document } = useBrowser(t, { html: `<!doctype html><body>${PAGE}</body>` });
  const { bindNights } = await import("../../src/ui/nights.js");
  const calls = [], toasts = [], glides = [], errors = [];
  // A listener that breaks doesn't fail the tap by itself: the page reports it. Collect them.
  window.addEventListener("error", (e) => errors.push(e.error?.message || e.message));
  t.after(() => assert.deepEqual(errors, [], "nothing on the page broke"));
  document.getElementById("night-form").scrollIntoView = (o) => glides.push(o);
  const ok = (name, fallback) => (name in answers ? answers[name] : fallback);
  const store = {
    state: { meId: "me", nights: [{ id: "n1", host: "ana", at: Date.now() + HOUR, invites: [{ person: "me", reply: "invited" }], comments: [] }] },
    replyNight: async (id, reply) => { calls.push(["reply", id, reply]); return ok("reply", true); },
    cancelNight: async (id) => { calls.push(["cancel", id]); return ok("cancel", true); },
    unsayInNight: (id, comment) => calls.push(["unsay", id, comment]),
    // While it saves, the planner's button says so (saving: true), so it can't be sent twice.
    planNight: async (night) => { calls.push(["plan", night, ui.night?.saving]); return ok("plan", ""); },
    sayInNight: async (id, words) => { calls.push(["say", id, words]); return ok("say", true); },
  };
  const ui = {};
  let draws = 0;
  bindNights({ store, ui, render: () => draws++, toast: (m) => toasts.push(m), getCtx: () => ({ rel: { friends: FRIENDS } }) });
  const submit = async (id) => {
    const ev = new window.Event("submit", { bubbles: true, cancelable: true });
    document.getElementById(id).dispatchEvent(ev);
    await pause(0);
    return ev;
  };
  const pick = (f, checked) => {
    const box = document.getElementById(`inv-${f}`);
    box.checked = checked;
    box.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  const myReply = (reply) => { store.state.nights[0].invites[0].reply = reply; };
  return { document, ui, calls, toasts, glides, submit, pick, myReply, draws: () => draws };
}

test("the planner opens fresh, comes into view, keeps your typing, and closes", async (t) => {
  const n = await nights(t);
  n.ui.nightAsk = "heat-1995";
  tap(n.document, "#plan");
  assert.equal(n.ui.nightAsk, null);
  assert.equal(n.ui.night.id, "heat-1995");
  assert.deepEqual([n.ui.night.note, n.ui.night.invite, n.ui.night.saving], ["", [], false]);
  assert.ok(n.ui.night.when, "a day and time to start from");
  await until(() => n.glides.length, { what: "the planner to scroll into view" });
  assert.deepEqual(n.glides, [{ block: "center", behavior: "smooth" }]);

  type(n.document.getElementById("note"), "Bring snacks");
  tap(n.document, "#plan");
  assert.equal(n.ui.night.note, "Bring snacks", "opening the same movie's planner again keeps what you typed");
  tap(n.document, "#close");
  assert.equal(n.ui.night, null);
  type(n.document.getElementById("note"), "lost");
  assert.equal(n.ui.night, null, "typing with the planner closed keeps nothing");
});

test("picking friends: on, off, and a warning past the limit", async (t) => {
  const n = await nights(t);
  n.pick("f0", true);
  assert.deepEqual(n.ui.night, undefined, "no planner open: ticks are ignored");
  tap(n.document, "#plan");
  n.pick("f0", true);
  n.pick("f1", true);
  n.pick("f0", false);
  assert.deepEqual(n.ui.night.invite, ["f1"]);
  assert.equal(n.ui.night.error, "");
  for (const f of FRIENDS) n.pick(f, true);
  assert.equal(n.ui.night.invite.length, MAX_GUESTS + 1);
  assert.equal(n.ui.night.error, `You can invite up to ${MAX_GUESTS} friends.`);
});

test("planning: checked first, then saved; the store's no is shown and the planner stays", async (t) => {
  const n = await nights(t, { plan: "Couldn't plan it right now." });
  tap(n.document, "#plan");
  const ev = await n.submit("night-form");
  assert.equal(ev.defaultPrevented, true, "the page never reloads");
  assert.equal(n.ui.night.error, "Pick at least one friend to invite.");
  assert.deepEqual(n.calls, [], "nothing sent until it's right");

  n.pick("f2", true);
  type(n.document.getElementById("note"), "My place");
  await n.submit("night-form");
  const [, sent, saving] = n.calls[0];
  assert.deepEqual({ ...sent, at: typeof sent.at }, { movieId: "heat-1995", at: "number", note: "My place", invite: ["f2"] });
  assert.equal(saving, true, "the planner shows it's saving while it saves");
  assert.equal(n.ui.night.error, "Couldn't plan it right now.");
  assert.equal(n.ui.night.saving, false, "the button works again");
});

test("planning that saves: the planner closes and your friends are told where to look", async (t) => {
  const n = await nights(t);
  tap(n.document, "#plan");
  n.pick("f3", true);
  await n.submit("night-form");
  assert.equal(n.ui.night, null);
  assert.deepEqual(n.toasts, ["Movie night planned! Your friends will see it on their Friends tab."]);
  // A planner that's already closed: the form's submit isn't the planner's any more.
  const ev = await n.submit("night-form");
  assert.equal(ev.defaultPrevented, false);
});

test("answering an invite: going, can't, the lit one again clears it, and a failed save says so", async (t) => {
  const n = await nights(t);
  tap(n.document, "#going");
  await until(() => n.toasts.length === 1, { what: "the toast" });
  n.myReply("going");
  tap(n.document, "#going");
  await until(() => n.toasts.length === 2, { what: "the toast" });
  tap(n.document, "#cant");
  await until(() => n.toasts.length === 3, { what: "the toast" });
  assert.deepEqual(n.calls.map((c) => c[2]), ["going", "invited", "no"]);
  assert.deepEqual(n.toasts, ["You're going!", "Answer cleared", "Marked as can't make it"]);

  const bad = await nights(t, { reply: false });
  tap(bad.document, "#going");
  await until(() => bad.toasts.length, { what: "the toast" });
  assert.deepEqual(bad.toasts, ["That didn't save. Try again."]);
});

test("cancelling a night you host: asks first, Keep it backs out, Yes cancels", async (t) => {
  const n = await nights(t);
  tap(n.document, "#cancel");
  assert.equal(n.ui.nightCancel, "n1");
  tap(n.document, "#keep");
  assert.equal(n.ui.nightCancel, null);
  tap(n.document, "#cancel");
  tap(n.document, "#yes");
  assert.equal(n.ui.nightCancel, null);
  await until(() => n.toasts.length, { what: "the toast" });
  assert.deepEqual(n.calls, [["cancel", "n1"]]);
  assert.deepEqual(n.toasts, ["Movie night cancelled"]);

  const bad = await nights(t, { cancel: false });
  tap(bad.document, "#yes");
  await until(() => bad.toasts.length, { what: "the toast" });
  assert.deepEqual(bad.toasts, ["That didn't cancel. Try again."]);
});

test("the night's chat: send, nothing for blank, block-list words stopped, failed sends given back", async (t) => {
  const n = await nights(t);
  const draft = n.document.getElementById("draft");
  type(draft, "   ");
  await n.submit("say");
  assert.deepEqual(n.calls, [], "blank: nothing sent");
  type(draft, `you ${BLOCKED.always.word[0]}`);
  await n.submit("say");
  assert.deepEqual([n.calls, n.toasts], [[], [`MovieMarkey doesn't allow “${BLOCKED.always.word[0]}”. Try saying it another way.`]]);
  type(draft, "  See you at 8  ");
  await n.submit("say");
  assert.deepEqual(n.calls, [["say", "n1", "See you at 8"]]);
  assert.equal(n.ui.nightDrafts.n1, "", "the box empties once it's sent");
  tap(n.document, "#unsay");
  assert.deepEqual(n.calls.at(-1), ["unsay", "n1", "c1"]);

  const bad = await nights(t, { say: false });
  type(bad.document.getElementById("draft"), "Popcorn?");
  await bad.submit("say");
  assert.equal(bad.ui.nightDrafts.n1, "Popcorn?", "your words come back to try again");
  assert.deepEqual(bad.toasts, ["That didn't send. Try again."]);
});

test("the planner's Not now, a link to the Friends tab, and taps on anything else", async (t) => {
  const n = await nights(t);
  n.ui.nightAsk = "heat-1995";
  tap(n.document, "#ask-cancel");
  assert.equal(n.ui.nightAsk, null);
  Object.assign(n.ui, { sheet: "heat-1995", friend: "ana" });
  n.document.getElementById("go").addEventListener("click", (e) => e.preventDefault());
  tap(n.document, "#go");
  assert.deepEqual([n.ui.sheet, n.ui.friend], [null, null], "the movie closes so the tab shows");
  const before = n.draws();
  tap(n.document, "#other");
  assert.equal(n.draws(), before, "not a movie night tap");
  assert.deepEqual(n.calls, []);
});
