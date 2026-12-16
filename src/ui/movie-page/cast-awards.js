// One "Key cast" row on the movie page, with any major acting award the person won for
// this role underneath (NOD-448; the awards come from Wikidata, see ui/movie-page/awards.js).
// No award, or not looked up yet: just the name and role, never an empty line.
import { esc, ICONS } from "../dom.js";
import { awardsOf, awardText } from "../../logic/awards.js";

// c: { name, role }. wins: this movie's award list (or undefined). nameHtml: the name, already
// made safe (a link to their page when they have one).
export function castRow(c, wins, nameHtml) {
  const won = awardsOf(wins, c.name);
  const awards = won.length ? `<span class="cast-awards">${won.map((a) =>
    `<span class="cast-award" title="${esc(`${awardText(a)}${a.year ? `, ${a.year}` : ""}`)}">${ICONS.trophy}${esc(awardText(a))}</span>`).join("")}</span>` : "";
  return `<li${won.length ? ' class="won"' : ""}><span class="cast-who"><b>${nameHtml}</b>${awards}</span>${c.role ? `<span class="meta">${esc(c.role)}</span>` : ""}</li>`;
}
