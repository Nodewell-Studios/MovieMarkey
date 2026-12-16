// Actor and director pages (NOD-433): everything a person's page shows, worked out from
// the catalog's own cast and director names plus your lists. Pure functions, tested in
// tests/tabs/person.test.js. Nothing is stored and no AI is involved: it is all counting.
//
// A person is found by their "slug", the name as it sits in the page's address:
//   "Christopher Nolan" -> "christopher-nolan"   (#person/christopher-nolan)

// Accents off, lower case: "Penélope Cruz" and "penelope cruz" are the same person.
// (A name in plain English letters has no accents to take off, so that step is skipped.)
const PLAIN = /^[\x20-\x7e]*$/;
const norm = (s) => {
  const t = String(s || "");
  return (PLAIN.test(t) ? t : t.normalize("NFKD").replace(/[̀-ͯ]/g, "")).toLowerCase().trim();
};

// The name as an address. Only a-z, 0-9 and dashes ever come out, so it is always safe
// to put in a link, whatever the name was.
export const SLUG_CHARS = 80;
export function personSlug(name) {
  return norm(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, SLUG_CHARS);
}
export const personHash = (name) => `#person/${personSlug(name)}`;

// "Joel Coen & Ethan Coen" is two directors (the same split Search and Filters use).
// "Unknown" is what a movie gets when whoever added it left the director blank.
export const directorsOf = (m) => String(m.director || "").split(/\s*(?:&|,| and )\s*/).map((d) => d.trim()).filter((d) => d && d !== "Unknown");
const castOf = (m) => (m.cast || []).filter((c) => c && c !== "Unknown");

// Everyone in a movie list, by slug: { name, slug, directed: [movies], acted: [movies] }.
// Built once per list (thousands of names), then reused on every draw.
//
// If you do this: build it again each time a page is drawn
// Then this happens: every tap on a person's page walks ~10,000 movies, and it feels sticky.
//
// If you do this: work out the slug again for every name in every movie (it used to)
// Then this happens: ~60,000 names are cleaned up one by one the first time Home draws a
// name link, which froze an old iPhone for 0.4 s (NOD-516). Each different name (and each
// different "director" line) is now cleaned up once and remembered.
const cache = new WeakMap();
function startDirectory() {
  const bySlug = new Map();
  const byName = new Map();   // a name exactly as written -> its person (or null for a blank one)
  const splits = new Map();   // a "director" line -> the directors in it, each once
  const person = (name) => {
    let p = byName.get(name);
    if (p === undefined) {
      const slug = personSlug(name);
      p = slug ? bySlug.get(slug) : null;
      if (p === undefined) bySlug.set(slug, (p = { name, slug, directed: [], acted: [] }));
      byName.set(name, p);
    }
    return p;
  };
  return { bySlug, done: 0, add(m) {
    let ds = splits.get(m.director);
    if (ds === undefined) splits.set(m.director, (ds = [...new Set(directorsOf(m))]));
    for (const d of ds) person(d)?.directed.push(m);
    const cast = m.cast || [];
    for (let i = 0; i < cast.length; i++) {
      const c = cast[i];
      if (c && c !== "Unknown" && cast.indexOf(c) === i) person(c)?.acted.push(m); // each name once per movie
    }
  } };
}
export function peopleDirectory(movies) {
  let d = cache.get(movies);
  if (!d) cache.set(movies, (d = startDirectory()));
  for (; d.done < movies.length; d.done++) d.add(movies[d.done]);
  return d.bySlug;
}

// Is a list's directory ready?
export const peopleReady = (movies) => (cache.get(movies)?.done ?? -1) >= movies.length;

// Gets a list's directory ready a slice at a time. Call it again until it says true. The
// page does this in short steps (ui/derive.js) so the first name link never waits for all
// ~10,000 movies at once. peopleDirectory() never depends on it: it finishes what's left.
export function warmPeople(movies, slice = 2500) {
  let d = cache.get(movies);
  if (!d) cache.set(movies, (d = startDirectory()));
  for (const end = Math.min(movies.length, d.done + slice); d.done < end; d.done++) d.add(movies[d.done]);
  return d.done >= movies.length;
}

export const findPerson = (movies, slug) => peopleDirectory(movies).get(String(slug || "")) || null;

// How many movies someone has here. A name gets a link to a page once there are 2:
// with only 1, the page would show the movie you just came from and nothing else.
const MIN_FOR_PAGE = 2;
export function hasPage(movies, name) {
  const p = peopleDirectory(movies).get(personSlug(name));
  return Boolean(p) && new Set([...p.directed, ...p.acted]).size >= MIN_FOR_PAGE;
}

const newestFirst = (a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title);
const round1 = (n) => Math.round(n * 10) / 10;

// What they are: someone who directed most of their movies here is a "Director", an
// actor with one directing credit stays an "Actor", and a real mix is both.
export function roleOf(person) {
  const d = person.directed.length;
  const a = person.acted.length;
  if (d && a) return Math.min(d, a) >= 2 || d === a ? "Director and actor" : d > a ? "Director" : "Actor";
  return d ? "Director" : "Actor";
}

// Everything the page shows about one person.
//   entries   your lists: { [movieId]: { s: "watched" | "want", r, at } }
//   guessFor  (movieId) => Markey's star guess, or null
//   friends   [{ id, entries }]: only their ratings are read, never their reviews
//   movies    the whole movie list, for "Often works with" (who else is in these movies)
export function personPage(person, { entries = {}, guessFor = () => null, friends = [], movies = null } = {}) {
  const directed = new Set(person.directed.map((m) => m.id));
  const acted = new Set(person.acted.map((m) => m.id));
  const all = [...new Map([...person.directed, ...person.acted].map((m) => [m.id, m])).values()].sort(newestFirst);
  const films = all.map((m) => {
    const e = entries[m.id];
    return {
      movie: m,
      directed: directed.has(m.id),
      acted: acted.has(m.id),
      status: e?.s || "",
      rating: e?.s === "watched" && typeof e.r === "number" ? e.r : null,
      guess: e?.s === "watched" ? null : guessFor(m.id),
    };
  });

  const seen = films.filter((f) => f.status === "watched");
  const rated = seen.filter((f) => f.rating != null);
  const unseen = films.filter((f) => f.status !== "watched");
  const years = all.map((m) => m.year).filter(Boolean);

  // Genres they show up in the most, biggest first.
  const genreCount = new Map();
  for (const m of all) for (const g of m.genres || []) genreCount.set(g, (genreCount.get(g) || 0) + 1);
  const genres = [...genreCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n }));

  // Your favourite of theirs: the highest rating, and the newest watch if two tie.
  const best = rated.slice().sort((a, b) => b.rating - a.rating || (entries[b.movie.id].at || 0) - (entries[a.movie.id].at || 0))[0] || null;
  // What to watch next: something you Marked comes first, then Markey's best guess,
  // then simply the newest one.
  const next = unseen.slice().sort((a, b) => (b.status === "want") - (a.status === "want") || (b.guess ?? -1) - (a.guess ?? -1) || newestFirst(a.movie, b.movie))[0] || null;

  return {
    name: person.name,
    slug: person.slug,
    role: roleOf(person),
    films,
    total: films.length,
    directedCount: directed.size,
    actedCount: acted.size,
    seenCount: seen.length,
    markedCount: films.filter((f) => f.status === "want").length,
    leftCount: unseen.length,
    done: films.length > 0 && unseen.length === 0,
    percent: films.length ? Math.round((seen.length / films.length) * 100) : 0,
    ratedCount: rated.length,
    avg: rated.length ? round1(rated.reduce((s, f) => s + f.rating, 0) / rated.length) : null,
    minutes: seen.reduce((s, f) => s + (f.movie.runtime || 0), 0),
    firstYear: years.length ? Math.min(...years) : null,
    lastYear: years.length ? Math.max(...years) : null,
    genres,
    best,
    next,
    collaborators: movies ? collaborators(person, all) : [],
    friends: friendsOn(all, friends),
  };
}

// Who else keeps turning up in their movies (directors and main cast): at least 2
// movies together, most first.
function collaborators(person, theirMovies, max = 10) {
  const count = new Map();
  for (const m of theirMovies) {
    const here = new Map([...directorsOf(m), ...castOf(m)].map((name) => [personSlug(name), name]));
    for (const [slug, name] of here) {
      if (!slug || slug === person.slug) continue;
      if (!count.has(slug)) count.set(slug, { name, slug, n: 0 });
      count.get(slug).n += 1;
    }
  }
  return [...count.values()].filter((c) => c.n >= 2)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, max);
}

// Friends who have watched this person's movies: how many, and their average rating.
// Ratings are part of the taste friends share. Review text is never read here.
function friendsOn(theirMovies, friends) {
  return friends.map((f) => {
    const rs = theirMovies.map((m) => f.entries?.[m.id]).filter((e) => e?.s === "watched");
    const rated = rs.filter((e) => typeof e.r === "number");
    return { id: f.id, seen: rs.length, avg: rated.length ? round1(rated.reduce((s, e) => s + e.r, 0) / rated.length) : null };
  }).filter((f) => f.seen > 0).sort((a, b) => b.seen - a.seen || (b.avg ?? 0) - (a.avg ?? 0));
}

// The filmography as the page lists it.
//   role  "all" | "directed" | "acted"
//   show  "all" | "seen" | "unseen" | "marked"
//   sort  "newest" | "oldest" | "rating" (yours, highest first) | "match" (Markey's guess)
export const ROLES = ["all", "directed", "acted"];
export const SHOWS = ["all", "seen", "unseen", "marked"];
export const SORTS = ["newest", "oldest", "rating", "match"];
export function filmography(page, { role = "all", show = "all", sort = "newest" } = {}) {
  let list = page.films.filter((f) => (role === "directed" ? f.directed : role === "acted" ? f.acted : true));
  list = list.filter((f) => (show === "seen" ? f.status === "watched" : show === "unseen" ? f.status !== "watched" : show === "marked" ? f.status === "want" : true));
  const by = {
    newest: (a, b) => newestFirst(a.movie, b.movie),
    oldest: (a, b) => (a.movie.year || 9999) - (b.movie.year || 9999) || a.movie.title.localeCompare(b.movie.title),
    // Movies you haven't rated go after the ones you have.
    rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1) || newestFirst(a.movie, b.movie),
    // Markey's guess for what you haven't seen; what you have seen goes last.
    match: (a, b) => (b.guess ?? -1) - (a.guess ?? -1) || newestFirst(a.movie, b.movie),
  };
  return list.slice().sort(by[sort] || by.newest);
}

// A list split by decade, for the timeline: [{ decade: "2010s", films: [...] }], in the
// order the list already has. Movies with no year go under "Year unknown".
export function byDecade(films) {
  const groups = [];
  for (const f of films) {
    const decade = f.movie.year ? `${Math.floor(f.movie.year / 10) * 10}s` : "Year unknown";
    const last = groups[groups.length - 1];
    if (last && last.decade === decade) last.films.push(f);
    else groups.push({ decade, films: [f] });
  }
  return groups;
}

// The line under the progress ring: what is left to do, in plain words.
export function progressText(page) {
  if (!page.total) return "";
  if (page.done) return page.total === 1 ? "You've seen their one movie here." : `You've seen all ${page.total}. The whole set.`;
  if (!page.seenCount) return page.total === 1 ? "You haven't seen it yet." : `You haven't seen any of the ${page.total} yet.`;
  const left = page.leftCount;
  if (left === 1) return "One more and you've seen them all.";
  if (page.percent >= 50) return `Over halfway. ${left} to go.`;
  return `${left} to go.`;
}

// Your average for them next to your average for everything: "0.4 above your usual".
// Says nothing until the gap is worth mentioning (a quarter of a star).
export function versusUsual(avg, usual) {
  if (avg == null || usual == null) return "";
  const gap = round1(avg - usual);
  if (Math.abs(gap) < 0.25) return "Right at your usual";
  return `${Math.abs(gap).toFixed(1)} ${gap > 0 ? "above" : "below"} your usual`;
}
