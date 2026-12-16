// Customize your Taste page: a short line, a few paragraphs about you, your favourite four,
// an accent colour and which sections friends see. Edits a draft; nothing saves until Save.
// draft: { tagline, bio, favs: [ids], hide: [sections], accent, favQuery }
import { esc, ICONS, avatar } from "../dom.js";
import { AVATAR_KEYS, avatarUrlOf, avatarLabel, presetOf } from "../avatars.js";
import { NAME_MAX } from "../../logic/friends/profile-look.js";
import { ACCENTS, BIO_MAX, PROFILE_SECTIONS } from "../../logic/validate.js";
import { ACCENT_COLOURS, sectionLabel } from "../views/profile.js";
import { LIMITS } from "../../logic/limits.js";

const PICKS_SHOWN = 24;

// Your watched movies to pick favourites from: best rated first, filtered by what you type.
function favouriteChoices(ctx, draft) {
  const q = (draft.favQuery || "").trim().toLowerCase();
  return Object.entries(ctx.state.me.entries)
    .filter(([id, e]) => e?.s === "watched" && ctx.byId.has(id) && !draft.favs.includes(id))
    .map(([id, e]) => ({ m: ctx.byId.get(id), r: e.r ?? 0, at: e.at || 0 }))
    .filter((x) => !q || x.m.title.toLowerCase().includes(q))
    .sort((a, b) => b.r - a.r || b.at - a.at)
    .slice(0, PICKS_SHOWN);
}

export function profileEditView(ctx, draft) {
  const choices = favouriteChoices(ctx, draft);
  const favs = draft.favs.map((id) => ctx.byId.get(id)).filter(Boolean);
  return `<div class="sheet-bg" data-action="close"></div>
  <div class="sheet pe" role="dialog" aria-modal="true" aria-labelledby="pe-title" style="--accent:${ACCENT_COLOURS[draft.accent]}">
    <button class="x" data-action="close" aria-label="Close">${ICONS.close}</button>
    <h2 id="pe-title">Edit your profile</h2>
    <p class="sub">Friends see this. Your name and picture also show to people you're linked to by a request.</p>
    ${nameAndPicture(ctx, draft)}

    <label class="h3" for="pe-tagline">Your line</label>
    <input id="pe-tagline" maxlength="${LIMITS.tagline.max}" data-cap="tagline" value="${esc(draft.tagline)}" placeholder="e.g. Horror at night, cartoons in the morning">
    <p class="meta"><span id="pe-tagline-count">${draft.tagline.length}</span> / ${LIMITS.tagline.max}</p>

    <label class="h3" for="pe-bio">About your taste</label>
    <textarea id="pe-bio" rows="6" maxlength="${BIO_MAX}" data-cap="bio"
      placeholder="What do you love in a movie? What do you always skip? Leave a blank line between paragraphs.">${esc(draft.bio)}</textarea>
    <p class="meta"><span id="pe-bio-count">${draft.bio.length}</span> / ${BIO_MAX}</p>

    <h3>Accent colour</h3>
    <div class="swatches">${ACCENTS.map((a) => `<button class="swatch${draft.accent === a ? " on" : ""}" data-action="pe-accent" data-id="${a}"
      style="--c:${ACCENT_COLOURS[a]}" aria-label="${a}" aria-pressed="${draft.accent === a}"></button>`).join("")}</div>

    <h3>Favourite four</h3>
    ${favs.length ? `<ol class="fav-picked">${favs.map((m, i) => `<li><span>${esc(m.title)} <span class="meta">${esc(m.year || "")}</span></span>
      <span class="btns tight">${i ? `<button class="btn xs" data-action="pe-fav-up" data-id="${esc(m.id)}" aria-label="Move ${esc(m.title)} up">↑</button>` : ""}
      <button class="btn xs" data-action="pe-fav-remove" data-id="${esc(m.id)}" aria-label="Remove ${esc(m.title)}">Remove</button></span></li>`).join("")}</ol>
      ${favs.length > 1 ? `<p class="meta">They show on your page in this order. Tap ↑ to move one up.</p>` : ""}`
      : `<p class="sub">Pick up to four from the movies you've watched.</p>`}
    ${favs.length < 4 ? `<input id="pe-favq" value="${esc(draft.favQuery || "")}" placeholder="Find one of your watched movies" aria-label="Find one of your watched movies">
      ${choices.length ? `<ul class="pick-list">${choices.map(({ m, r }) => `<li>
        <button class="pick-row" data-action="pe-fav-add" data-id="${esc(m.id)}"><span>${esc(m.title)} <span class="meta">${esc(m.year || "")}</span></span>
          <span class="meta">${r ? `${r}★` : ""} Add</span></button></li>`).join("")}</ul>`
        : `<p class="meta">${Object.values(ctx.state.me.entries).some((e) => e?.s === "watched") ? "No watched movie matches that." : "Mark some movies Watched first."}</p>`}` : ""}

    <h3>What your page shows</h3>
    <p class="meta">Tap to hide or show a section.</p>
    <div class="gpick">${PROFILE_SECTIONS.map((s) => {
      const on = !draft.hide.includes(s);
      return `<button class="chip${on ? " on" : ""}" data-action="pe-section" data-id="${s}" aria-pressed="${on}">${on ? "✓ " : ""}${esc(sectionLabel(s))}</button>`;
    }).join("")}</div>

    <div class="btns"><button class="btn pri" data-action="pe-save">Save</button>
      <button class="btn" data-action="close">Cancel</button></div>
  </div>`;
}

// Your display name and picture (NOD-461), website only. draft.name / draft.pic stay
// undefined until you touch them, so Save only sends them when they changed.
// draft.photo is the photo from your sign-in account, if it has one (ui/settings/my-profile.js).
function nameAndPicture(ctx, draft) {
  if (!ctx.store.canEditProfile?.()) return "";
  const mine = ctx.profileOf(ctx.state.meId);
  const name = draft.name ?? (ctx.nameOf(ctx.state.meId) === "Someone" ? "" : mine.name);
  const pic = draft.pic ?? mine.avatarUrl;
  const photo = draft.photo || (!presetOf(mine.avatarUrl) && mine.avatarUrl) || "";
  const choice = (url, label, inner) => `<button class="mp-pic${pic === url ? " on" : ""}" data-mp-pic="${esc(url)}" aria-pressed="${pic === url}"
    aria-label="${esc(label)}" title="${esc(label)}">${inner}</button>`;
  return `<div class="mp-head">${avatar({ name: name || "?", avatarUrl: pic }, true)}
      <div class="mp-name"><label class="h3" for="pe-name">Display name</label>
      <input id="pe-name" maxlength="${NAME_MAX}" data-cap="displayName" value="${esc(name)}" placeholder="What friends call you" autocomplete="nickname"></div></div>
    <h3>Profile picture</h3>
    <div class="mp-pics" role="group" aria-label="Profile picture">
      ${choice("", "Just my initial", avatar({ name: name || "?", avatarUrl: "" }))}
      ${photo ? choice(photo, "My sign-in photo", avatar({ name, avatarUrl: photo })) : ""}
      ${AVATAR_KEYS.map((k) => choice(avatarUrlOf(k), avatarLabel(k), avatar({ name, avatarUrl: avatarUrlOf(k) }))).join("")}
    </div>`;
}
