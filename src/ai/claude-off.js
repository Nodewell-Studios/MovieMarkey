// The website's stand-in for ai/claude.js. AI is off on the website, so the real file (and the
// prompts it carries) is left out of the page by build.mjs (swapForV2). Nothing here asks anyone.
// If you want AI back: delete the swap line in build.mjs and the real claude.js is used again.
// Then this happens: the AI buttons come back (they only show when aiAvailable() is true).
const off = async () => { throw { code: "not_granted" }; };

export const aiAvailable = async () => false;
export function friendlyError() { return "Markey isn't available here."; }
export const lookUpMovie = off;
export const claudePicks = off;
export const movieDetails = off;
export const writeTasteSummary = off;
