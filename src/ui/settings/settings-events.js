// Taps and changes inside the settings sidebar (ui/settings/settings.js).
import { GENRES } from "../../logic/catalog.js";
import { peopleIndex, excludeMore } from "../../logic/filter.js";
import { getPrefs, setPrefs, motionOff } from "./prefs.js";
import { play } from "../sound.js";
import { auth } from "../../store/auth.js";
import { clearRecent } from "../recent-searches.js";
import { forgetBell } from "../bell.js";
import { bindThemePicker } from "./theme-picker.js";
import { forgetCopy } from "../../store/offline.js";
import { forgetPush } from "./push.js";

// What the typed text matches: a genre, a person, or a movie ("Title (Year)" or just the title).
function matchExclude(text, movies) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const genre = GENRES.find((g) => g.toLowerCase() === t);
  if (genre) return { kind: "genres", value: genre };
  const person = peopleIndex(movies).find((p) => p.name.toLowerCase() === t);
  if (person) return { kind: "people", value: person.name };
  const movie = movies.find((m) => `${m.title} (${m.year || "?"})`.toLowerCase() === t) || movies.find((m) => m.title.toLowerCase() === t);
  if (movie) return { kind: "movies", value: movie.id };
  return null;
}

// The TV app: link a TV by the code it shows, or unlink every TV.
function tvActions({ ui, render }) {
  return {
    "tv-link": async () => {
      const code = (document.querySelector("#tv-code")?.value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      ui.tvCode = code;
      if (code.length !== 6) {
        Object.assign(ui, { tvMsg: "The code on your TV is 6 letters and numbers.", tvErr: true });
        return render();
      }
      Object.assign(ui, { tvBusy: true, tvMsg: "", tvErr: false });
      render();
      try {
        await auth.tv("claim", { code });
        Object.assign(ui, { tvCode: "", tvMsg: "Linked! Your TV will show your movies in a few seconds.", tvErr: false });
        play("mark");
      } catch (e) {
        Object.assign(ui, { tvMsg: e.message, tvErr: true });
      }
      ui.tvBusy = false;
      render();
    },
    "tv-unlink": async () => {
      try {
        await auth.tv("unlink");
        Object.assign(ui, { tvMsg: "Every TV is unlinked. They'll show a new code next time they open.", tvErr: false });
      } catch (e) {
        Object.assign(ui, { tvMsg: e.message, tvErr: true });
      }
      render();
    },
  };
}

// Your data as a file (the same thing "Copy my data" copies), made in the browser:
// nothing is sent anywhere.
async function exportFile({ store, toast }) {
  try {
    const json = JSON.stringify(await store.exportMine(), null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "moviemarkey-my-data.json" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("Saved to your downloads as moviemarkey-my-data.json");
  } catch { toast("Couldn't make the file. Use Copy my data instead."); }
}

function makeActions({ store, ui, render, toast }) {
  return {
    // "Edit my taste starter": the same as ui/events.js's, which never sees taps inside this sidebar.
    "starter-open": () => {
      const cur = store.state.me.starter || {};
      Object.assign(ui, { starter: { love: [...(cur.love || [])], skip: [...(cur.skip || [])], era: cur.era || "any" }, sheet: null, settings: false });
      render();
    },
    "tutorial-open": () => {
      // Markey's tutorial again (ui/tutorial.js)
      Object.assign(ui, { tutorialAsk: true, settings: false, sheet: null });
      render();
    },
    // ---- website only ----
    // Recent searches live in this browser, not your account, so leaving forgets them:
    // the next person to sign in on this device shouldn't see what you searched.
    // forgetCopy: the offline copy of your movies. forgetPush: this device stops getting your pop-ups.
    "sign-out": () => {
      clearRecent();
      forgetBell();
      forgetCopy();
      return forgetPush(store).then(() => auth.signOut());
    },
    "delete-account": async () => {
      ui.confirmDelete = false;
      try {
        await auth.deleteAccount();
        clearRecent();
        forgetBell();
        forgetCopy();
        location.reload();
      }
      catch (e) {
        // Last sign-in too long ago (NOD-487): offer "Sign in again" in the same box.
        if (e?.code === "sign_in_again") Object.assign(ui, { confirmDelete: true, deleteAgain: "ask" });
        else toast("Your account wasn't deleted. Try again.");
        render();
      }
    },
    // Sign out, sign back in, land on "Delete your account?" again (ui/app/app.js reads the flag).
    "delete-sign-in": () => {
      auth.deleteAgain();
      clearRecent();
      forgetBell();
      forgetCopy();
      return forgetPush(store).then(() => auth.signOut());
    },
    ...tvActions({ ui, render }),
    "export-file": () => exportFile({ store, toast }),
    // Hear how loud the sounds are without having to mark a movie.
    "sound-test": () => play("mark"),
    // Recent searches are kept in this browser only: forget them here.
    "recent-clear": () => {
      clearRecent();
      toast("Recent searches forgotten");
      render();
    },

    "delete-ask": () => {
      ui.confirmDelete = true;
      render();
    },
    "delete-cancel": () => {
      ui.confirmDelete = false;
      ui.deleteAgain = "";
      render();
    },
  };
}

function onSettingTap(ev, { store, render, toast, actions, patchSettings, patchExclude, ui }) {
  const t = ev.target.closest("[data-unexclude],[data-maxrating],[data-visibility],[data-starttab],[data-textpick],[data-set-jump],[data-unblock],[data-action]");
  if (!t || !t.closest(".side")) return;
  const d = t.dataset;
  if (d.unexclude !== undefined) {
    const list = store.state.me.settings.exclude[d.unexclude];
    if (Array.isArray(list)) patchExclude({ [d.unexclude]: list.filter((x) => x !== d.v) });
  } else if (d.maxrating !== undefined) {
    patchSettings({ maxRating: d.maxrating });
  } else if (d.setJump !== undefined) {
    jumpTo(d.setJump, ui);
    return;
  } else if (d.starttab !== undefined) {
    setPrefs({ startTab: d.starttab });
    render();
  } else if (d.textpick !== undefined) {
    setPrefs({ textSize: d.textpick }); // prefs.js puts data-textsize on the page; base.css grows it
    render();
  } else if (d.unblock !== undefined) {
    store.unblock(d.unblock).then((ok) => {
      toast(ok ? "Unblocked" : "Couldn't unblock right now. Try again.");
      render();
    });
  } else if (d.visibility !== undefined) {
    patchSettings({ profileVisibility: d.visibility === "everyone" ? "everyone" : "friends" });
  } else if (Object.hasOwn(actions, d.action)) {
    actions[d.action]();
    return;
  } else return;
  play("click");
}

function excludeTyped(el, { store, ui, render, toast, getCtx, patchExclude }) {
  const hit = matchExclude(el.value, getCtx().allMovies);
  ui.excludeMiss = hit ? "" : el.value.trim();
  if (hit) {
    const { list, error } = excludeMore(store.state.me.settings.exclude[hit.kind], hit.kind, hit.value);
    if (error) toast(error);
    else if (list && patchExclude({ [hit.kind]: list })) toast("Excluded");
    el.value = "";
  }
  render();
}

function onSettingChange(ev, deps) {
  const { store, ui, render, patchSettings } = deps;
  const el = ev.target;
  switch (el.id) {
    case "set-muted":
      setPrefs({ muted: el.checked });
      render();
      play("click");
      break;
    case "set-volume":
      setPrefs({ volume: Number(el.value) / 100 });
      render();
      play("mark");
      break;
    case "set-motion":
      setPrefs({ reduceMotion: el.checked });
      render();
      play("click");
      break;
    case "set-billboard":
      setPrefs({ billboardAuto: el.checked });
      render();
      play("click");
      break;
    case "set-hover":
      setPrefs({ hoverPreview: el.checked });
      render();
      play("click");
      break;
    case "set-tips":
      setPrefs(el.checked ? { tips: true, tipsSeen: {} } : { tips: false });
      render();
      play("click");
      break; // on again = every tip shows again
    case "set-keys":
      setPrefs({ shortcuts: el.checked });
      render();
      play("click");
      break;
    // Turning "remember" off also forgets the order it kept.
    case "set-sort":
      setPrefs(el.checked ? { rememberSort: true, sorts: { watched: ui.sorts?.watched, want: ui.sorts?.want } } : { rememberSort: false, sorts: {} });
      render();
      play("click");
      break;
    case "set-unrated":
      patchSettings({ hideUnrated: el.checked });
      break;
    case "set-insearch":
      patchSettings({ excludeInSearch: el.checked });
      break;
    case "set-findable":
      patchSettings({ findable: el.checked });
      play("click");
      break;
    case "exclude-input":
      excludeTyped(el, deps);
      break;
    default: {
      // Notifications: one switch per kind of bell line (logic/friends/inbox.js BELL_GROUPS).
      const g = el.id.startsWith("set-bell-") ? el.id.slice(9) : "";
      if (g) {
        const off = store.state.me.settings.bellOff.filter((x) => x !== g);
        patchSettings({ bellOff: el.checked ? off : [...off, g] });
        play("click");
      }
      break;
    }
  }
}

// The Exclude box's suggestions are filled in as you type, the best 40 matches only.
//
// If you do this: put every genre, person and movie in the list up front
// Then this happens: Settings draws about 25,000 hidden suggestions every time you flip
// any switch, and gets slow to open and close, worst on phones.
function suggest(input, movies) {
  const list = document.querySelector("#exclude-list");
  if (!list) return;
  const t = input.value.trim().toLowerCase();
  if (t.length < 2) {
    list.replaceChildren();
    return;
  }
  const out = [];
  const add = (value, kind) => {
    if (out.length < 40 && value.toLowerCase().includes(t)) out.push([value, kind]);
  };
  for (const g of GENRES) add(g, "Genre");
  for (const p of peopleIndex(movies)) {
    if (out.length >= 40) break;
    add(p.name, "Actor or director");
  }
  for (const m of movies) {
    if (out.length >= 40) break;
    add(`${m.title} (${m.year || "?"})`, "Movie");
  }
  list.replaceChildren(...out.map(([value, kind]) => Object.assign(document.createElement("option"), { value, textContent: kind })));
}

// The section list: a tap scrolls the panel to that section. While you scroll, the
// section at the top is the one lit up in the list.
//
// If you do this: make the section list plain links (href="#set-sound")
// Then this happens: the address changes to #set-sound, which isn't a tab, so the page
// behind Settings jumps back to Home.
function jumpTo(id, ui) {
  const panel = document.querySelector("#settings-panel");
  const sec = /^[a-z]+$/.test(id) && document.getElementById(`set-${id}`);
  if (!panel || !sec) return;
  const nav = panel.querySelector(".set-nav");
  const phoneNav = nav && getComputedStyle(nav).position === "sticky" && nav.offsetWidth > panel.clientWidth * 0.8 ? nav.offsetHeight : 0;
  // land below the sticky title bar
  const top = sec.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop - phoneNav - (panel.querySelector(".set-top")?.offsetHeight || 0) - 16;
  panel.scrollTo?.({ top, behavior: motionOff() ? "auto" : "smooth" });
  light(id, ui);
  sec.querySelector("h3")?.focus?.({ preventScroll: true });
}
function light(id, ui) {
  ui.setSection = id; // so a redraw (flipping a switch) keeps the same section lit
  for (const b of document.querySelectorAll("#settings-panel [data-set-jump]")) {
    if (b.dataset.setJump === id) {
      b.setAttribute("aria-current", "true");
      // Phones: slide the chip row so the lit chip is in view. (scrollIntoView would also
      // stop the panel's own smooth scroll halfway, so the row is moved by hand.)
      const nav = b.parentElement;
      if (nav.scrollWidth > nav.clientWidth) {
        if (b.offsetLeft < nav.scrollLeft) nav.scrollLeft = b.offsetLeft - 14;
        else if (b.offsetLeft + b.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = b.offsetLeft + b.offsetWidth - nav.clientWidth + 14;
      }
    } else b.removeAttribute("aria-current");
  }
}
function onPanelScroll(ev, ui) {
  const panel = ev.target;
  if (!(panel instanceof Element) || panel.id !== "settings-panel") return;
  const edge = panel.getBoundingClientRect().top + (panel.querySelector(".set-top")?.offsetHeight
    || 0) + (panel.querySelector(".set-nav")?.offsetWidth > panel.clientWidth * 0.8 ? panel.querySelector(".set-nav").offsetHeight : 0) + 48;
  let on = null;
  for (const sec of panel.querySelectorAll(".set-sec")) if (sec.getBoundingClientRect().top <= edge) on = sec.id.slice(4);
  if (panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 4) on = panel.querySelector(".set-sec:last-of-type")?.id.slice(4) || on;
  const cur = panel.querySelector("[data-set-jump][aria-current]")?.dataset.setJump;
  if (on && on !== cur) light(on, ui);
}

export function bindSettingsEvents({ store, ui, render, toast, getCtx, did }) {
  const patchSettings = (patch) => did(store.patchMe({ settings: { ...store.state.me.settings, ...patch } }));
  const patchExclude = (patch) => patchSettings({ exclude: { ...store.state.me.settings.exclude, ...patch } });
  const actions = makeActions({ store, ui, render, toast });
  const deps = { store, ui, render, toast, getCtx, actions, patchSettings, patchExclude };

  // Enter in the TV code box links the TV.
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && ev.target instanceof Element && ev.target.id === "tv-code") {
      ev.preventDefault();
      actions["tv-link"]();
    }
  });
  document.addEventListener("click", (ev) => onSettingTap(ev, deps));
  document.addEventListener("change", (ev) => onSettingChange(ev, deps));

  // The volume label follows the slider while dragging.
  document.addEventListener("input", (ev) => {
    if (ev.target.id === "exclude-input") {
      suggest(ev.target, getCtx().allMovies);
      return;
    }
    if (ev.target.id !== "set-volume") return;
    const label = ev.target.nextElementSibling;
    if (label) label.textContent = `${ev.target.value}%`;
    setPrefs({ volume: Number(ev.target.value) / 100 });
  });
  document.addEventListener("scroll", (ev) => onPanelScroll(ev, ui), true);

  bindThemePicker({ toast });

  return { prefs: getPrefs };
}
