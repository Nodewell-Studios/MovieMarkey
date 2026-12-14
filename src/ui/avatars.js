// Drawn profile pictures (NOD-461). Instead of uploading a photo, you pick one of these.
// Only the short name is saved, inside profiles.avatar_url as "https://moviemarkey.com/av/<name>"
// (that column only takes https addresses). The picture itself is drawn here, by the page.
//
// If you do this: let people upload their own photo instead
// Then this happens: MovieMarkey stores pictures of people's faces, which is personal data
// that isn't about movies, and it would need checking for nasty pictures. Drawn ones avoid both.
//
// If you do this: rename one of the keys below (say "reel" to "film")
// Then this happens: everyone who picked it goes back to their initial, because their
// saved address still says "reel". Add new ones; never rename old ones.

export const AV_BASE = "https://moviemarkey.com/av/";

// key: [label, background top colour, background bottom colour, drawing]
// The colours are part of each drawing (like badge art), so they stay the same in every theme.
const ART = {
  popcorn: ["Popcorn", "#e23b3b", "#8f1620",
    '<path d="M20 28h24l-3 24H23z" fill="#fff"/><path d="M26 28l1.5 24M32 28v24M38 28l-1.5 24" stroke="#e23b3b" stroke-width="3"/>' +
      '<circle cx="23" cy="25" r="5" fill="#ffe7a3"/><circle cx="31" cy="21" r="6" fill="#fff4cf"/><circle cx="40" cy="24" r="5.5" fill="#ffe7a3"/>' +
      '<circle cx="35" cy="27" r="4" fill="#fff4cf"/>'],
  clapper: ["Clapperboard", "#3a3a46", "#14141a",
    '<rect x="15" y="27" width="34" height="23" rx="2" fill="#f5f5f5"/><path d="M15 20l32-6 2 8-32 6z" fill="#f5f5f5"/>' +
      '<path d="M21 19l4 6M29 17.5l4 6M37 16l4 6" stroke="#14141a" stroke-width="3.5"/>' +
      '<path d="M19 35h26M19 41h18" stroke="#9a9aa6" stroke-width="2.5"/>'],
  reel: ["Film reel", "#f2b632", "#b06d0c",
    '<circle cx="32" cy="32" r="17" fill="#2a1a08"/><circle cx="32" cy="32" r="3" fill="#f2b632"/>' +
      '<circle cx="32" cy="22" r="4.5" fill="#f2b632"/><circle cx="32" cy="42" r="4.5" fill="#f2b632"/>' +
      '<circle cx="22" cy="32" r="4.5" fill="#f2b632"/><circle cx="42" cy="32" r="4.5" fill="#f2b632"/>'],
  ticket: ["Ticket", "#d94a8c", "#7d1d4d",
    '<path d="M14 24h36v5a3 3 0 0 0 0 6v5H14v-5a3 3 0 0 0 0-6z" fill="#ffd9ea"/>' +
      '<path d="M38 24v16" stroke="#d94a8c" stroke-width="2" stroke-dasharray="2 2.5"/>' +
      '<path d="M20 30h12M20 35h9" stroke="#d94a8c" stroke-width="2.5"/>'],
  glasses: ["3D glasses", "#2f7fd6", "#123f73",
    '<path d="M12 27h40v4l-3 11H37l-3-7h-4l-3 7H15l-3-11z" fill="#f5f5f5"/><path d="M16 31h11l-2 8h-7z" fill="#e23b3b"/><path d="M37 31h11l-2 8h-7z" fill="#35c3e8"/>'],
  camera: ["Movie camera", "#4c9a5b", "#1d4f2a",
    '<circle cx="24" cy="21" r="6" fill="#e8f5ea"/><circle cx="37" cy="21" r="6" fill="#e8f5ea"/>' +
      '<rect x="15" y="29" width="27" height="17" rx="3" fill="#e8f5ea"/><path d="M42 34l9-5v17l-9-5z" fill="#e8f5ea"/>'],
  star: ["Star", "#8a4fd6", "#3d1a73",
    '<path d="M32 13l5.6 11.6 12.7 1.7-9.3 8.8 2.3 12.6L32 41.6l-11.3 6.1 2.3-12.6-9.3-8.8 12.7-1.7z" fill="#ffd34d"/>'],
  alien: ["Alien", "#2bb3a3", "#0d5a52",
    '<ellipse cx="32" cy="33" rx="14" ry="17" fill="#b8f5a4"/>' +
      '<ellipse cx="26" cy="32" rx="4" ry="6" transform="rotate(-20 26 32)" fill="#14141a"/>' +
      '<ellipse cx="38" cy="32" rx="4" ry="6" transform="rotate(20 38 32)" fill="#14141a"/>' +
      '<path d="M28 43q4 2 8 0" stroke="#14141a" stroke-width="2" fill="none"/>'],
  ghost: ["Ghost", "#5a5f73", "#23263a",
    '<path d="M19 50V30a13 13 0 0 1 26 0v20l-4.3-3.5-4.3 3.5-4.4-3.5-4.3 3.5-4.4-3.5z" fill="#f5f5f5"/>' +
      '<circle cx="27" cy="31" r="2.8" fill="#23263a"/><circle cx="37" cy="31" r="2.8" fill="#23263a"/>' +
      '<ellipse cx="32" cy="39" rx="3" ry="3.5" fill="#23263a"/>'],
  robot: ["Robot", "#e0742c", "#7a3510",
    '<path d="M32 12v6" stroke="#fff1e0" stroke-width="3"/><circle cx="32" cy="12" r="3" fill="#ffd34d"/>' +
      '<rect x="17" y="19" width="30" height="26" rx="6" fill="#fff1e0"/><circle cx="25" cy="31" r="4" fill="#35c3e8"/>' +
      '<circle cx="39" cy="31" r="4" fill="#35c3e8"/><path d="M25 40h14" stroke="#7a3510" stroke-width="2.5"/>'],
};

export const AVATAR_KEYS = Object.keys(ART);
export const avatarLabel = (key) => ART[key]?.[0] || "";
export const avatarUrlOf = (key) => (ART[key] ? AV_BASE + key : "");

// "https://moviemarkey.com/av/popcorn" -> "popcorn"; anything else -> "".
export function presetOf(url) {
  if (typeof url !== "string" || !url.startsWith(AV_BASE)) return "";
  const key = url.slice(AV_BASE.length);
  return Object.hasOwn(ART, key) ? key : "";
}

// The drawing as an <svg>. cls carries the size classes (av, av lg).
export function avatarSvg(key, cls = "av") {
  const a = ART[key];
  if (!a) return "";
  const [, top, bottom, art] = a;
  const g = `avg-${key}`;
  return `<svg class="${cls} av-art" viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0"
    stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><circle cx="32" cy="32" r="32" fill="url(#${g})"/>${art}</svg>`;
}
