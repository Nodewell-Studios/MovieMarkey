// One place for the TMDB call the server functions share.
// Fixed host and paths only: the page never chooses the URL (no SSRF).
// Secrets: TMDB_TOKEN.
export async function tmdb(path: string, params: Record<string, string>) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${Deno.env.get("TMDB_TOKEN")}` }, redirect: "error" });
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  return res.json();
}
