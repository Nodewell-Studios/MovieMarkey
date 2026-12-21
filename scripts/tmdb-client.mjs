// The one TMDB caller the movie scripts share (movie-bot.mjs and tmdb-scores.mjs).
// Fixed host, so a script never chooses where the key is sent (no SSRF). The key is passed in
// by the script, which reads it from TMDB_TOKEN; it never goes in the repo.
//
// If you do this: TMDB says "too many requests" (429) or has a hiccup (5xx)
// Then this happens: it waits 1, 2, 4, 8, 16 seconds and tries again; after that it throws.
export const AT_ONCE = 8; // TMDB allows about 40 requests a second; 8 at a time stays well under

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeTmdb(token) {
  return async function tmdb(path, params = {}) {
    const url = new URL(`https://api.themoviedb.org/3${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, redirect: "error" });
      if (res.ok) return res.json();
      if ((res.status === 429 || res.status >= 500) && attempt < 5) { await wait(1000 * 2 ** attempt); continue; }
      throw new Error(`TMDB ${res.status} for ${path}`);
    }
  };
}
