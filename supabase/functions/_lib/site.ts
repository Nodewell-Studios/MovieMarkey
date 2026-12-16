// Which website addresses may call the server functions from a browser.
// MovieMarkey lives at moviemarkey.com. The old github.io address is gone from the list:
// nothing is published there any more, and leaving it would trust whatever is put there next.
//
// If you do this: remove an address from this list
// Then this happens: the site opened at that address can't load movie info or link a TV
// (the browser blocks the answer; it shows up as a "CORS" error in the console).
const extra = Deno.env.get("SITE_URL");
export const SITES = [
  "https://moviemarkey.com",
  "https://www.moviemarkey.com",
  ...(extra ? [extra.replace(/\/+$/, "")] : []),
];
export const SITE = SITES[0];

// A browser accepts only ONE address in this header, so answer with the caller's own
// address when it is on the list, and with the main address otherwise.
export function withSite(req: Request, res: Response): Response {
  const from = req.headers.get("origin") ?? "";
  res.headers.set("Access-Control-Allow-Origin", SITES.includes(from) ? from : SITE);
  res.headers.append("Vary", "Origin");
  return res;
}
