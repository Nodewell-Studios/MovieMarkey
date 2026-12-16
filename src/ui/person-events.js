// The taps on an actor's or director's page (ui/views/person.js), and getting to one.
//   opening   any link to "#person/<name>" opens the page (ui/app/app.js reads the address);
//             a name on an open movie closes the movie first (ui/movie-page/sheet-events.js)
//   on it     Back, the Directed / Acted in switch, the Seen / Not seen chips, the sort
//             chips, "Mark the ones you haven't seen" and Share
// What you pick on the page (filters, sort) is screen state only: nothing is saved.
import { PERSON_START, MARK_ALL_MAX, pageFor } from "./views/person.js";
import { ROLES, SHOWS, SORTS, SLUG_CHARS } from "../logic/person.js";

// Called by app.js when the address changes. Turns "#person/christopher-nolan" into the
// page's state; a different person starts with the filters cleared.
export function openPerson(ui, slug) {
  const clean = String(slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, SLUG_CHARS);
  if (ui.person?.slug !== clean) ui.person = { ...PERSON_START, slug: clean };
}

// "Mark the ones you haven't seen".
function markAll({ store, ui, toast, getCtx, set }) {
  const page = pageFor(getCtx(), ui.person.slug);
  const ids = page ? page.films.filter((f) => !f.status).map((f) => f.movie.id) : [];
  if (!ids.length || ids.length > MARK_ALL_MAX) return;
  // More than one: the first tap only asks, so a slip of the thumb can't fill your list.
  if (ids.length > 1 && !ui.person.markAsk) {
    set({ markAsk: true });
    return;
  }
  const done = ids.filter((id) => store.setStatus(id, "want")).length;
  set({});
  toast(done ? `Marked ${done} ${done === 1 ? "movie" : "movies"} from ${page.name}` : "Couldn't Mark them. Try again.");
}

// Share: phones get the share sheet (Messages, Snapchat, ...). Elsewhere: copy it.
async function sharePerson({ ui, toast, getCtx }) {
  const page = pageFor(getCtx(), ui.person.slug);
  if (!page) return;
  const url = `${window.location.origin}${window.location.pathname}#person/${page.slug}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: page.name, text: `${page.name} on MovieMarkey`, url });
      return;
    }
    catch (e) { if (e?.name === "AbortError") return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied");
  }
  catch { toast("Couldn't copy the link. Try again."); }
}

export function bindPerson({ store, ui, render, toast, getCtx }) {
  const set = (patch) => {
    ui.person = { ...PERSON_START, ...ui.person, markAsk: false, ...patch };
    render();
  };

  document.addEventListener("click", async (ev) => {
    if (ui.tab !== "person") return;
    const t = ev.target.closest?.("[data-pp]");
    // A tap anywhere else takes back the "Tap again to Mark all" question.
    if (!t) {
      if (ui.person?.markAsk) set({});
      return;
    }
    const d = t.dataset;

    if (d.pp === "back") {
      // Back to wherever you tapped the name. Opened straight from a link: there's no
      // "before", so go Home.
      if ((ui.routed || 0) > 1) window.history.back();
      else window.location.hash = "#home";
      return;
    }
    if (d.pp === "role" && ROLES.includes(d.v)) {
      set({ role: d.v });
      return;
    }
    // Tapping the chip that's already on goes back to All.
    if (d.pp === "show" && SHOWS.includes(d.v)) {
      set({ show: ui.person.show === d.v ? "all" : d.v });
      return;
    }
    if (d.pp === "sort" && SORTS.includes(d.v)) {
      set({ sort: d.v });
      return;
    }
    if (d.pp === "reset") {
      set({ role: "all", show: "all" });
      return;
    }

    if (d.pp === "mark-all") {
      markAll({ store, ui, toast, getCtx, set });
      return;
    }
    if (d.pp === "share") await sharePerson({ ui, toast, getCtx });
  });
}
