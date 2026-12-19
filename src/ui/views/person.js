// An actor's or director's page (NOD-433): #person/christopher-nolan
// Opens when you tap a name: on a movie, on Home's billboard, in Search, on Taste.
//   the top        their name, what they do, how many of their movies you've seen (the ring),
//                  your average for them, and a button to Mark the ones you haven't seen
//   the spotlight  what to watch next of theirs, and your favourite so far
//   the movies     everything of theirs in MovieMarkey, by decade, with filters
//   the people     who they keep working with (each opens that person's page)
//   your friends   which friends have watched the most of them
// The counting is logic/person.js; the taps are ui/person-events.js.
// There's no photo: MovieMarkey's movie list has names only, so the top is built from
// their posters instead.
import { esc, avatar, poster, posterUrl, starText, genreColour, ICONS, emptyState, oopsPage } from "../dom.js";
import { card, fit, runtimeText } from "../shelves.js";
import { findPerson, personPage, filmography, byDecade, progressText, versusUsual, roleOf, peopleDirectory, personHash } from "../../logic/person.js";
import { LIMITS } from "../../logic/limits.js";

// "Mark the ones you haven't seen" is offered up to this many. Past it, one tap would bury
// your Marked list under one person (Clint Eastwood has 56 movies here).
export const MARK_ALL_MAX = LIMITS.markAll.max;

export const PERSON_START = { role: "all", show: "all", sort: "newest", markAsk: false };

// "Christopher Nolan" -> "CN". One-word names ("Zendaya") give one letter.
const initials = (name) => {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] || "?";
  return (words.length > 1 ? first + words[words.length - 1][0] : first).toUpperCase();
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The page for a slug nobody has: a mistyped or old link.
function notFound() {
  return oopsPage({ cls: "pp-none", title: "Nobody here by that name", text: "MovieMarkey doesn't have any movies for this person. The link may be old or mistyped.",
    actions: `<a class="btn pri" href="#search">Search for someone</a><a class="btn" href="#home">Go to Home</a>` });
}

// The ring: how much of their work you've seen. Drawn as two circles; the gold one is
// cut to the right length with a dash.
function ring(page) {
  const r = 52;
  const round = 2 * Math.PI * r;
  const part = page.total ? page.seenCount / page.total : 0;
  return `<div class="pp-ring${page.done ? " done" : ""}" role="img" aria-label="You've seen ${page.seenCount} of ${page.total}">
    <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${r}"/><circle class="on" cx="60" cy="60" r="${r}"
      stroke-dasharray="${(round * part).toFixed(1)} ${round.toFixed(1)}"/></svg>
    <div class="pp-ring-in" aria-hidden="true"><b>${page.seenCount}<i>/${page.total}</i></b><span>seen</span></div>
  </div>`;
}

// The wall behind the top: their posters, newest first. v1 has drawn posters, so its
// tiles are the movies' genre colours instead.
function wall(page) {
  const tiles = page.films.slice(0, WALL).map((f) => {
    const src = posterUrl(f.movie.id, "w342");
    const g = f.movie.genres || [];
    return `<i style="--a:${genreColour(g[0])};--b:${genreColour(g[1] || g[0])}">${src ? `<img src="${src}" alt="" loading="lazy" decoding="async">` : ""}</i>`;
  });
  return `<div class="pp-wall" aria-hidden="true"><div class="pp-wall-in">${tiles.join("")}</div></div>`;
}

const WALL = 10; // posters in the wall behind the name
const NO_AVG = `<b class="none">★ –</b><span>Rate one to see it</span>`;

function top(ctx, page, st) {
  const g = page.genres;
  const span = page.firstYear ? (page.firstYear === page.lastYear ? String(page.firstYear) : `${page.firstYear} to ${page.lastYear}`) : "";
  const size = page.name.length > 22 ? "s" : page.name.length > 13 ? "m" : "";
  const vs = versusUsual(page.avg, ctx.taste.ratedCount >= 5 ? ctx.taste.avg : null);
  const toMark = page.films.filter((f) => !f.status).length;
  const markWords = st.markAsk ? `Tap again to Mark all ${toMark}`
    : page.markedCount ? `Mark the other ${toMark}`
    : toMark === 1 ? "Mark the one you haven't seen" : `Mark the ${toMark} you haven't seen`;
  return `<section class="pp-hero" aria-labelledby="pp-name" style="--a:${genreColour(g[0]?.name)};--b:${genreColour(g[1]?.name || g[0]?.name)}">
    ${wall(page)}
    <div class="pp-in">
      <button class="pp-back" data-pp="back">${ICONS.left}<span>Back</span></button>
      <div class="pp-id">
        <span class="pp-mono" aria-hidden="true">${esc(initials(page.name))}</span>
        <div>
          <p class="eyebrow">${esc(page.role)}</p>
          <h1 id="pp-name" class="hero-t pp-name ${size}">${esc(page.name)}</h1>
          <p class="hero-meta"><span>${[plural(page.total, "movie") + " on MovieMarkey", span, g.slice(0, 3).map((x) => x.name).join(", ")].filter(Boolean).map(esc).join(" · ")}</span></p>
        </div>
      </div>
      <div class="pp-score">
        ${ring(page)}
        <div class="pp-facts">
          <p class="pp-line">${esc(progressText(page))}</p>
          <dl>
            <div><dt>Your average</dt><dd>${page.avg != null ? `<b>★ ${page.avg.toFixed(1)}</b>${vs ? `<span>${esc(vs)}</span>` : ""}` : NO_AVG}</dd></div>
            <div><dt>Time with them</dt><dd><b>${page.minutes ? esc(runtimeText(page.minutes)) : "0h"}</b><span>${esc(plural(page.seenCount, "movie"))} watched</span></dd></div>
            <div><dt>Marked</dt><dd><b>${page.markedCount}</b><span>waiting on your list</span></dd></div>
          </dl>
        </div>
      </div>
      <div class="hero-btns pp-btns">
        ${toMark && toMark <= MARK_ALL_MAX ? `<button class="btn big pri"
          data-pp="mark-all">${ICONS.plus}<span>${markWords}</span></button>`
          : page.done ? `<span class="btn big pri done">${ICONS.check}<span>Seen them all</span></span>`
          : !toMark ? `<span class="btn big pri done">${ICONS.check}<span>All on your lists</span></span>`
          : `<p class="meta pp-cap">${LIMITS.markAll.says}</p>`}
        <button class="btn big glass" data-pp="share">${ICONS.send}<span>Share</span></button>
      </div>
    </div>
  </section>`;
}

// One movie, big: used for "Watch next" and "Your favourite of theirs".
function feature(ctx, f, { label, line }) {
  const m = f.movie;
  return `<article class="pp-feat" style="--a:${genreColour(m.genres?.[0])}">
    ${poster(m, { size: "md", badge: ctx.badge(m.id) })}
    <div class="pp-feat-txt">
      <p class="eyebrow">${esc(label)}</p>
      <h2>${esc(m.title)}</h2>
      <p class="meta">${[m.year, runtimeText(m.runtime), (m.genres || []).slice(0, 2).join(", ")].filter(Boolean).map(esc).join(" · ")}</p>
      <p class="pp-feat-line">${line}</p>
      <div class="btns">
        ${f.status === "" ? `<button class="btn sm see-through" data-status="want" data-id="${esc(m.id)}">${ICONS.plus}<span>Mark it</span></button>` : ""}
        <button class="btn sm" data-open="${esc(m.id)}">${ICONS.info}<span>More info</span></button>
      </div>
    </div>
  </article>`;
}

function spotlight(ctx, page) {
  const parts = [];
  if (page.next) {
    const f = page.next;
    const line = f.status === "want" ? `It's already on your Marked list${f.guess != null ? `, and Markey thinks you'd give it ${fit(f.guess)}` : ""}.`
      : f.guess != null ? `Markey thinks you'd give it ${fit(f.guess)}. The best guess of everything of theirs you haven't seen.`
      : "The newest of theirs you haven't seen.";
    parts.push(feature(ctx, f, { label: page.seenCount ? "Watch next" : "Start here", line }));
  }
  if (page.best) {
    const f = page.best;
    parts.push(feature(ctx, f, { label: "Your favourite of theirs",
      line: `You gave it <b class="gold">${esc(starText(f.rating))}</b>${page.ratedCount > 1 ? `, your highest of the ${page.ratedCount} you've rated` : ""}.` }));
  }
  if (!parts.length) return "";
  return `<section class="pp-spot${parts.length === 1 ? " one" : ""}" aria-label="Highlights">${parts.join("")}</section>`;
}

const ROLE_WORD = { all: "All", directed: "Directed", acted: "Acted in" };
const SHOW_WORD = { all: "All", seen: "Seen", unseen: "Not seen", marked: "Marked" };
const SORT_WORD = { newest: "Newest", oldest: "Oldest", rating: "Your rating", match: "Best match" };

function movies(ctx, page, st) {
  const list = filmography(page, st);
  const both = page.directedCount > 0 && page.actedCount > 0;
  const caption = (f) => {
    const year = `<span>${esc(f.movie.year || "")}</span>`;
    const lead = f.rating != null ? `<b class="fit">★ ${f.rating.toFixed(1).replace(".0", "")}</b>` : f.guess != null && st.sort === "match" ? fit(f.guess) : "";
    const job = both && st.role === "all" ? ` <span class="pp-job">${f.directed && f.acted ? "Directed, acted" : f.directed ? "Directed" : "Acted"}</span>` : "";
    return `${lead}${year}${job}`;
  };
  const grid = (films) => `<div class="grid cards">${films.map((f) => card(ctx, f.movie, caption(f), { quick: "mark", badge: ctx.badge(f.movie.id) })).join("")}</div>`;
  const counts = {
    all: page.total, seen: page.seenCount, unseen: page.leftCount, marked: page.markedCount,
  };
  const shows = ["all", "seen", "unseen", "marked"].filter((k) => k === "all" || k === st.show || counts[k] > 0);
  const sorts = ["newest", "oldest", ...(page.ratedCount ? ["rating"] : []), ...(page.films.some((f) => f.guess != null) ? ["match"] : [])];
  const timeline = st.sort === "newest" || st.sort === "oldest";
  const body = !list.length
    ? emptyState({ small: true, title: "Nothing fits those choices", actions: `<button class="btn sm pri" data-pp="reset">Show all ${page.total}</button>` })
    : timeline && list.length > 8
      ? byDecade(list).map((d) => `<div class="pp-decade"><h3><span>${esc(d.decade)}</span><i>${d.films.length}</i></h3>${grid(d.films)}</div>`).join("")
      : grid(list);
  return `<section class="sec pp-movies" aria-labelledby="pp-movies-h">
    <div class="sec-h"><h2 id="pp-movies-h">Movies <span class="h-n">${list.length === page.total ? page.total : `${list.length} of ${page.total}`}</span></h2></div>
    <div class="pp-tools">
      ${both ? `<div class="seg small" role="tablist" aria-label="Their job on the movie">${["all", "directed", "acted"].map((k) =>
        `<button role="tab" aria-selected="${st.role === k}" data-pp="role"
          data-v="${k}">${ROLE_WORD[k]}<b>${k === "all" ? page.total : k === "directed" ? page.directedCount : page.actedCount}</b></button>`).join("")}</div>` : ""}
      <div class="pp-chips" role="group" aria-label="Show">${shows.map((k) =>
        `<button class="chip${st.show === k ? " on" : ""}" aria-pressed="${st.show === k}" data-pp="show" data-v="${k}">${SHOW_WORD[k]}${k === "all" ? "" : ` ${counts[k]}`}</button>`).join("")}</div>
      <div class="pp-chips pp-sort" role="group" aria-label="Sort by"><span class="meta">Sort</span>${sorts.map((k) =>
        `<button class="chip${st.sort === k ? " on" : ""}" aria-pressed="${st.sort === k}" data-pp="sort" data-v="${k}">${SORT_WORD[k]}</button>`).join("")}</div>
    </div>
    ${body}
  </section>`;
}

// Who they keep working with. Each one opens that person's own page.
function company(ctx, page) {
  if (!page.collaborators.length) return "";
  const dir = peopleDirectory(ctx.movies);
  return `<section class="sec pp-company" aria-labelledby="pp-company-h">
    <div class="sec-h"><h2 id="pp-company-h">Often works with</h2></div>
    <ul class="pp-people">${page.collaborators.map((c) => {
      const them = dir.get(c.slug);
      return `<li><a class="pp-person" href="${personHash(c.name)}">
        <span class="pp-mono sm" aria-hidden="true">${esc(initials(c.name))}</span>
        <span><b>${esc(c.name)}</b><span class="meta pp-sub">${them ? `${esc(roleOf(them))} · ` : ""}${c.n} movies together</span></span>
      </a></li>`;
    }).join("")}</ul>
  </section>`;
}

// Friends who've watched them. Ratings only here: a friend's reviews are on the movie's
// own page and their profile.
function friends(ctx, page) {
  if (!page.friends.length) return "";
  return `<section class="sec pp-friends" aria-labelledby="pp-friends-h">
    <div class="sec-h"><h2 id="pp-friends-h">Your friends and ${esc(page.name)}</h2></div>
    <ul class="pp-flist">${page.friends.slice(0, 8).map((f) => `<li>
      ${avatar(ctx.profileOf(f.id))}
      <span class="pp-fname"><b>${esc(ctx.nameOf(f.id))}</b><span class="meta pp-sub">seen ${f.seen} of ${page.total}${f.avg != null ? ` · ★ ${f.avg.toFixed(1)} on average` : ""}</span></span>
      <span class="pp-fbar" aria-hidden="true"><i style="width:${Math.max(4, Math.round((f.seen / page.total) * 100))}%"></i></span>
    </li>`).join("")}</ul>
  </section>`;
}

// Worked out once per person and per change of saved data (that's when ctx is rebuilt),
// so tapping a filter doesn't count everything again.
const pageCache = new WeakMap();
export function pageFor(ctx, slug) {
  let bySlug = pageCache.get(ctx);
  if (!bySlug) pageCache.set(ctx, (bySlug = new Map()));
  if (!bySlug.has(slug)) {
    const person = findPerson(ctx.movies, slug);
    bySlug.set(slug, person ? personPage(person, { entries: ctx.state.me.entries, guessFor: ctx.guessFor, friends: ctx.friends, movies: ctx.movies }) : null);
  }
  return bySlug.get(slug);
}

export function personView(ctx) {
  const st = { ...PERSON_START, ...(ctx.ui.person || {}) };
  const page = st.slug ? pageFor(ctx, st.slug) : null;
  if (!page) return notFound();
  return `<div class="pp">${top(ctx, page, st)}${spotlight(ctx, page)}${movies(ctx, page, st)}${company(ctx, page)}${friends(ctx, page)}</div>`;
}
