// A name that opens that person's page (views/person.js). Used wherever a director or an
// actor is named: Home's billboard, the lines under posters, Taste.
// People with fewer than 2 movies here stay plain text (logic/person.js says why).
import { esc } from "./dom.js";
import { hasPage, personHash, directorsOf } from "../logic/person.js";

function nameLink(movies, name) {
  return hasPage(movies, name) ? `<a class="pname" href="${personHash(name)}">${esc(name)}</a>` : esc(name);
}

// "Joel Coen & Ethan Coen" is two people, so two links. Anything that isn't a name
// (blank, "Unknown") comes back as the plain text it was.
export function nameLinks(movies, names) {
  const list = directorsOf({ director: names });
  return list.length ? list.map((n) => nameLink(movies, n)).join(" & ") : esc(names || "");
}
