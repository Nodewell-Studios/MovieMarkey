// MovieMarkey's service worker: lets the installed app open with no internet.
// build.mjs swaps in a new VERSION every time the page changes, so the browser sees a new
// worker and throws the old saved copies away. The page is always fetched fresh first;
// the saved copy is only used when the internet is gone.
//
// If you do this: serve the saved page first ("cache first") instead of the network
// Then this happens: people keep getting an old MovieMarkey, even after a new one is published.
//
// If you do this: cache requests to Supabase (sign-in, your movies)
// Then this happens: you'd see stale or someone else's data. Only the page, its icons,
// fonts and TMDB posters are kept here. Your movies are kept by store/offline.js.
const VERSION = "__VERSION__";
const PAGE = `mm-page-${VERSION}`;     // the page and its icons: replaced with each version
const POSTERS = "mm-posters";          // posters you've seen: kept across versions
const FONTS = "mm-fonts";
const MAX_POSTERS = 200;               // oldest go first, so it can't fill the phone
// The code and the movie file, named by fingerprints (build.mjs stamps this list). A new
// version has new names, so they are safe to keep and use straight from the phone.
const ASSETS = __ASSETS__;
const KEPT = "mm-assets";              // the fingerprinted files: kept across versions while still used
const START = ["./", "manifest.webmanifest", "favicon.svg", "icon-192.png", "icon-512.png"];
// How long the page may take before the saved copy is shown instead (an old iPhone on a
// weak signal used to sit on a white screen for as long as the network took).
const PATIENCE = 3000;
const SKIP = /\/(catalog\.json|roku\/)/; // big files only the Roku app uses

self.addEventListener("install", (ev) => {
  ev.waitUntil(Promise.all([
    caches.open(PAGE).then((c) => c.addAll(START)),
    // The code now; the movie file is kept the first time it's used (signed in), so a visitor
    // who only sees the sign-in screen doesn't download ~450 KB of movies in the background.
    caches.open(KEPT).then(async (c) => { for (const a of ASSETS) if (a.endsWith(".js") && !(await c.match(a))) await c.add(a); }),
  ]).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith("mm-page-") && n !== PAGE).map((n) => caches.delete(n))))
      // Fingerprinted files this version doesn't use any more: an old version's code and movies.
      .then(() => caches.open(KEPT))
      .then(async (c) => { const want = new Set(ASSETS.map((a) => new URL(a, self.registration.scope).href)); for (const k of await c.keys()) if (!want.has(k.url)) await c.delete(k); })
      .then(() => self.clients.claim()),
  );
});

async function trim(cache, max) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

// Network first; keep a copy; use the copy when the network fails, or when it takes longer
// than PATIENCE and a copy exists (the network answer still updates the copy for next time).
//
// If you do this: wait for the network with no time limit
// Then this happens: on a weak signal the app shows a white screen for 10+ seconds even
// though a perfectly good copy is sitting on the phone.
// done(): called once the network answer is saved (or failed), so the worker stays awake for it.
async function fresh(req, key, done = () => {}) {
  const cache = await caches.open(PAGE);
  const net = fetch(req).then(async (res) => { if (res.ok) await cache.put(key || req, res.clone()); return res; });
  net.then(done, done);
  const slow = new Promise((resolve) => setTimeout(resolve, PATIENCE, "slow"));
  try {
    const first = await Promise.race([net, slow]);
    if (first !== "slow") return first;
    const saved = await cache.match(key || req);
    return saved || (await net);
  } catch (e) {
    const saved = await cache.match(key || req);
    if (saved) return saved;
    throw e;
  }
}

// Saved copy first (posters and fonts never change at the same address).
async function kept(req, name, max) {
  const cache = await caches.open(name);
  const saved = await cache.match(req);
  if (saved) return saved;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") {
    await cache.put(req, res.clone());
    if (max) trim(cache, max);
  }
  return res;
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (SKIP.test(url.pathname)) return;
    // Every page address (with ?friend=, #tabs...) is the same one-page app: keep it as "./".
    if (req.mode === "navigate" && !/\.html$/.test(url.pathname)) {
      // waitUntil has to be called right away, not after an await, or browsers refuse it.
      let done;
      ev.waitUntil(new Promise((r) => { done = r; }));
      ev.respondWith(fresh(req, "./", done));
      return;
    }
    if (url.pathname.includes("/assets/")) { ev.respondWith(kept(req, KEPT)); return; }
    // The site's own fonts (site/fonts/). If a font file is ever changed, give it a new name.
    if (url.pathname.includes("/fonts/")) { ev.respondWith(kept(req, FONTS)); return; }
    ev.respondWith(fresh(req));
    return;
  }
  if (url.hostname === "image.tmdb.org") { ev.respondWith(kept(req, POSTERS, MAX_POSTERS)); return; }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") { ev.respondWith(kept(req, FONTS)); return; }
  // Anything else (Supabase, TMDB's API, YouTube) goes straight to the internet, untouched.
});

// ---- phone pop-ups (NOD-467) ---------------------------------------------------------
// The push function (supabase/functions/push) sends { title, body, url, tag }. The words
// are shown as plain text by the phone itself, never as part of a page.
//
// If you do this: take out the showNotification call
// Then this happens: Chrome shows its own "This site has been updated in the background"
// instead, and Safari may stop delivering pop-ups to the site at all.
self.addEventListener("push", (ev) => {
  let msg = {};
  try { msg = ev.data ? ev.data.json() : {}; } catch { msg = { body: ev.data ? ev.data.text() : "" }; }
  const url = typeof msg.url === "string" && msg.url.startsWith("/#") ? msg.url : "/";
  ev.waitUntil(self.registration.showNotification(String(msg.title || "MovieMarkey").slice(0, 80), {
    body: String(msg.body || "Something new from a friend").slice(0, 240),
    icon: "icon-192.png",
    badge: "icon-maskable-192.png",
    tag: typeof msg.tag === "string" ? msg.tag.slice(0, 200) : undefined,
    data: { url },
  }));
});

// Tapping a pop-up: bring an open MovieMarkey tab to the front on the right page, or open one.
self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  const target = new URL(ev.notification.data?.url || "/", self.registration.scope).href;
  ev.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const tab = open.find((c) => new URL(c.url).origin === self.location.origin);
    if (tab) { await tab.focus(); if ("navigate" in tab) await tab.navigate(target).catch(() => {}); return; }
    await self.clients.openWindow(target);
  })());
});
