// A tab drawn as parts (NOD-516). Home is long: a billboard and about twenty rows. Each one
// is a "part": a key ("row-recs") and its HTML, which must be exactly ONE element (a
// <section>). Instead of swapping the whole tab's HTML on every change, this keeps track of
// which part is on the page and:
//
//   - leaves a part alone when its HTML is the same as last time,
//   - in a part that changed, changes only the pieces that are different (after Mark it,
//     that's one poster's button, not the whole row of posters),
//   - and puts new pieces on the page from the top down, about 150 per frame, so opening
//     Home shows the billboard at once and the rows a blink later.
//
// If you do this: put the whole tab on the page in one go (view.innerHTML = everything)
// Then this happens: an old iPhone reads, styles and lays out ~1,600 pieces in one step.
// That was a 0.5 s freeze every time Home opened, and again after every Mark it.
//
// If you do this: give two parts the same key, or a part two elements
// Then this happens: nothing breaks, but that draw falls back to the whole-tab swap above
// (draw() answers false and ui/app/app.js does the swap), so the freeze is back for that draw.
//
// Browsers without IntersectionObserver (and the jsdom tests) have no frames to spread the
// work over, so there everything goes on the page at once: same parts, same page, one step
// (the one switch all the "in steps" code shares, ui/later-rows.js canWait).
import { canWait } from "../later-rows.js";

// About this many pieces (elements) go on the page per frame. An old iPhone needs roughly
// half a millisecond to style and place each one, so 150 is well under a tenth of a second.
//
// If you do this: raise it to 2000
// Then this happens: Home goes on the page in one frame again, and that frame is the freeze.
export const PER_FRAME = 150;
// A piece this small (a poster card is ~25 elements) always goes in whole, never half-built.
const WHOLE = 60;

// Some marks are put on the page by other code after a draw: the row arrows' data-start and
// data-end and the little page dashes beside a row's title (ui/rails.js), and the billboard's
// filling dot (ui/billboard.js writes style="--p:..." on it twice a second). `rules` names
// them, so they don't count as a change:
//   loose  (el, attributeName, fresh) => true when that attribute may differ between the page's piece (el) and the new drawing's (fresh)
//   own    a selector for pieces whose insides belong to other code: left as they are
//   kept   (el, fresh) => optional: called for a piece that stays on the page though a loose attribute differed
//
// If you do this: count those marks as changes
// Then this happens: a row you've scrolled sideways is rebuilt whole on every Mark it, and
// the billboard (all five picks) is rebuilt from nothing on nearly every redraw.
//
// One more mark is the page's own: "ploaded" on a poster whose picture has arrived (ui/dom.js).
// A drawing written a moment before the picture landed doesn't have it yet.
//
// If you do this: count "ploaded" as a change
// Then this happens: a long part goes in over several frames, pictures land in between, and
// each next frame swaps those posters for new ones whose pictures load again. Typing in Search
// kept an old iPhone busy for seconds that way, and the results never finished (NOD-517).
const NO_RULES = { loose: () => false, own: "" };
// A class list with "ploaded" left out. The page's own copy has single spaces (the browser
// tidies it when "ploaded" is added); a new drawing's may have more, so words are compared.
const classWords = (v) => v.split(/\s+/).filter((w) => w && w !== "ploaded").join(" ");
const sameValue = (name, a, b) => a === b || (name === "class" && a != null && b != null && classWords(a) === classWords(b));
function sameAttributes(a, b, loose = NO_RULES.loose) {
  const mine = [...a.attributes].filter((x) => !loose(a, x.name, b));
  const theirs = [...b.attributes].filter((x) => !loose(a, x.name, b));
  return mine.length === theirs.length && mine.every((x) => sameValue(x.name, x.value, b.getAttribute(x.name)));
}
const sizeOf = (el) => 1 + el.querySelectorAll("*").length;
const goesWhole = (size, room) => size <= WHOLE || room.most === Infinity;
// Has this frame room to start on the new piece `fresh`? (Text costs nothing. The first piece
// of a frame always goes in, or a frame could pass with nothing done.)
function fits(fresh, room) {
  if (fresh.nodeType !== 1) return true;
  const size = sizeOf(fresh);
  return goesWhole(size, room) ? room.spent === 0 || room.spent + size <= room.most : room.spent < room.most;
}
// Puts the new piece `fresh` into `parent` (before `before`, or at the end). A big one goes
// in as its empty outer element first, and is then filled as far as the frame has room.
// Answers true when all of it is in.
function put(parent, fresh, before, room) {
  if (fresh.nodeType !== 1) {
    parent.insertBefore(fresh, before);
    return true;
  }
  if (!fits(fresh, room)) return false;
  const size = sizeOf(fresh);
  if (goesWhole(size, room)) {
    room.spent += size;
    parent.insertBefore(fresh, before);
    return true;
  }
  const outer = fresh.cloneNode(false);
  room.spent += 1;
  parent.insertBefore(outer, before);
  return match(outer, fresh, room); // (nothing of other code's in a brand-new piece: no rules needed)
}

// Makes `old` (on the page) the same as `fresh` (just made, not on the page yet), touching
// only what's different. Pieces are compared in order. One that's exactly the same is left
// alone, so its picture doesn't blink and the row keeps its sideways scroll. One whose own
// tag and attributes are the same is looked into. Anything else is swapped for the new piece.
// Answers true when `old` is finished; false when the frame ran out of room (the next
// frame carries on from where this one stopped).
//
// If you do this: swap the whole part whenever anything in it changed (old.replaceWith(fresh))
// Then this happens: Mark it on one poster rebuilds its whole row, ~380 pieces, which an old
// iPhone needs a quarter of a second for. That was the freeze after every tap.
export function match(old, fresh, room = { spent: 0, most: Infinity }, rules = NO_RULES) {
  const olds = [...old.childNodes];
  const news = [...fresh.childNodes];
  for (let i = 0; i < news.length; i++) {
    const o = olds[i];
    const f = news[i];
    if (!o) {
      if (!put(old, f, null, room)) return false;
      continue;
    }
    if (o.isEqualNode(f)) continue;
    if (o.nodeType === 1 && f.nodeType === 1 && o.tagName === f.tagName && sameAttributes(o, f, rules.loose)) {
      rules.kept?.(o, f);
      if (rules.own && o.matches(rules.own)) continue;
      if (!match(o, f, room, rules)) return false;
      continue;
    }
    if (!fits(f, room)) return false; // checked before the old piece goes, so the pieces after it stay lined up
    o.remove(); // out first: two pieces with one id must never be on the page together
    if (!put(old, f, olds[i + 1] || null, room)) return false;
  }
  for (let i = news.length; i < olds.length; i++) olds[i].remove();
  return true;
}

// A part that needs work, made only when its turn comes (making all of Home every frame is
// slow). Its element is changed in place where it can be; else a new one goes in. Answers
// null when the part isn't exactly one element.
function redoPart(part, was, room, { make, rules }) {
  const fresh = make(part);
  if (!fresh) return null;
  let el = was?.el;
  let done;
  if (el && el.tagName === fresh.tagName && sameAttributes(el, fresh, rules.loose)) done = match(el, fresh, room, rules);
  else if (room.most === Infinity) {
    el?.remove();
    el = fresh;
    done = true;
  }
  else { // a new part (or one whose outer element changed): its outer element, then filled
    el?.remove();
    el = fresh.cloneNode(false);
    room.spent += 1;
    done = match(el, fresh, room);
  }
  return { key: part.key, html: part.html, dressed: part.dressed, el, done };
}

// The next element after el that is one of ours (anything else in the view is stepped over).
function nextOfOurs(el, ours) {
  let n = el.nextElementSibling;
  while (n && !ours.has(n)) n = n.nextElementSibling;
  return n;
}

// aria-busy on the view while parts still wait for their frame: a screen reader holds its
// reading until the screen is whole, and a test knows when the drawing is finished.
function busy(view, on) {
  if (on) view.setAttribute("aria-busy", "true");
  else view.removeAttribute("aria-busy");
}

//   view     the element the parts live in (#view)
//   dress    (html, key) => html: the finishing touches a part gets before it goes on the
//            page (ⓘ icons, glass dropdowns). `key` keeps the ids it makes different per part.
//   same     (html, lastHtml) => true when they'd draw the same thing
//   keeping  (view, olds, change) => runs change() and puts the keyboard's cursor and the
//            rows' sideways scroll back afterwards (ui/app/app.js). olds: the elements that change.
//   wrote    () => called after a later frame's step changed the page, so the arrows, the
//            posters and the waiting rows get wired up again (the first step is inside the
//            draw, which wires them up itself)
//   failed   (error) => a later frame met a part it can't draw; the caller redraws the plain way
//   rules    marks other code puts on the page (see sameAttributes above)
export function createParts({ view, dress, same, keeping, wrote, failed, rules = NO_RULES }) {
  let now = [];     // what's on the page, top to bottom: [{ key, html, el, done }]
  let want = null;  // the newest drawing, while some of it is still waiting for its frame
  let frame = 0;

  // Still ours? Another tab (or the sign-in screen) may have replaced everything in the view.
  const alive = () => now.length > 0 && now.every((p) => p.el.parentNode === view);

  // The part as an element, not on the page yet. null: it isn't exactly one element.
  function make(part) {
    const t = document.createElement("template");
    t.innerHTML = (part.dressed ??= dress(part.html, part.key));
    return t.content.childElementCount === 1 ? t.content.firstElementChild : null;
  }

  // Puts as much of `want` on the page as one frame allows. Answers false if it can't be
  // done part by part (see the top of this file).
  function step() {
    frame = 0;
    if (!want) return true;
    if (new Set(want.map((p) => p.key)).size !== want.length) return false;
    const wipe = !alive(); // the view holds something else (another tab was drawn): start from empty
    if (wipe) now = [];
    const old = new Map(now.map((p) => [p.key, p]));
    const keys = new Set(want.map((p) => p.key));
    const gone = now.filter((p) => !keys.has(p.key));

    // Which parts need work? (One that's finished and would draw the same is left alone.)
    const jobs = want.map((part) => {
      const was = old.get(part.key);
      return was && was.done && same(part.html, was.html) ? { part: was } : { part, was, work: true };
    });

    // Go down the page, changing parts until the frame is full.
    const room = { spent: 0, most: canWait() ? PER_FRAME : Infinity };
    const next = [];
    let waiting = false;
    let broke = false;
    // Our own elements in the view. Anything else in there (the hidden page heading that
    // ui/app/tab-parts.js adds) is stepped over when checking a part is in its place.
    const ours = new Set(now.map((p) => p.el));
    const apply = () => {
      if (wipe) view.textContent = "";
      for (const p of gone) p.el.remove();
      let prev = null;
      for (const { part, was, work } of jobs) {
        let on = was || part;
        if (work) {
          if (room.spent >= room.most) { // the frame is full: this part waits (what's there stays for now)
            waiting = true;
            if (!was) continue;
            on = { ...was, done: false };
          } else {
            on = redoPart(part, was, room, { make, rules });
            if (!on) {
              broke = true;
              return;
            }
            // Not finished in this frame: the parts below wait their turn.
            if (!on.done) {
              waiting = true;
              room.spent = Math.max(room.spent, room.most);
            }
          }
        }
        // In its place? A part that's new, or that moved, goes right after the one above it.
        if (prev ? nextOfOurs(prev, ours) !== on.el : on.el.parentNode !== view) {
          if (prev) prev.after(on.el);
          else view.prepend(on.el);
        }
        ours.add(on.el);
        prev = on.el;
        next.push(on);
      }
    };
    const touched = wipe ? [view] : [...gone, ...jobs.filter((j) => j.work && j.was).map((j) => j.was)].map((p) => p.el);
    if (touched.length || jobs.some((j) => j.work)) keeping(view, touched, apply);
    else apply();
    if (broke) return false; // the caller draws the whole tab the plain way, over whatever got changed
    now = next;
    if (waiting) frame = requestAnimationFrame(later);
    else want = null;
    busy(view, waiting);
    return true;
  }

  // A step that can't be done, or that trips over something, answers false: the caller then
  // draws the whole tab the plain way, over whatever this step had changed.
  function tryStep() {
    try {
      return step();
    } catch (e) {
      console.error(e);
      return false;
    }
  }
  function later() {
    if (tryStep() !== false) {
      wrote();
      return;
    }
    stop();
    now = [];
    failed(new Error("a part of this tab couldn't be drawn by itself: drawing the tab the plain way"));
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    want = null;
    busy(view, false);
  }

  return {
    // list: [{ key, html }], top to bottom. Answers false when the caller must draw the tab
    // the plain way instead.
    draw(list) {
      if (frame) cancelAnimationFrame(frame);
      want = list;
      if (tryStep() !== false) return true;
      stop();
      now = [];
      return false;
    },
    // The view is being drawn some other way (another tab, the sign-in screen): let go.
    stop() {
      stop();
      now = [];
    },
    // A row was filled in on the page itself (ui/later-rows.js): the saved drawing follows, so
    // the next draw doesn't count it as a change.
    patch(from, to) {
      for (const p of [...now, ...(want || [])]) {
        if (!p.html.includes(from)) continue;
        p.html = p.html.replace(from, () => to);
        p.dressed = null;
      }
    },
    // Is some of the newest drawing still waiting for its frame?
    get busy() { return Boolean(frame); },
  };
}

// The same drawing as what's on the page? A poster's picture arriving adds "ploaded" to the
// HTML (ui/dom.js), but the page already has that class on the element, so it doesn't count.
//
// If you do this: compare the HTML as it is
// Then this happens: every poster that finishes loading makes the next redraw rebuild all of
// Home (~5,000 elements), which froze an old iPhone for over half a second after opening a movie.
const unloaded = (html) => html.replaceAll(" ploaded", "");
export function sameDrawing(html, last) {
  if (html === last) return true;
  if (last == null || html.length - last.length > 8 * 2000 || last.length - html.length > 8 * 2000) return false;
  return unloaded(html) === unloaded(last);
}
