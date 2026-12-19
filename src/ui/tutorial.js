// Markey's tutorial: the first thing a brand-new account sees (NOD-457).
// Markey walks you through MovieMarkey like a game tutorial: find a movie, Mark it, mark it
// Watched, give it stars, see the picks that one rating gets you, and a word on friends.
// Then he kicks you off: "Your turn!", and you land on your own empty account (the welcome
// and the quick start on Home).
//
// It's PRACTICE. Everything here happens on pretend data kept in `st` below: nothing is
// saved to your Library, so no badges, no friend sees it, the bell stays quiet. The one
// thing saved is `toured: true` when you finish, so it doesn't come back.
//
// It draws into its own box (#tut) on top of the page.
//
// If you do this: let taps inside #tut reach the page's own tap handler (ui/events.js)
// Then this happens: the posters and stars here carry data-open and data-rate, so tapping
// them would open the real movie or rate it for real on your account.
//
// If you do this: show it to anyone with movies in their Library
// Then this happens: people who signed up before the tutorial existed get pushed through it
// on their next visit. needsTutorial() below only lets brand-new accounts in.
//
// Replay: Settings → Your picks → "Replay the tutorial" (sets ui.tutorialAsk).
//
// Skip: a "Skip" button sits in the top corner from the very first screen (Esc does the same).
// Skipping the first run saves `toured: true` too, so it never comes back by itself.
//
// If you do this: take the Skip button off the first run
// Then this happens: someone who just wants to look around is stuck clicking through six
// practice steps before they can see the site (cold review M1).
import { esc, poster, markey, starInput, RATING_WORDS } from "./dom.js";
import { searchMovies } from "../logic/catalog.js";
import { recommend, diversify } from "../logic/for-you/recommend.js";
import { tabStops, nextStop } from "./settings/panel-focus.js";
import { motionOff } from "./settings/prefs.js";
import { play } from "./sound.js";
import { popcorn } from "./confetti.js";
import { LIMITS } from "../logic/limits.js";

// Movies offered before you type, so a tap is enough. All well known (data/movies.js).
const IDEAS = ["The Dark Knight", "Inception", "Spirited Away", "The Matrix", "Forrest Gump", "The Lion King"];
// The steps with a dot in the progress bar. "hi" and "go" are the opening and the ending.
const STEPS = ["find", "mark", "watched", "rate", "picks", "friends"];

// Who gets it on their own: a brand-new account. Nothing marked or rated, hasn't said hi
// to the quick start, didn't choose a blank canvas, hasn't done it before.
export function needsTutorial(me) {
  if (!me || me.toured || me.welcomed || me.blankCanvas) return false;
  return Object.keys(me.entries || {}).length === 0;
}

// What Markey says, and how he looks saying it, on each step. Our own fixed wording only
// (it goes into the page as HTML); the movie title is escaped before it goes in.
export function lines(st, title = "") {
  const t = `<b>${esc(title)}</b>`;
  switch (st.step) {
    case "hi": return { mood: "wow",
      text: `Hey, I'm <b>Markey</b>! Welcome to MovieMarkey. Before your account goes live, let's do a quick practice run. It takes under a minute, and nothing you do here is saved.` };
    case "find": return { mood: "happy", text: `First up: <b>find a movie</b>. Type one you know, or tap one of these.` };
    case "mark": return { mood: "happy", text: `${t}! Want to see it someday? Tap <b>Mark it</b>. Marked movies wait for you in your Library.` };
    case "watched": return { mood: "wow", text: `Marked! Now pretend you've already seen ${t}. Tap <b>I've seen it</b>.` };
    case "rate": return { mood: "think", text: `So, how was it? <b>Tap the stars.</b> Tap the left half of a star for a half star.` };
    case "picks": return st.r <= 2
      ? { mood: "think", text: `${esc(RATING_WORDS[st.r] || "Not for me")}? Noted. I'll steer away from movies like it. From that <b>one rating</b>, here's what I'd pick for you instead:` }
      : { mood: "wow", text: `${esc(RATING_WORDS[st.r] || "Nice")}! Every star teaches me. From that <b>one rating</b>, here's what I'd already pick for you:` };
    case "friends": return { mood: "happy",
      text: `Last thing: movies are better with <b>friends</b>. Add them on the Friends tab and you'll see each other's taste. You can read all of each other's reviews too.` };
    case "go": return { mood: "wow", text: `That was practice, so your Library is still empty. Now it's <b>your turn</b>! Rate a few movies you've actually seen, and I'll take it from there.` };
    default: return { mood: "happy", text: "" };
  }
}

// The picks one practice rating gets you: the same recommend() Home uses, nothing saved.
export function practicePicks(movies, id, r, n = 6) {
  const myEntries = { [id]: { s: "watched", r, at: Date.now() } };
  return diversify(recommend({ myEntries, movies, limit: 60 }), n).map((x) => x.movie);
}

function dots(step) {
  const at = STEPS.indexOf(step);
  if (at < 0) return "";
  return `<ol class="tut-dots" aria-label="Step ${at + 1} of ${STEPS.length}">${STEPS.map((s, i) =>
    `<li class="${i < at ? "done" : i === at ? "now" : ""}"></li>`).join("")}</ol>`;
}

// The practice stage under Markey's bubble, for each step.
function stage(st, ctx) {
  const m = st.pick && ctx.byId.get(st.pick);
  switch (st.step) {
    case "hi": return `<div class="tut-acts"><button class="btn pri tut-big" data-tut="start">Let's go!</button></div>`;
    case "find": {
      const found = st.q.trim() ? searchMovies(ctx.movies, st.q, 6) : IDEAS.map((t) => ctx.movies.find((x) => x.title === t)).filter(Boolean);
      return `<label class="tut-search"><span class="sr">Search for a movie</span>
          <input id="tut-q" type="search" autocomplete="off" placeholder="Try “Toy Story”" value="${esc(st.q)}" enterkeyhint="go"
            maxlength="${LIMITS.search.max}" data-cap="search"></label>
        <div class="tut-grid" role="list">${found.length
          ? found.map((x) => `<div role="listitem" class="tut-card">${poster(x)}</div>`).join("")
          : `<p class="mm-none">Nothing called that. Try another title.</p>`}</div>`;
    }
    case "mark": case "watched": case "rate": {
      const marked = st.step !== "mark";
      const watched = st.step === "rate";
      return `<div class="tut-movie">${m ? poster(m, { size: "feat" }) : ""}
        <div class="tut-movie-in"><h3>${esc(m?.title || "")}</h3><p class="meta">${esc([m?.year, m?.genres?.slice(0, 2).join(", ")].filter(Boolean).join(" · "))}</p>
          <div class="status tut-status">
            <button class="btn ${watched ? "pri tut-done" : ""} ${st.step === "watched" ? "tut-glow" : ""}" data-tut="watched"
              aria-pressed="${watched}" ${st.step === "watched" ? "" : "disabled"}>${watched ? "✓ Watched" : "I've seen it"}</button>
            ${watched ? "" : `<button class="btn ${marked ? "pri tut-done" : ""} ${st.step === "mark" ? "tut-glow" : ""}" data-tut="mark"
              aria-pressed="${marked}" ${st.step === "mark" ? "" : "disabled"}>${marked ? "✓ Marked" : "Mark it"}</button>`}
          </div>
          ${watched ? `<div class="tut-stars">${starInput(st.r, st.pick)}</div>` : ""}
        </div></div>`;
    }
    case "picks": {
      const picks = practicePicks(ctx.movies, st.pick, st.r);
      return `<div class="tut-grid tut-picks" role="list">${picks.map((x, i) => `<div role="listitem" class="tut-card" style="--i:${i}">${poster(x)}</div>`).join("")}</div>
        <p class="sub tut-tip" aria-live="polite">${st.peek ? `Good eye! On your real account, tapping a poster opens its page.` : `The more you rate, the sharper these get.`}</p>
        <div class="tut-acts"><button class="btn pri tut-big" data-tut="next">Next</button></div>`;
    }
    case "friends": return `<div class="tut-friends" aria-hidden="true">
        <div class="tut-fr"><span class="av initial">S</span><b>Sam</b><span class="meta">rated it ★★★★★</span></div>
        <div class="tut-fr"><span class="av initial">J</span><b>Jo</b><span class="meta">wrote a review</span></div>
      </div>
      <div class="tut-acts"><button class="btn pri tut-big" data-tut="next">Got it</button></div>`;
    case "go": return `<div class="tut-acts"><button class="btn pri tut-big tut-glow" data-tut="done">Start my MovieMarkey</button></div>`;
    default: return "";
  }
}

function tutorialView(st, ctx) {
  const m = st.pick && ctx.byId.get(st.pick);
  const say = lines(st, m?.title);
  const big = st.step === "hi" || st.step === "go";
  // Skip from the first screen (a replay says Close, since there's nothing left to skip).
  return `${st.step === "go" ? "" : `<button class="tut-x" data-tut="close" aria-label="${st.replay ? "Close the tutorial" : "Skip the tutorial"}">${st.replay ? "Close" : "Skip"}</button>`}
    <div class="tut-in ${big ? "big" : ""}" data-step="${st.step}">
      ${dots(st.step) || `<p class="tut-tag">${st.step === "go" ? "Tutorial complete" : "Tutorial"}</p>
        <h2 class="tut-head">${st.step === "go" ? "Your turn!" : "Welcome to MovieMarkey"}</h2>`}
      <div class="tut-says">
        <div class="tut-markey">${markey(say.mood, big ? 110 : 76)}</div>
        <p class="bubble tut-bubble" id="tut-say">${say.text}</p>
      </div>
      <div class="tut-stage">${stage(st, ctx)}</div>
    </div>`;
}

// The tutorial's own buttons: Start, Mark it, I've seen it, Next, Done, and Skip or Close.
function tutorialTap(t, st, { go, close }) {
  const a = t.dataset.tut;
  if (a === "start") go("find");
  else if (a === "mark") {
    play("mark");
    go("watched");
  }
  else if (a === "watched") {
    play("mark");
    go("rate");
  }
  else if (a === "next") go(st.step === "picks" ? "friends" : "go");
  else if (a === "done") {
    const b = t.getBoundingClientRect();
    popcorn({ x: b.left + b.width / 2, y: b.top });
    close(true);
  } else if (a === "close") close(!st.replay); // skipping the first run counts as done
}

// Keys while the tutorial is open: Esc, Enter in the practice search, 1 to 5, and Tab.
function tutorialKey(ev, st, { root, paint, close }) {
  ev.stopPropagation(); // the page's shortcuts (/, W, 1-5...) stay quiet while practising
  if (ev.key === "Escape") {
    ev.preventDefault();
    // In the practice search box with words in it, Esc clears the words, like any search box.
    if (ev.target.id === "tut-q" && st.q) {
      st.q = "";
      paint();
      return;
    }
    close(!st.replay);
    return;
  }
  if (ev.key === "Enter" && ev.target.id === "tut-q") {
    const first = root.querySelector(".tut-grid [data-open]");
    if (first) {
      ev.preventDefault();
      first.click();
    }
    return;
  }
  if (/^[1-5]$/.test(ev.key) && st.step === "rate") {
    root.querySelector(`[data-rate="${ev.key}"]`)?.click();
    return;
  }
  if (ev.key === "Tab") { // keep the cursor inside the tutorial
    const to = nextStop(tabStops(root), document.activeElement, ev.shiftKey);
    if (to) {
      ev.preventDefault();
      to.focus();
    }
  }
}

export function bindTutorial({ store, ui, render }) {
  const root = document.createElement("div");
  root.id = "tut";
  root.className = "tut";
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-labelledby", "tut-say");
  root.tabIndex = -1;
  document.body.append(root);

  let st = null;   // null while closed
  let ctx = null;  // the page's worked-out data (movies, byId), refreshed on every draw
  let offered = false; // opened by itself once this visit already

  function paint(fresh = false) {
    if (!st || !ctx) return;
    const typing = document.activeElement?.id === "tut-q";
    const sel = typing ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    root.innerHTML = tutorialView(st, ctx);
    const inner = root.querySelector(".tut-in");
    if (fresh && !motionOff()) inner.classList.add("enter");
    const q = root.querySelector("#tut-q");
    if (q && (typing || fresh)) {
      q.focus({ preventScroll: true });
      if (sel) {
        try {
          q.setSelectionRange(sel[0], sel[1]);
        } catch { /* not a text box */ }
      }
    } else if (fresh) {
      (root.querySelector(".tut-glow:not([disabled]), .tut-stars button, [data-tut]:not([data-tut=close])") || root).focus({ preventScroll: true });
    }
    if (fresh) root.scrollTop = 0;
  }

  function go(step, patch = {}) {
    Object.assign(st, patch, { step, peek: false });
    paint(true);
  }

  function open(replay) {
    st = { step: "hi", q: "", pick: null, r: 0, peek: false, replay };
    root.hidden = false;
    document.documentElement.classList.add("tut-on");
    paint(true);
  }

  function close(done) {
    st = null;
    root.hidden = true;
    root.innerHTML = "";
    document.documentElement.classList.remove("tut-on");
    if (done && !store.state.me.toured) store.patchMe({ toured: true });
    try {
      window.scrollTo(0, 0);
    } catch { /* jsdom */ }
    if (location.hash && location.hash !== "#home") location.hash = "#home";
    render();
    document.querySelector("#view")?.focus?.({ preventScroll: true });
  }

  root.addEventListener("click", (ev) => {
    ev.stopPropagation(); // practice only: never let a tap reach the real page (see the top)
    if (!st) return;
    const t = ev.target.closest("[data-tut],[data-open],[data-rate]");
    if (!t || t.disabled) return;
    if (t.dataset.open) {
      if (st.step === "find") {
        play("mark");
        go("mark", { pick: t.dataset.open });
      }
      else if (st.step === "picks") {
        st.peek = true;
        paint();
      }
      return;
    }
    if (t.dataset.rate) {
      const r = Number(t.dataset.rate);
      play("mark");
      if (r >= 4.5 && !motionOff()) popcorn({ count: 24 });
      st.r = r;
      paint();
      // A beat to see the stars land, then on to the picks.
      setTimeout(() => {
        if (st?.step === "rate") go("picks");
      }, motionOff() ? 0 : 650);
      return;
    }
    tutorialTap(t, st, { go, close });
  });

  root.addEventListener("input", (ev) => {
    if (ev.target.id !== "tut-q" || !st) return;
    st.q = ev.target.value.slice(0, LIMITS.search.max);
    paint();
  });

  root.addEventListener("keydown", (ev) => {
    if (st) tutorialKey(ev, st, { root, paint, close });
  });

  // Called at the end of every draw of the page (ui/app/app.js).
  return function syncTutorial(c) {
    ctx = c;
    const ready = c.state.mode === "shared";
    if (!st && ui.tutorialAsk) {
      ui.tutorialAsk = false;
      open(true);
      return;
    }
    if (!st && !offered && ready && needsTutorial(c.state.me)) {
      offered = true;
      open(false);
      return;
    }
    // Real posters arrive after the first paint: draw them in, unless it's mid-word.
    if (st && root.querySelector(".poster:not(.img)") && document.activeElement?.id !== "tut-q") paint();
  };
}
