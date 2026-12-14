// Markey's AI. It is off on the website (free to run), so nothing here asks anyone, and the
// prompts (ai/prompts.js) stay out of the page.
// If you want AI back: make these call our own server function (docs/v2-migration.md).
// Then this happens: the AI buttons come back (they only show when aiAvailable() is true).
const off = async () => { throw { code: "not_granted" }; };

export const aiAvailable = async () => false;
export function friendlyError() { return "Markey isn't available here."; }
export const lookUpMovie = off;
export const claudePicks = off;
export const movieDetails = off;
export const writeTasteSummary = off;
