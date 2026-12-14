// 1500 -> "1,500". Written by hand for whole numbers: the browser's own toLocaleString()
// takes a long time to get going (the first calls cost an old iPhone about a tenth of a
// second while the page started and again while Home was drawn, NOD-516).
//
// If you do this: use n.toLocaleString("en-US") for a number shown on Home or at start-up
// Then this happens: same text, but the page freezes a little longer on an old phone.
export const commas = (n) => (Number.isInteger(n) ? String(n).replace(/\B(?=(\d{3})+$)/g, ",") : n.toLocaleString("en-US"));
