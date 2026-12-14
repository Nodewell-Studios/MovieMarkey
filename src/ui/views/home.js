// Home tab, laid out like a streaming site:
//   the billboard   Markey's top 5 picks, big, one at a time, each with Mark it / More info /
//                   Not interested. It moves to the next every few seconds (ui/billboard.js).
//   rows            Top picks, Up next, Because you loved X, Your friends loved, Your top <genre> picks,
//                   From directors you love, Hidden gems, Under 100 minutes, Your best decade,
//                   and seven more from logic/home-extra.js (actors, recent, the big ones,
//                   epics, something different, rate these, worth a rewatch)
//   the end         Markey's sign-off, rows you can still unlock, Back to top
//   onboarding      new people see a welcome and a one-tap "rate what you've seen" grid
//                   instead of the billboard. Picks show under it after 3 ratings, and it
//                   stays up until 8 so each tap sharpens them (NOD-412)
// The billboard, rows and cards live in ui/shelves.js (Search uses them too). Rows scroll
// sideways with arrows (ui/rails.js).
import { esc, poster, reasonText, markeySays, starText, timeAgo, ICONS, emptyState } from "../dom.js";
import { billboard, shelf, card, fit, runtimeText, publicStars } from "../shelves.js";
import { BILLBOARD_PICKS, billboardSpot } from "../billboard.js";
import { bestReason } from "../../logic/rows.js";
import { commas } from "../../logic/commas.js";
import { nameLinks } from "../person-link.js";
import { lockedRows, shuffledPicks, SHUFFLE_PAGES } from "../../logic/home-extra.js";
import { finishShelf, finishItems } from "../series.js";
import { tileShelf, tilePics } from "./tiles.js"; // "Play and plan": the extra features, in one place (NOD-464)
import { QUICK_START_IDS, QUICK_RATINGS, QUICK_START_GOAL } from "../../data/movies.js";


// Home as a list of parts, top to bottom: [{ key, html }]. Each part is ONE element (a
// <section>), and its key never changes, so ui/parts.js can swap just the parts that changed
// and put a fresh Home on the page a few parts per frame (NOD-516).
//
// If you do this: add a new piece to Home with put("a-key", html)
// Then this happens: it's drawn in its place like the others. Give it its own key and wrap
// it in one element. Two pieces with one key, or a piece of two elements, and Home falls
// back to being swapped whole (the 0.5 s freeze on an old phone comes back).
export function homeParts(ctx) {
  const { taste } = ctx;
  const parts = [];
  const put = (key, html) => { if (html) parts.push({ key, html }); };
  const me = ctx.state.me;
  const enough = taste.ratedCount >= 3;
  // Someone tapping through the quick start keeps it until 8 ratings or "Show my picks".
  // ui.quick lives only on this screen, so coming back later with 3+ ratings shows Home as usual.
  const rating = !me.blankCanvas && (!enough || (ctx.ui.quick && taste.ratedCount < QUICK_START_GOAL));
  const ready = !rating;
  const title = (id) => ctx.byId.get(id)?.title || "a favourite";
  const why = (r) => { const b = bestReason(r.reasons); return b ? reasonText(b, title, ctx.nameOf) : ""; };

  // Onboarding: welcome, rate 3, then a tip about friends. Each step disappears once done.
  // Someone who just did (or skipped) Markey's tutorial has heard his hello already, so the
  // welcome card doesn't say it all again: they go straight to rating (cold review M1).
  const welcoming = !me.welcomed && !me.toured && !me.blankCanvas;
  if (welcoming) put("welcome", welcome());
  if (rating) put("quick", quickStart(ctx, welcoming));

  // The billboard takes the first 5 picks; the "Top picks" row carries on from the 6th,
  // so no movie shows twice.
  const top = ready ? ctx.recs.slice(0, BILLBOARD_PICKS) : [];
  if (top.length) {
    put("billboard", billboard(ctx, top.map((r) => ({ movie: r.movie, score: r.score, why: why(r) })),
      billboardSpot(ctx.ui.billboard, top.map((r) => r.movie.id))));
  } else if (!ready && ctx.recs.length && !enough) {
    put("first-guess", `<section class="sec">${markeySays(taste.ratedCount ? "Here's my first guess. It gets sharper with every movie you rate." : "Here's a start from the genres you picked. Rate a few movies and I'll get sharper.", "happy", 44)}</section>`);
  }
  // You've run Markey dry (rare: usually a lot of genres are switched off in Settings).
  if (ready && !ctx.recs.length) {
    put("dry", `<section class="sec">${emptyState({ mood: "think", title: "You've been through every pick", text: "You've been through every movie I'd pick for you. Rate a few more so I can dig deeper.", actions: `<a class="btn pri" href="#search">Look around in Search</a>` })}</section>`);
  }
  const undo = justHidden(ctx);
  if (undo) {
    put("undo", `<section class="sec tip undo" role="status">${ICONS.nope}<span>You won't see <b>${esc(undo.title)}</b> in your picks any more.</span>
      <button class="btn sm" data-action="unhide" data-id="${esc(undo.id)}">Undo</button></section>`);
  }
  if (ready && !me.friendTipDone && !ctx.friends.length && ctx.state.mode === "shared") {
    put("friend-tip", `<section class="sec tip">${markeySays(`Movies are better with friends. <a href="#friends">See how to invite them</a>.`, "happy", 44)}
      <button class="link" data-action="friend-tip-done">Hide this</button></section>`);
  }
  if (ctx.inbox.length) put("inbox", inboxSection(ctx));
  if (ready) put("play-plan", tileShelf({ title: "Play and plan", ids: ["tonight", "series", "diary"], state: { watched: ctx.taste.watchedCount, shared: ctx.state.mode === "shared" }, id: "play-plan", pics: tilePics(ctx), level: 2 }));
  if (ctx.notes?.length) put("notes", notesSection(ctx));

  const rows = ctx.homeRows();
  // Shuffle: each press shows the next 14 picks (movies in the rows below are left out, so
  // nothing shows twice). After the last batch it comes back round to the best ones.
  const page = ready ? (ctx.ui.recsPage || 0) % SHUFFLE_PAGES : 0;
  // Finish the series (ui/series.js): the next movie of each series you're partway through.
  // It gets first choice of those movies: Top picks leaves them out, and the rows further
  // down already skip them (ui/derive.js). Only the billboard and Up next come before it.
  const series = ready ? finishItems(ctx, new Set([...top, ...ctx.upNext].map((r) => r.movie.id))) : [];
  const inSeries = new Set(series.map((x) => x.movie.id));
  const taken = new Set([...rows.because, ...rows.genres, ...rows.more].flatMap((row) => row.items.map((r) => r.movie.id)).concat(rows.friendsLoved.map((r) => r.movie.id), [...inSeries]));
  const fresh = page ? shuffledPicks({ pickAll: ctx.pickAll, page, skipFirst: top.length, taken }) : [];
  const usual = ctx.recs.slice(top.length).filter((r) => !inSeries.has(r.movie.id));
  const picks = fresh.length >= 6 ? fresh : usual;
  const shuffled = picks === fresh;
  if (picks.length) {
    // Under each poster: the movie's rating out of 5 (TMDB). No trusted rating: Markey's guess.
    const caption = (r) => publicStars(r.movie) || fit(r.score);
    const n = taste.ratedCount;
    put("row-recs", shelf({ id: "row-recs", title: shuffled ? "More picks for you" : "Top picks for you", recs: true,
      note: shuffled ? `Batch ${page + 1} of ${SHUFFLE_PAGES}. Still good guesses, just further down Markey's list.`
        : n ? `Worked out from your ${n} rating${n === 1 ? "" : "s"}. Every movie you rate sharpens these.` : "",
      more: ready && ctx.pickAll ? `<button class="more link" id="recs-shuffle" data-home="shuffle" title="Show different picks">${shuffled && page === SHUFFLE_PAGES - 1 ? "Back to the best" : "Shuffle"}</button>` : "",
      cards: picks.map((r) => card(ctx, r.movie, caption(r), { quick: true })) }));
  }
  if (ctx.upNext.length) {
    put("row-next", shelf({ id: "row-next", title: "Up next from your list", more: `<a class="more" href="#library" data-lib="want">See all ${taste.wantCount}</a>`,
      cards: ctx.upNext.map((r) => card(ctx, r.movie, `${fit(r.score)} <span>${esc(runtimeText(r.movie.runtime) || "Markey's guess")}</span>`)) }));
  }
  if (series.length) put("row-series", finishShelf(ctx, series));
  // From here down, a row's posters are built when you scroll near it (ui/later-rows.js).
  // The billboard, Top picks and Up next above are drawn in full: they're on the first screen.
  const later = true;
  rows.because.forEach((row, i) => put(`row-because-${i}`, shelf({ id: `row-because-${i}`, later, note: seedNote(ctx, row.seed), title: `Because you loved <a class="seed" href="#home" data-open="${esc(row.seed.id)}" title="Open ${esc(row.seed.title)}"><em>${esc(row.seed.title)}</em></a>`,
    cards: row.items.map((r) => card(ctx, r.movie, fit(r.score), { quick: true })) })));
  if (rows.friendsLoved.length) {
    put("row-friends", shelf({ id: "row-friends", later, title: "Your friends loved these", more: `<a class="more" href="#friends">See friends</a>`,
      cards: rows.friendsLoved.map((r) => card(ctx, r.movie, publicStars(r.movie), { quick: true })) }));
  }
  rows.genres.forEach((row, i) => put(`row-genre-${i}`, shelf({ id: `row-genre-${i}`, later, title: `Your top ${esc(row.genre)} picks`,
    more: `<a class="more" href="#search" data-home="genre" data-genre="${esc(row.genre)}" aria-label="See all ${esc(row.genre)} movies in Search">See all</a>`,
    cards: row.items.map((r) => card(ctx, r.movie, fit(r.score), { quick: true })) })));
  // Directors you love, Hidden gems, Under 100 minutes, your best decade (logic/rows.js).
  // The line under each poster says the thing the row is about.
  const under = {
    directors: (r) => nameLinks(ctx.movies, r.movie.director),
    short: (r) => `${esc(r.movie.runtime)} min`,
    actors: (r) => `With ${nameLinks(ctx.movies, r.actor)}`,
    recent: (r) => `${fit(r.score)} <span>${esc(r.movie.year)}</span>`,
    epic: (r) => `${fit(r.score)} <span>${esc(runtimeText(r.movie.runtime))}</span>`,
    unrated: () => "Tap to rate it",
    rewatch: (r) => `${esc(starText(r.rating))} <span>${esc(new Date(r.at).getFullYear())}</span>`,
  };
  const extra = (row, quick) => shelf({ id: `row-${row.key}`, later, title: esc(row.title), note: ROW_NOTES[row.key] || "",
    cards: row.items.map((r) => card(ctx, r.movie, (under[row.key] || ((x) => fit(x.score)))(r), { quick })) });
  rows.more.forEach((row) => put(`row-${row.key}`, extra(row, true)));
  // Rows made from movies you've watched: no Mark it or Not interested on those.
  (rows.yours || []).forEach((row) => put(`row-${row.key}`, extra(row, false)));
  if (ready && ctx.recs.length) put("home-end", homeEnd(ctx, rows));
  if (ctx.ui.aiReady) put("ask", askMarkey(ctx));
  return parts;
}

// The whole of Home as one string (the tests, and the plain way of drawing, use this).
export function homeView(ctx) {
  return homeParts(ctx).map((part) => part.html).join("");
}

// One quiet line under a row's title that says what the row is.
const ROW_NOTES = {
  directors: "Movies you haven't seen from directors you rate 4 stars or more.",
  gems: "Less famous movies Markey thinks you'd rate high.",
  short: "Short ones for a weeknight.",
  decade: "Picks from the decade you rate the highest.",
  actors: "Movies you haven't seen with actors you rate 4 stars or more.",
  recent: "Good guesses from the last three years.",
  big: "Famous movies that aren't on your Watched list yet.",
  epic: "Long movies for when you've got the whole evening.",
  fresh: "A genre you've barely tried. These are Markey's best guesses in it.",
  unrated: "You marked these Watched without stars. Rating them sharpens your picks.",
  rewatch: "You gave these 4½ or 5 stars over a year ago.",
};

// Under "Because you loved X": the stars you gave X.
function seedNote(ctx, seed) {
  const r = ctx.state.me.entries[seed.id]?.r;
  return r ? `You gave it <span class="stars-note">${esc(starText(r))}</span>` : "";
}

// Home's last section: Markey says how many movies he looked through, which rows you can
// still unlock and how, and a button back to the top (Home is long now).
function homeEnd(ctx, rows) {
  const has = new Set([...rows.more, ...(rows.yours || [])].map((r) => r.key));
  const locked = lockedRows({ has, friendCount: ctx.friends.length, shared: ctx.state.mode === "shared" });
  const looked = commas(ctx.tonight.picks.length);
  return `<section class="sec home-end">
    ${markeySays(`That's every row I've got for now. I went through <b>${looked}</b> movies to pick these.`, "happy", 52)}
    ${locked.length ? `<div class="unlock"><h2>Rows you can still unlock</h2>
      <ul>${locked.map((t) => `<li><b>${esc(t.row)}</b><span>${esc(t.how)}</span></li>`).join("")}</ul></div>` : ""}
    <div class="btns"><button class="btn" data-home="top">Back to top</button><a class="btn" href="#search">Look around in Search</a></div>
  </section>`;
}

// The movie you pressed "Not interested" on in the last half minute, if any: Home offers
// to take it back. It's worked out from the time already saved with each hidden movie,
// so nothing new is stored.
const UNDO_FOR = 30000;
function justHidden(ctx) {
  let last = null;
  for (const [id, at] of Object.entries(ctx.state.me.hidden || {})) {
    if (typeof at === "number" && (!last || at > last.at)) last = { id, at };
  }
  const m = last && Date.now() - last.at < UNDO_FOR ? ctx.byId.get(last.id) : null;
  return m ? { id: m.id, title: m.title } : null;
}

function welcome() {
  return `<section class="sec welcome">
    ${markeySays("Hi, I'm <b>Markey</b>! I help you keep track of movies and find new ones. Here's how it works:", "happy", 72)}
    <ol class="steps">
      <li><b>I've seen it</b><span>Rate it from ½ to 5 stars and write what you thought.</span></li>
      <li><b>Mark it</b><span>Save a movie to watch later. Your Marked list is your watchlist.</span></li>
      <li><b>Friends</b><span>See each other's taste and read each other's reviews.</span></li>
    </ol>
    <div class="btns"><button class="btn pri" data-action="welcome-done">Let's go</button>
    <button class="btn" data-action="starter-open">Start my taste profile (optional)</button></div>
  </section>`;
}

// "Blank canvas?": skip the quick start for good, after one confirm. You can still open
// the taste starter any time from Settings.
function blankAsk(asking) {
  return asking
    ? `<div class="rm-confirm" role="alertdialog" aria-label="Start with a blank canvas"><p>Start with an empty Library? You can set up your taste starter later in Settings.</p>
      <div class="btns"><button class="btn pri" data-action="blank-yes">Yes, blank canvas</button><button class="btn" data-action="blank-no">Keep rating</button></div></div>`
    : `<p class="sub"><button class="link" data-action="blank-ask">Blank canvas? Skip this</button></p>`;
}

// One poster with its three one-tap buttons. The picked one stays lit; tapping it again undoes it.
function rateCard(ctx, m) {
  const e = ctx.state.me.entries[m.id];
  const mine = e?.s === "watched" ? e.r : null;
  const btn = (kind, label, icon) => {
    const on = mine === QUICK_RATINGS[kind];
    return `<button class="rbtn ${kind}${on ? " on" : ""}" data-quick="${kind}" data-id="${esc(m.id)}" aria-pressed="${on}" aria-label="${label}: ${esc(m.title)}" title="${label}">${icon}</button>`;
  };
  // The buttons sit along the bottom of the poster: on a computer they show on hover or keyboard
  // focus; on a touch screen they always show, 44px each, so one tap rates (NOD-490).
  // Exact stars: tap the poster itself, it opens the movie.
  // Once rated, a small badge on the poster shows which one you picked.
  const picked = Object.keys(QUICK_RATINGS).find((k) => mine === QUICK_RATINGS[k]);
  const mark = picked ? `<span class="rmark ${picked}" role="img" aria-label="${picked === "love" ? "Loved it" : picked === "like" ? "Liked it" : "Not for me"}">${picked === "love" ? ICONS.heart : picked === "like" ? ICONS.like : ICONS.nope}</span>` : "";
  return `<div class="rate-card">${poster(m, { badge: ctx.badge(m.id) })}${mark}
    <div class="rbtns">${btn("love", "Loved it", ICONS.heart)}${btn("like", "Liked it", ICONS.like)}${btn("nope", "Not for me", ICONS.nope)}</div></div>`;
}

const FIRST_PICKS = 3; // Markey says 3, the counter says 3: the same number everywhere (picks start at 3)

function quickStart(ctx, quiet) {
  const n = ctx.taste.ratedCount;
  const all = QUICK_START_IDS.map((id) => ctx.byId.get(id)).filter((m) => m && !ctx.isExcluded(m));
  const movies = all.slice(0, ctx.ui.quickShown);
  const line = n === 0
    ? `${ctx.state.me.toured ? "" : "Hi, I'm Markey! "}Tell me about 3 movies you've seen and I'll start finding movies for you.`
    : n === 1 ? "Nice one! Two more and I can get to work."
    : n === 2 ? "One more! Then I'll have picks ready."
    : "Your first picks are below. Keep going: every movie you rate makes them sharper.";
  return `<section class="sec quick">
    ${quiet ? "" : markeySays(esc(line), n ? "wow" : "happy", 68)}
    <div class="sec-h"><h2>Rate movies you've seen</h2><span class="count">${n < FIRST_PICKS ? `${n} of ${FIRST_PICKS}` : `${n} rated`}</span></div>
    <div class="meter" role="progressbar" aria-label="Movies rated" aria-valuemin="0" aria-valuemax="${FIRST_PICKS}" aria-valuenow="${Math.min(n, FIRST_PICKS)}" aria-valuetext="${n < FIRST_PICKS ? `${n} of ${FIRST_PICKS} movies rated` : `${n} movies rated, enough for picks`}"><span style="width:${Math.min(100, (n / FIRST_PICKS) * 100)}%"></span></div>
    <p class="sub">One tap each: ${ICONS.heart} loved it, ${ICONS.like} liked it, ${ICONS.nope} not for me. Haven't seen it? Skip it. Tap a poster for exact stars.</p>
    ${ctx.state.me.starter ? "" : `<button class="link" data-action="starter-open">Or give Markey a head start with your favourite genres</button>`}
    <div class="grid rate">${movies.map((m) => rateCard(ctx, m)).join("")}</div>
    ${blankAsk(ctx.ui.blankAsk)}
    <div class="btns">
      ${n >= 3 ? `<button class="btn pri" data-action="quick-done">Show my picks</button>` : ""}
      ${all.length > movies.length ? `<button class="btn" data-action="quick-more">Show more movies</button>` : ""}
    </div>
  </section>`;
}

// Movie notes: the replies under a sent movie, and a box to add yours.
// Only on the website (ctx.state.canReply); the note itself stays the first line.
//
// If you do this: print r.text without esc()
// Then this happens: a friend could type HTML into a reply and it would run on your page.
function thread(ctx, recKey, replies) {
  if (!ctx.state.canReply) return "";
  const me = ctx.state.meId;
  const draft = ctx.ui.drafts?.[`reply:${recKey}`] || "";
  return `${replies.length ? `<ul class="replies">${replies.map((r) => `<li class="${r.from === me ? "mine" : ""}">
      <b>${r.from === me ? "You" : esc(ctx.nameOf(r.from))}</b> <span>${esc(r.text)}</span>
      ${r.from === me ? `<button class="link" data-action="reply-delete" data-id="${esc(r.id)}" aria-label="Delete your reply">Delete</button>` : ""}
    </li>`).join("")}</ul>` : ""}
    <form class="reply" data-form="reply" data-rec="${esc(recKey)}">
      <input id="reply-${esc(recKey.replace(/[^a-z0-9-]/gi, "-"))}" data-draft="reply:${esc(recKey)}" value="${esc(draft)}" maxlength="280" placeholder="Reply…" aria-label="Reply about this movie" autocomplete="off">
      <button class="btn sm" type="submit">Reply</button>
    </form>`;
}

function notesSection(ctx) {
  const me = ctx.state.meId;
  return `<section class="sec">
    <div class="sec-h"><h2>Movie notes</h2><span class="count">${ctx.notes.length}</span></div>
    <div class="inbox">${ctx.notes.map((t) => {
      const r = t.rec;
      const m = ctx.byId.get(r.movieId);
      if (!m) return "";
      const who = r.from === me ? `You sent this to ${esc(ctx.nameOf(r.to))}` : `${esc(ctx.nameOf(r.from))} sent you this`;
      return `<article class="rec">
        ${poster(m, { size: "sm" })}
        <div class="rec-b">
          <p class="rec-who">${who}${t.yourTurn ? ` <span class="turn">New reply</span>` : ""}</p>
          <h3>${esc(m.title)} <span class="yr">${esc(m.year || "")}</span></h3>
          ${r.note ? `<p class="note">“${esc(r.note)}”</p>` : ""}
          ${thread(ctx, r.id, t.replies)}
        </div>
      </article>`;
    }).join("")}</div>
  </section>`;
}

function inboxSection(ctx) {
  return `<section class="sec">
    <div class="sec-h"><h2>From friends</h2><span class="count">${ctx.inbox.length} new</span>
      ${ctx.inbox.length >= 3 ? `<button class="more link" data-home="inbox-clear" data-recs="${esc(ctx.inbox.map((r) => r.id).join(","))}">Dismiss all</button>` : ""}</div>
    <div class="inbox">${ctx.inbox.map((r) => {
      const m = ctx.byId.get(r.movieId);
      if (!m) return "";
      return `<article class="rec">
        ${poster(m, { size: "sm" })}
        <div class="rec-b">
          <p class="rec-who">${esc(ctx.nameOf(r.from))} recommends${r.at ? ` <span class="when">· ${esc(timeAgo(r.at))}</span>` : ""}</p>
          <h3>${esc(m.title)} <span class="yr">${esc(m.year || "")}</span></h3>
          ${r.note ? `<p class="note">“${esc(r.note)}”</p>` : ""}
          <div class="btns">
            <button class="btn sm see-through" data-action="inbox-add" data-rec="${esc(r.id)}" data-id="${esc(m.id)}">Mark it</button>
            <button class="btn sm" data-action="inbox-dismiss" data-rec="${esc(r.id)}">Dismiss</button>
          </div>
          ${thread(ctx, r.id, ctx.repliesFor?.(r.id) || [])}
        </div>
      </article>`;
    }).join("")}</div>
  </section>`;
}

function askMarkey(ctx) {
  const ai = ctx.ui.ai;
  const enough = ctx.taste.ratedCount >= 3;
  let body = "";
  if (ai.loading) body = markeySays("Hmm, let me look through everything you've rated…", "think", 44);
  else if (ai.error) body = `<p class="sub err">${esc(ai.error)}</p>`;
  else if (ai.picks.length) {
    body = `<div class="picks">${ai.picks.filter((p) => !ctx.isExcluded(p.movie)).map((p) => {
      const m = ctx.byId.get(p.movie.id) || p.movie;
      const s = ctx.state.me.entries[m.id]?.s;
      return `<article class="pick">
        ${poster(m, { size: "sm" })}
        <div class="rec-b">
          <h3>${esc(m.title)} <span class="yr">${esc(m.year || "")}</span></h3>
          <p class="meta">${esc(m.director)} · ${esc(m.genres.join(", "))}</p>
          <p class="note">${esc(p.why)}</p>
          ${s === "want" ? `<span class="chip on">Marked</span>`
            : s === "watched" ? `<span class="chip on">Watched</span>`
            : `<button class="btn sm see-through" data-action="pick-add" data-id="${esc(m.id)}">Mark it</button>`}
        </div>
      </article>`;
    }).join("")}</div>`;
  }
  return `<section class="sec ask">
    <div class="sec-h"><h2>Ask Markey</h2></div>
    <p class="sub">${enough ? "Six picks you haven't seen, each with a reason. Once a day." : "Rate at least 3 movies first, so Markey has something to go on."}</p>
    <button class="btn pri" data-action="ask-markey" ${enough && !ai.loading ? "" : "disabled"}>${ICONS.spark}<span>${ai.picks.length ? "Ask again" : "Get picks"}</span></button>
    ${body}
  </section>`;
}
