// Forms and typing outside a screen's own file: a reply under a sent movie, recommending a
// movie to one friend, Search's box (redrawn once you pause), Find by name, typing in the
// profile editor, the Search sort, and a name typed into Filters.
//
// If you do this: redraw the page on every letter typed into a text box
// Then this happens: the cursor jumps and fast typing stutters. Search waits for a pause;
// the profile editor only updates its counters.
import { wordProblem } from "../logic/words.js";
import { peopleIndex } from "../logic/filter.js";
import { RESET_ADD } from "./actions.js";

export function bindTyping({ store, ui, render, toast, getCtx }) {
  const $ = (s) => document.querySelector(s);
  document.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const form = ev.target;
    // Movie notes: reply under a sent movie.
    if (form.dataset.form === "reply") {
      const rec = form.dataset.rec;
      const box = form.querySelector("input");
      const words = (box?.value || "").trim();
      if (!words || form.dataset.busy) return;
      const bad = wordProblem(words);
      if (bad) {
        toast(bad);
        return;
      }
      form.dataset.busy = "1";
      const ok = await store.sendReply(rec, words);
      delete form.dataset.busy;
      if (ok) {
        delete ui.drafts[`reply:${rec}`];
        if (box) box.value = "";
      }
      else toast("That didn't send. Try again.");
      render();
    }
    if (form.dataset.form === "send") {
      // One friend's Recommend box in a movie's Friends section (sheet.js friendsBlock).
      const { id, to } = form.dataset;
      if (!getCtx().rel.friends.includes(to)) {
        toast("You can only send to friends");
        return;
      }
      if (ui.recTo?.sending) return;
      const note = $("#send-note")?.value || "";
      const badNote = wordProblem(note);
      if (badNote) {
        toast(badNote);
        return;
      }
      ui.recTo = { id, to, sending: true };
      render();
      const ok = await store.sendRec(to, id, note);
      if (ok) {
        ui.recSent = { ...ui.recSent, [id]: [...(ui.recSent?.[id] || []), to] };
        ui.recTo = null;
      } else ui.recTo = { id, to, sending: false };
      toast(ok ? `Recommended to ${getCtx().nameOf(to)}` : "That didn't send. Try again.");
      render();
    }
  });

  // Find by name (NOD-465): asks the database once you stop typing for a moment, and only
  // keeps the answer if the box still says the same thing when it comes back.
  //
  // If you do this: ask on every letter with no pause
  // Then this happens: typing "samantha" sends 8 questions, and a slow early answer
  // ("sam") can land last and replace the right one.
  let findTimer = null;
  const findSoon = (value) => {
    clearTimeout(findTimer);
    const q = value.trim();
    if (q.length < 3 || !store.canBlock?.()) {
      ui.peopleFound = null;
      return;
    }
    findTimer = setTimeout(async () => {
      const r = await store.findPeople(q);
      if (ui.peopleQ.trim() !== q) return;
      ui.peopleFound = { q, people: r.people };
      render();
    }, 300);
  };

  let qTimer = null;
  document.addEventListener("input", (ev) => {
    const t = ev.target;
    // Search redraws once you pause (about a tenth of a second), not on every letter:
    // fast typing stays smooth, and the box itself always shows what you typed.
    if (t.id === "q") {
      ui.q = t.value;
      ui.add = RESET_ADD();
      clearTimeout(qTimer);
      qTimer = setTimeout(render, ui.q ? 90 : 0);
    }
    if (t.id === "people-q") {
      ui.peopleQ = t.value;
      render();
      findSoon(t.value);
    }
    if (t.dataset.draft) ui.drafts[t.dataset.draft] = t.value;
    // Customize: typing updates the draft without redrawing (so the cursor stays put).
    if (ui.profileEdit && t.id === "pe-tagline") {
      ui.profileEdit.tagline = t.value;
      const n = document.getElementById("pe-tagline-count");
      if (n) n.textContent = String(t.value.length);
    }
    if (ui.profileEdit && t.id === "pe-bio") {
      ui.profileEdit.bio = t.value;
      const n = document.getElementById("pe-bio-count");
      if (n) n.textContent = String(t.value.length);
    }
    if (ui.profileEdit && t.id === "pe-favq") {
      ui.profileEdit.favQuery = t.value;
      render();
    }
  });
  document.addEventListener("change", (ev) => {
    if (ev.target.id === "search-sort") {
      ui.searchSort = ev.target.value;
      render();
    }
    if (ev.target.id === "person-input") {
      // Only names that exist in the movie list can be added.
      const typed = ev.target.value.trim().toLowerCase();
      const hit = peopleIndex(getCtx().movies).find((p) => p.name.toLowerCase() === typed);
      if (hit && !ui.filters.people.includes(hit.name)) ui.filters = { ...ui.filters, people: [...ui.filters.people, hit.name] };
      if (hit) {
        ev.target.value = "";
        render();
      }
    }
  });
}
