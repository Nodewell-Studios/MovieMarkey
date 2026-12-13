// Where to watch, tidied for the movie page. TMDB's list (from JustWatch) repeats itself:
// "Amazon Prime Video" and "Amazon Prime Video with Ads", "Peacock Premium" and
// "Peacock Premium Plus", and add-on channels sold inside another app ("MovieSphere+
// Amazon Channel"). This file folds those together, puts the big-name services first,
// and works out where tapping each logo goes.
//
// Where a logo goes: TMDB's free list has no link per service, only one TMDB page per
// movie (which shows JustWatch's links). So a handful of services whose search page is
// a plain, public address open their own search for the title. Every other logo opens
// that TMDB page. No paid data, no scraping.

// The same service under different names -> one key.
export function serviceKey(name) {
  return String(name || "").toLowerCase()
    .replace(/\s+(standard|basic|premium)?\s*with ads$/, "")
    .replace(/^netflix basic$/, "netflix")
    .replace(/^peacock premium( plus)?$/, "peacock")
    .replace(/^paramount (plus|\+)( essential| premium)?$/, "paramount plus")
    .replace(/^paramount\+$/, "paramount plus")
    .replace(/^apple tv\+$/, "apple tv plus")
    .replace(/^hbo max$/, "max")
    .replace(/^tubi tv$/, "tubi")
    .replace(/^vudu$/, "fandango at home")
    .trim();
}
// What to call it: TMDB's name without the "with Ads" tail.
export const serviceName = (name) => String(name || "").replace(/\s+(Standard |Basic |Premium )?with Ads$/i, "").trim();

// An add-on channel sold inside another app.
export const isChannel = (name) => /\bchannels?$/i.test(String(name || "").trim()) && !/^the roku channel$/i.test(String(name || "").trim());

// The services most people have or know. They show first; the rest go under "View more".
const POPULAR = new Set([
  "netflix", "amazon prime video", "disney plus", "max", "hulu", "peacock", "paramount plus", "apple tv plus",
  "tubi", "pluto tv", "the roku channel", "amazon video", "apple tv", "apple tv store", "google play movies",
  "youtube", "fandango at home", "starz", "mgm plus", "amc+", "crunchyroll",
]);
export const isPopular = (name) => POPULAR.has(serviceKey(name)) && !isChannel(name);

// Services with a public search address: the title goes in, their results come out.
const SEARCH = {
  "netflix": (q) => `https://www.netflix.com/search?q=${q}`,
  "amazon prime video": (q) => `https://www.amazon.com/s?k=${q}&i=instant-video`,
  "amazon video": (q) => `https://www.amazon.com/s?k=${q}&i=instant-video`,
  "apple tv": (q) => `https://tv.apple.com/search?term=${q}`,
  "apple tv store": (q) => `https://tv.apple.com/search?term=${q}`,
  "apple tv plus": (q) => `https://tv.apple.com/search?term=${q}`,
  "google play movies": (q) => `https://play.google.com/store/search?q=${q}&c=movies`,
  "youtube": (q) => `https://www.youtube.com/results?search_query=${q}`,
};

// Where one logo goes. `fallback` is TMDB's watch page for the movie (or JustWatch).
export function serviceLink(name, movie, fallback) {
  const search = SEARCH[serviceKey(name)];
  if (!search || !movie?.title) return fallback;
  const words = serviceKey(name) === "youtube" ? `${movie.title}${movie.year ? ` ${movie.year}` : ""} movie` : movie.title;
  return search(encodeURIComponent(words));
}
export const opensSearch = (name) => Boolean(SEARCH[serviceKey(name)]);

// { stream, free, buy } -> each group split into `top` (shown) and `more` (under View more).
// A service shows once, in the first group it's in (Stream, then Free, then Rent or buy).
// A group with no popular service still shows its first one, so no group looks empty.
export const WATCH_GROUPS = [["stream", "Stream"], ["free", "Free"], ["buy", "Rent or buy"]];
export function tidyWatch(w) {
  const seen = new Set();
  const groups = [];
  for (const [kind, label] of WATCH_GROUPS) {
    const list = [];
    for (const p of w?.[kind] || []) {
      const key = serviceKey(p.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push({ ...p, name: serviceName(p.name) || p.name });
    }
    if (!list.length) continue;
    let top = list.filter((p) => isPopular(p.name));
    if (!top.length) top = [list[0]];
    groups.push({ kind, label, top, more: list.filter((p) => !top.includes(p)) });
  }
  return groups;
}
