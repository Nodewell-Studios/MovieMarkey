// Starter tips: the first time you open each main tab, Markey says in a line or two what the
// tab is for and the one thing to try there. "Got it" puts that tip away for good; "Turn off
// tips" puts them all away. Settings → Browsing → "Starter tips" turns them back on.
//
// It's a small card in its own box (#tip) at the top of the page, just above the tab, and it
// scrolls away with the page. It used to float above the tab bar, where it covered Home's red
// Mark it on a normal phone (STANDARDS Ease 1, Titus's pick Dec 16: "Top of each tab, in the page").
//
// If you do this: make .tip position:fixed again (easy-use.css)
// Then this happens: tests/browser/real-browser.test.js finds the tip on top of a button and fails.
//
// What it remembers lives in ui/settings/prefs.js (this device only, never your account): whether tips
// are on, and which tabs' tips you've seen. No AI: the wording is fixed, written here.
//
// If you do this: show a tip while Markey's tutorial is running (ui/tutorial.js)
// Then this happens: two Markeys talk at once, and the tip sits under the tutorial's screen.
// syncTips() waits until the tutorial is finished.
//
// At most ONE tip per visit (NOD-490): the first tab you open gets its tip; the other tabs
// wait for your next visit. A brand-new person isn't buried in cards.
//
// If you do this: drop the `visitTip` check in tipFor()
// Then this happens: every tab you open on your first visit pops another card over the page.
//
// If you do this: put the tip inside #view
// Then this happens: every redraw of the tab would rebuild it (and lose the card mid-read). Its own
// box, put right before #view, keeps it still.
import { markey } from "./dom.js";
import { getPrefs, setPrefs } from "./settings/prefs.js";
import { needsTutorial } from "./tutorial.js";
import { play } from "./sound.js";

// One tip per main tab. Our own fixed wording only (it goes into the page as HTML).
// Button names in <b> are the exact words on the buttons, so people can find them.
export const TIPS = {
  home: { mood: "wow", title: "This is Home",
    text: "Your picks live here, made from what you rate. <b>Try it:</b> rate a few movies you've seen, then tap a poster to open it and <b>Mark it</b> for later." },
  search: { mood: "happy", title: "Search finds anything", text: "Type a movie, an actor or a director. <b>Try it:</b> find a movie you've seen and tap the stars to rate it." },
  library: { mood: "happy", title: "Your Library", text: "Every movie you've watched or marked waits here. <b>Try it:</b> switch between <b>Watched</b> and <b>Marked</b> at the top." },
  friends: { mood: "happy", title: "Movies are better with friends", text: "Friends see each other's taste. <b>Try it:</b> tap <b>Copy my friend link</b> and send it to a friend." },
  taste: { mood: "think", title: "This is your Taste", text: "Your movie personality, built from your ratings. <b>Try it:</b> tap <b>Customize</b> to choose your favourite four." },
};

// The tip to show right now, or null. Pure, so the tests can ask it directly.
// visitTip: the tab whose tip already showed on this visit ("" if none yet).
export function tipFor({ tab, prefs, me, signedIn, panelOpen, visitTip = "" }) {
  if (!signedIn || panelOpen || !TIPS[tab]) return null;
  if (visitTip && visitTip !== tab) return null; // one tip per visit
  if (!prefs.tips || prefs.tipsSeen[tab]) return null;
  if (!me || needsTutorial(me)) return null; // the tutorial goes first
  return { tab, ...TIPS[tab] };
}

function tipHtml(t) {
  return `<div class="tip-card" role="dialog" aria-labelledby="tip-h" aria-describedby="tip-p">
    <div class="tip-markey" aria-hidden="true">${markey(t.mood, 52)}</div>
    <div class="tip-body">
      <h2 class="tip-h" id="tip-h">${t.title}</h2>
      <p class="tip-p" id="tip-p">${t.text} <button type="button" class="link tip-off" data-tip-off>Turn off tips</button></p>
    </div>
    <button type="button" class="btn tip-ok" data-tip-done="${t.tab}">Got it</button>
  </div>`;
}

export function bindTips({ ui }) {
  const root = document.createElement("div");
  root.id = "tip";
  root.className = "tip";
  root.hidden = true;
  const view = document.querySelector("#view");
  if (view) view.before(root);
  else document.body.appendChild(root);
  let showing = "";
  let visitTip = ""; // the one tab that gets a tip this visit
  let tutorialVisit = false; // Markey's tutorial ran this visit, so no tip on top of the first picks

  root.addEventListener("click", (e) => {
    const done = e.target.closest("[data-tip-done]");
    const off = e.target.closest("[data-tip-off]");
    if (!done && !off) return;
    const p = getPrefs();
    if (done) setPrefs({ tipsSeen: { ...p.tipsSeen, [done.dataset.tipDone]: true } });
    else setPrefs({ tips: false });
    root.hidden = true;
    root.innerHTML = "";
    showing = "";
    play("click");
  });

  return function syncTips(ctx) {
    if (document.querySelector("#tut:not([hidden])")) tutorialVisit = true; // only once the tutorial has really opened
    const t = tipFor({
      tab: ui.tab,
      prefs: getPrefs(),
      me: ctx?.state?.me,
      signedIn: !document.body.classList.contains("signed-out") && Boolean(ctx?.state?.me),
      panelOpen: Boolean(ui.settings || ui.sheet || ui.privacy || ui.starter || ui.profileEdit || ui.badgeCase || document.querySelector("#tut:not([hidden])")),
      visitTip: tutorialVisit ? "tutorial" : visitTip, // any other tab name blocks every tip
    });
    if (t) visitTip = t.tab;
    const key = t ? t.tab : "";
    if (key === showing) return; // same tip already up: leave it, so it doesn't flicker
    showing = key;
    root.innerHTML = t ? tipHtml(t) : "";
    root.hidden = !t;
  };
}
