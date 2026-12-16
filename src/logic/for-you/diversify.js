// For You's last step: turning the ranked list into a row with some variety (logic/for-you/recommend.js
// ranks; this picks). Used by Home, the tutorial, the TV app and the lab.
// Picks `limit` from a ranked list, skipping ahead when the same director, lead actor or main
// genre would repeat too much. Each repeat costs a little, so a much better pick still wins.
// One film of a series per row (NOD-529): a movie in the same series as a pick already made
// is skipped while anything else is left (see sameSeries).
export function diversify(ranked, limit, { director = 0.35, genre = 0.12, lead = 0.35 } = {}) {
  const pool = ranked.slice();
  const picked = [];
  const dirCount = new Map();
  const genreCount = new Map();
  const leadCount = new Map();
  const leadOf = (m) => (m.cast || [])[0];
  while (picked.length < limit && pool.length) {
    let best = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < Math.min(pool.length, 40); i++) {
      const m = pool[i].movie;
      const s = (pool[i].rank ?? pool[i].score) - director * (dirCount.get(m.director) || 0)
        - genre * (genreCount.get(m.genres[0]) || 0) - lead * (leadCount.get(leadOf(m)) || 0)
        - (picked.some((r) => sameSeries(r.movie, m)) ? SERIES_SINK : 0);
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    }
    const [r] = pool.splice(best, 1);
    picked.push(r);
    dirCount.set(r.movie.director, (dirCount.get(r.movie.director) || 0) + 1);
    genreCount.set(r.movie.genres[0], (genreCount.get(r.movie.genres[0]) || 0) + 1);
    if (leadOf(r.movie)) leadCount.set(leadOf(r.movie), (leadCount.get(leadOf(r.movie)) || 0) + 1);
  }
  return picked;
}

// Far more than any guess differs, so a second film of a series only gets in when nothing
// else is left in the 40 looked at.
const SERIES_SINK = 100;

// Two movies are in the same series when (the design panel's rule, NOD-512):
//   their titles have the same root ("Toy Story 2" and "Toy Story", "Dune: Part Two" and
//   "Dune"), or
//   2 of their top 3 actors are the same, with the same main genre, at most 12 years apart.
//     That spots "Harry Potter and the Prisoner of Azkaban" and "... the Half-Blood Prince",
//     whose titles have no numbers.
// It only ever compares two movies directly, so a director's usual actors can't chain a
// whole career into one "series".
// If you do this: count ONE shared actor as a series
// Then this happens: every Tom Hanks movie blocks every other, and a Hanks fan's row empties.
export function sameSeries(a, b) {
  if (a === b) return false;
  const ra = titleRoot(a.title);
  if (ra && ra === titleRoot(b.title)) return true;
  if (a.genres[0] !== b.genres[0] || Math.abs((a.year || 0) - (b.year || 0)) > 12) return false;
  const top = (a.cast || []).slice(0, 3);
  let shared = 0;
  for (const c of (b.cast || []).slice(0, 3)) if (top.includes(c)) shared += 1;
  return shared >= 2;
}

// "The Dark Knight Rises" -> "dark knight rises", "Toy Story 3" -> "toy story",
// "Dune: Part Two" -> "dune", "Rocky IV" -> "rocky". Remembered per title.
const roots = new Map();
export function titleRoot(title) {
  if (typeof title !== "string") return "";
  let root = roots.get(title);
  if (root === undefined) {
    root = title.toLowerCase().split(":")[0]
      .replace(/\s+(part\s+)?([0-9]+|[ivx]+|one|two|three|four|five)$/, "")
      .replace(/^the\s+/, "").replace(/[^a-z0-9 ]/g, "").trim();
    roots.set(title, root);
  }
  return root;
}
