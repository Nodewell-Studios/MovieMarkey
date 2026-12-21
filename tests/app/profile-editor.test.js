// "Edit your profile": your display name and picture (src/ui/settings/my-profile.js). They live in the
// profiles table, so they're saved here, BEFORE ui/events.js saves the rest and closes the editor.
import test from "node:test";
import assert from "node:assert/strict";
import { WORDS_MSG } from "../../src/logic/words.js";
import { useBrowser, tap, type } from "../helpers/browser.js";
import { pause } from "../wait.js";

const PIC = "https://moviemarkey.com/av/popcorn";
const PHOTO = "https://lh3.googleusercontent.com/a/sam-photo";

async function editor(t, { canEdit = true, answer = { ok: true, profile: { name: "Sam", avatarUrl: PIC } }, photo = PHOTO } = {}) {
  const { window, document } = useBrowser(t, { html: `<button data-action="profile-edit">Edit</button>
    <div class="mp-head"><span class="av initial">T</span></div><input id="pe-name">
    <button data-mp-pic="${PIC}">Popcorn</button><button data-action="pe-save">Save</button>` });
  const { bindMyProfile } = await import("../../src/ui/settings/my-profile.js");
  const saved = [], toasts = [];
  let draws = 0, asked = 0;
  const store = {
    state: { meId: "me" },
    canEditProfile: () => canEdit,
    signInPhoto: async () => { asked++; return photo; },
    saveProfile: async (want) => { saved.push(want); return answer; },
  };
  const profiles = new Map([["me", { id: "me", name: "Titus", avatarUrl: "" }]]);
  const ui = { profileEdit: {} };
  bindMyProfile({ store, ui, render: () => draws++, toast: (m) => toasts.push(m), profiles });
  // What ui/events.js would do after: close the editor. Hearing the click proves Save wasn't stopped.
  let closed = 0;
  document.addEventListener("click", (ev) => { if (ev.target.closest('[data-action="pe-save"]')) closed++; });
  const settle = () => pause(0);
  return { window, document, ui, saved, toasts, profiles, settle, draws: () => draws, asked: () => asked, closed: () => closed };
}

test("picking a picture and typing a name change only the draft; the big letter follows the name", async (t) => {
  const { document, ui, draws } = await editor(t);
  tap(document, "[data-mp-pic]");
  assert.equal(ui.profileEdit.pic, PIC);
  assert.equal(draws(), 1);
  type(document.querySelector("#pe-name"), "  sam");
  assert.equal(ui.profileEdit.name, "  sam");
  assert.equal(document.querySelector(".av.initial").textContent, "S");
  type(document.querySelector("#pe-name"), "");
  assert.equal(document.querySelector(".av.initial").textContent, "?");
  assert.equal(draws(), 1, "typing never redraws: the cursor stays put");
});

test("Save sends the new name and picture, then the editor closes as usual", async (t) => {
  const { document, ui, saved, profiles, settle, closed } = await editor(t);
  tap(document, "[data-mp-pic]");
  type(document.querySelector("#pe-name"), "Sam");
  tap(document, '[data-action="pe-save"]');
  await settle();
  assert.deepEqual(saved, [{ name: "Sam", avatarUrl: PIC }]);
  assert.deepEqual(profiles.get("me"), { id: "me", name: "Sam", avatarUrl: PIC });
  assert.equal(closed(), 1);
  assert.ok(ui.profileEdit, "this file never closes it itself");
});

test("only a new picture: the old name is kept and never checked again", async (t) => {
  const { document, saved, settle } = await editor(t);
  tap(document, "[data-mp-pic]");
  tap(document, '[data-action="pe-save"]');
  await settle();
  assert.deepEqual(saved, [{ name: "Titus", avatarUrl: PIC }]);
});

test("an empty or blocked name keeps the editor open with the reason", async (t) => {
  const { document, saved, toasts, closed } = await editor(t);
  type(document.querySelector("#pe-name"), "   ");
  tap(document, '[data-action="pe-save"]');
  assert.deepEqual(toasts, ["Your display name can't be empty."]);
  type(document.querySelector("#pe-name"), "shit");
  tap(document, '[data-action="pe-save"]');
  assert.equal(toasts[1], "MovieMarkey doesn't allow “shit”. Try saying it another way.");
  assert.deepEqual(saved, []);
  assert.equal(closed(), 0, "the editor stays open so the name can be fixed");
});

test("nothing changed, or no right to edit: Save leaves the name and picture alone", async (t) => {
  const quiet = await editor(t);
  tap(quiet.document, '[data-action="pe-save"]');
  assert.deepEqual(quiet.saved, []);
  const readOnly = await editor(t, { canEdit: false });
  type(readOnly.document.querySelector("#pe-name"), "Sam");
  tap(readOnly.document, '[data-action="pe-save"]');
  assert.deepEqual(readOnly.saved, []);
});

test("a save the server refuses says why", async (t) => {
  const words = await editor(t, { answer: { ok: false, code: "words" } });
  type(words.document.querySelector("#pe-name"), "Sam");
  tap(words.document, '[data-action="pe-save"]');
  await words.settle();
  assert.deepEqual(words.toasts, [WORDS_MSG]);
  const down = await editor(t, { answer: { ok: false } });
  type(down.document.querySelector("#pe-name"), "Sam");
  tap(down.document, '[data-action="pe-save"]');
  await down.settle();
  assert.deepEqual(down.toasts, ["Couldn't save your name and picture. Try again."]);
  assert.equal(down.profiles.get("me").name, "Titus");
});

test("the sign-in photo is offered once, the first time the editor opens", async (t) => {
  const { document, ui, asked, settle } = await editor(t);
  tap(document, '[data-action="profile-edit"]');
  await settle();
  assert.equal(ui.profileEdit.photo, PHOTO);
  tap(document, '[data-action="profile-edit"]');
  assert.equal(asked(), 1);
  const none = await editor(t, { photo: null });
  none.ui.profileEdit = {};
  tap(none.document, '[data-action="profile-edit"]');
  await none.settle();
  assert.equal(none.ui.profileEdit.photo, undefined, "no photo from sign-in: nothing offered");
  const off = await editor(t, { canEdit: false });
  tap(off.document, '[data-action="profile-edit"]');
  assert.equal(off.asked(), 0);
  off.ui.profileEdit = null;
  tap(off.document, "[data-mp-pic]");
  type(off.document.querySelector("#pe-name"), "x"); // editor closed: ignored
});
