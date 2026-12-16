// Small list helpers for the Friends tab: the order friends are listed in, when a friend
// was last active, which lines of Lately to show, and the order of a friend's movies.
// Nothing here is saved: it only re-arranges what is already on the page.

// When a friend last marked or rated something (ms), or 0 if never.
export function lastActive(entries) {
  let latest = 0;
  for (const e of Object.values(entries || {})) if (e?.at > latest) latest = e.at;
  return latest;
}

// Your friends, in the order you picked.
//   "match"   best taste match first (friends with no match yet go last)
//   "name"    A to Z
//   "active"  whoever did something most recently first
// nameOf(id) gives a friend's name.
export function sortFriends(friends, how, nameOf = (id) => id) {
  const list = [...friends];
  const byName = (a, b) => String(nameOf(a.id)).localeCompare(String(nameOf(b.id)), undefined, { sensitivity: "base" });
  if (how === "name") return list.sort(byName);
  if (how === "active") return list.sort((a, b) => lastActive(b.entries) - lastActive(a.entries) || byName(a, b));
  return list.sort((a, b) => (b.match?.score ?? -1) - (a.match?.score ?? -1) || (b.match?.shared || 0) - (a.match?.shared || 0) || byName(a, b));
}

// The id of your best taste match, when there is a real winner: at least two friends
// have a match score and one is ahead of the rest. Otherwise "".
export function bestMatch(friends) {
  const scored = friends.filter((f) => typeof f.match?.score === "number").sort((a, b) => b.match.score - a.match.score);
  if (scored.length < 2 || scored[0].match.score === scored[1].match.score) return "";
  return scored[0].id;
}

// Lately, narrowed to one kind of news.
//   "all" everything · "ratings" rated or watched · "reviews" reviews · "marked" added to a list
export const FEED_KINDS = [["all", "All"], ["ratings", "Ratings"], ["reviews", "Reviews"], ["marked", "Marked"]];
export function feedOfKind(events, kind) {
  if (kind === "ratings") return events.filter((e) => e.kind === "rated" || e.kind === "watched");
  if (kind === "reviews") return events.filter((e) => e.kind === "reviewed");
  if (kind === "marked") return events.filter((e) => e.kind === "marked");
  return events;
}

// A friend's watched movies: newest first (how they arrive), or their highest rated first.
export function sortTheirMovies(rows, how) {
  if (how !== "top") return rows;
  return [...rows].sort((a, b) => (b.rating || 0) - (a.rating || 0) || (b.at || 0) - (a.at || 0));
}

// A long review cut down to a line or two for the Lately list.
export function snippet(text, max = 140) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max * 0.6 ? cut.lastIndexOf(" ") : max).replace(/[.,;:!?\s]+$/, "")}…`;
}
