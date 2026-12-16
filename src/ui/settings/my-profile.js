// Saving your display name and picture (NOD-461). The rest of "Edit your profile"
// (line, about, favourite four...) is saved by "pe-save" in ui/events.js; this file
// adds the name and picture, which live in the profiles table instead of your movies.
import { validProfileLook } from "../../logic/friends/profile-look.js";
import { wordProblem, WORDS_MSG } from "../../logic/words.js";

export function bindMyProfile({ store, ui, render, toast, profiles }) {
  // Pick a picture: only the draft changes until Save.
  document.addEventListener("click", (ev) => {
    const t = ev.target.closest?.("[data-mp-pic]");
    if (!t || !ui.profileEdit) return;
    ui.profileEdit.pic = t.dataset.mpPic;
    render();
  });
  // Typing the name: kept in the draft, no redraw (that would move your cursor).
  document.addEventListener("input", (ev) => {
    if (ev.target.id === "pe-name" && ui.profileEdit) {
      ui.profileEdit.name = ev.target.value;
      const big = document.querySelector(".mp-head .av.initial");
      if (big) big.textContent = (ev.target.value.trim().charAt(0) || "?").toUpperCase();
    }
  });
  // The sign-in photo is asked for once, the first time the editor opens.
  let photoAsked = false;
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest?.('[data-action="profile-edit"]') || photoAsked || !store.canEditProfile()) return;
    photoAsked = true;
    store.signInPhoto().then((url) => {
      if (url && ui.profileEdit) {
        ui.profileEdit.photo = url;
        render();
      }
    });
  });

  // Save. This listens in the capture phase, so it runs BEFORE ui/events.js.
  //
  // If you do this: drop the `true` at the end (listen in the normal, bubble phase)
  // Then this happens: ui/events.js saves first and closes the editor (ui.profileEdit = null),
  // so the name and picture you picked are gone before this reads them.
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest?.('[data-action="pe-save"]')) return;
    const d = ui.profileEdit;
    if (!d || (d.name === undefined && d.pic === undefined) || !store.canEditProfile()) return;
    const now = profiles.get(store.state.meId) || {};
    const want = { name: d.name ?? now.name ?? "", avatarUrl: d.pic ?? now.avatarUrl ?? "" };
    if (!validProfileLook(want)) {
      ev.stopPropagation(); // keep the editor open so the name can be fixed
      toast("Your display name can't be empty.");
      return;
    }
    // Only a name being changed is checked, so an old name never blocks a new picture.
    const bad = d.name !== undefined && wordProblem(want.name, true);
    if (bad) {
      ev.stopPropagation(); // keep the editor open so the name can be fixed
      toast(bad);
      return;
    }
    store.saveProfile(want).then((r) => {
      if (r.ok) {
        profiles.set(store.state.meId, { ...now, id: store.state.meId, ...r.profile });
        render();
      }
      else toast(r.code === "words" ? WORDS_MSG : "Couldn't save your name and picture. Try again.");
    });
  }, true);
}
