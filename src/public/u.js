// The public profile page's code (u.html, NOD-443). It reads the handle after # in the
// address, asks the database for that one profile, and draws it (src/public/view.js).
//
// No sign-in and no Supabase library: one plain request to the database's
// public_profile function (supabase/migrations/0014_public_profile.sql), which answers
// with only the safe fields, or null. That keeps this page small and quick on a phone.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "../shared/config.js";
import { readProfile, cleanHandle } from "../logic/friends/public-profile.js";
import { profileHtml, stateHtml, titleFor } from "./view.js";

// Asks for one profile. Returns the checked profile, null (not public), or throws (offline).
export async function fetchProfile(handle, fetcher = fetch) {
  const res = await fetcher(`${SUPABASE_URL}/rest/v1/rpc/public_profile`, {
    method: "POST",
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ handle }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return readProfile(await res.json());
}

export function handleFromHash(hash) {
  try {
    return cleanHandle(decodeURIComponent(String(hash || "").replace(/^#\/?/, "")));
  } catch {
    return "";
  }
}

export async function show(doc = document, fetcher = fetch) {
  const main = doc.getElementById("pp");
  const handle = handleFromHash(doc.defaultView?.location.hash);
  const put = (html, title) => {
    main.innerHTML = html;
    main.removeAttribute("aria-busy");
    doc.title = title;
  };
  if (!handle) {
    put(stateHtml("nohandle"), "A movie taste on MovieMarkey");
    return "nohandle";
  }
  try {
    const p = await fetchProfile(handle, fetcher);
    if (!p) {
      put(stateHtml("missing"), "Profile not found · MovieMarkey");
      return "missing";
    }
    put(profileHtml(p), titleFor(p));
    // A poster that fails to load shows its drawn card instead of a broken picture.
    for (const img of main.querySelectorAll(".pp-poster img")) {
      img.addEventListener("error", () => {
        img.parentElement.classList.add("none");
        img.remove();
      }, { once: true });
    }
    return "found";
  } catch {
    put(stateHtml("error"), "Couldn't load · MovieMarkey");
    return "error";
  }
}

// In the real page (not in a test): draw now, again when the # part changes, and on Try again.
if (typeof window !== "undefined" && document.getElementById("pp") && !window.__PP_TEST__) {
  show();
  window.addEventListener("hashchange", () => show());
  document.addEventListener("click", (ev) => {
    if (ev.target instanceof Element && ev.target.closest("[data-retry]")) {
      document.getElementById("pp").innerHTML = `<div class="pp-skel" aria-busy="true"><p class="sr">Loading this profile…</p></div>`;
      show();
    }
  });
}
