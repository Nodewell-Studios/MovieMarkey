// Cast awards: the big acting awards a cast member won FOR THIS MOVIE.
// The facts come from Wikidata (free, no key): the film is found by its TMDB number,
// then every "award received" whose "for work" is that film. Only wins, only the
// major acting awards below, and only for names in the movie's key cast.
// Nothing here touches the page or the internet: src/ui/movie-page/awards.js does the asking.

const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";

// The SPARQL question for one movie. tmdbId must be a whole number (it goes into the query).
export function awardsQuery(tmdbId) {
  const n = Number(tmdbId);
  if (!Number.isInteger(n) || n <= 0) return null;
  return `SELECT ?personLabel ?awardLabel ?date WHERE {
  ?film wdt:P4947 "${n}" .
  ?st pq:P1686 ?film ; ps:P166 ?award .
  ?person p:P166 ?st .
  OPTIONAL { ?st pq:P585 ?date }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;
}

export const awardsUrl = (tmdbId) => {
  const q = awardsQuery(tmdbId);
  return q ? `${WIKIDATA_SPARQL}?format=json&query=${encodeURIComponent(q)}` : null;
};

// Which awards count, and how to say them short. Each rule takes Wikidata's English
// award name and gives back { award, category }, or nothing when it isn't one of ours.
// TV awards and ensemble ("cast") awards never count: they aren't for this one role.
const TV = /television|series|miniseries|tv\b/i;
const NAME_CHARS = 80; // the longest cast name kept from Wikidata
const RULES = [
  [/^Academy Award for (Best (?:Supporting )?(?:Actor|Actress))$/i, "Oscar", (m) => m[1]],
  [/^Golden Globe Award for (Best (?:Supporting )?(?:Actor|Actress))(?:\s*[–-]\s*Motion Picture)?(?:\s*(Drama|Musical or Comedy))?/i, "Golden Globe",
    (m) => (m[2] ? `${m[1]} – ${m[2]}` : m[1])],
  [/^BAFTA Award for Best (Actor|Actress) in a (Leading|Supporting) Role$/i, "BAFTA",
    (m) => `Best ${m[2].toLowerCase() === "supporting" ? "Supporting " : ""}${cap(m[1])}`],
  [/(?:Screen Actors Guild|Actor) Award for Outstanding Performance by an? (Male|Female) Actor in a (Leading|Supporting) Role/i, "SAG",
    (m) => `Best ${m[2].toLowerCase() === "supporting" ? "Supporting " : ""}${m[1].toLowerCase() === "male" ? "Actor" : "Actress"}`],
  [/Cannes.*\b(Actor|Actress)\b|\bBest (Actor|Actress) Award \(Cannes/i, "Cannes", (m) => `Best ${cap(m[1] || m[2])}`],
];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

// "Academy Award for Best Supporting Actor" -> { award: "Oscar", category: "Best Supporting Actor" }
export function majorAward(label) {
  const name = String(label || "").trim();
  if (!name || TV.test(name)) return null;
  for (const [re, award, say] of RULES) {
    const m = name.match(re);
    if (m) return { award, category: say(m) };
  }
  return null;
}

// Names written the same way whatever the accents, dots or capitals:
// "Penélope Cruz" and "Penelope Cruz" are the same person.
export const nameKey = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// The awards we show, in page order: Oscars first.
export const AWARDS = RULES.map((r) => r[1]);

// Wikidata's answer -> a tidy list: [{ name, award, category, year }], wins only, no repeats.
// Anything odd in the answer is skipped, never shown.
export function parseAwards(json) {
  const rows = json?.results?.bindings;
  if (!Array.isArray(rows)) return [];
  const out = [];
  const seen = new Set();
  for (const r of rows) {
    const name = r?.personLabel?.value;
    const found = majorAward(r?.awardLabel?.value);
    if (typeof name !== "string" || !name || /^Q\d+$/.test(name) || !found) continue;
    const y = Number(String(r?.date?.value || "").slice(0, 4));
    const year = Number.isInteger(y) && y > 1900 && y < 2200 ? y : null;
    const key = `${nameKey(name)}|${found.award}|${found.category}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name: name.slice(0, NAME_CHARS), award: found.award, category: found.category, year });
  }
  return out.sort((a, b) => AWARDS.indexOf(a.award) - AWARDS.indexOf(b.award));
}

// The awards one cast member won, matched by name. [] when none.
export const awardsOf = (list, castName) => {
  const k = nameKey(castName);
  return k ? (list || []).filter((a) => nameKey(a.name) === k) : [];
};

// What the page writes: "Oscar · Best Supporting Actor".
export const awardText = (a) => `${a.award} · ${a.category}`;
