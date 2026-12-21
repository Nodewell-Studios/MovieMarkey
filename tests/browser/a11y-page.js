// Accessibility checks that real-browser.test.js runs INSIDE the page (Playwright sends their
// text to the browser), like in-page.js. So each one stands alone: it can't use anything from
// this file or from Node.

// Gives every real poster on the screen a plain white picture (the hardest one to read words
// over) and shows the title strip that pointing at a poster shows, so its words can be measured.
// The Home billboard's blurred background, and its big movie art, get the same white picture.
export function whitePosters() {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 8;
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 8, 8);
  const white = canvas.toDataURL("image/png");
  for (const b of document.querySelectorAll(".poster")) {
    if (b.querySelector("img")) continue;
    b.classList.add("img", "ploaded");
    const title = b.querySelector(".pt")?.textContent || "";
    b.insertAdjacentHTML("afterbegin", `<img src="${white}" alt="">`);
    b.insertAdjacentHTML("beforeend", `<span class="po" aria-hidden="true"><b>${title}</b> <span>2001</span></span>`);
  }
  for (const bg of document.querySelectorAll(".hero-bg")) bg.insertAdjacentHTML("afterbegin", `<img src="${white}" alt="">`);
  // The big movie art on computers (ui/movie-art.js): a sharp white backdrop, arrived.
  for (const box of document.querySelectorAll(".hero-backdrop")) box.innerHTML = `<img class="art-in art-now" src="${white}" alt="">`;
  const style = document.createElement("style");
  style.textContent = ".po{opacity:1!important;transition:none!important}";
  document.head.append(style);
  return Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
}

// The words to measure: each element matching `sel` with words of its own, on screen, not
// faded out. Each gets data-words="n"; the answer says its colour, how see-through it is,
// whether it counts as big text (3 to 1 is enough) and the box its letters cover.
export function wordsToMeasure(sel) {
  const out = [];
  for (const el of document.querySelectorAll(sel)) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own.length || el.closest("[inert], [hidden]")) continue;
    const s = getComputedStyle(el);
    if (s.visibility === "hidden" || s.display === "none") continue;
    let see = 1;
    for (let n = el; n; n = n.parentElement) see *= Number(getComputedStyle(n).opacity);
    if (see < 0.1) continue;
    // Only the letters' own box, not the element's: an empty end of a wide box can sit over a
    // button beside it, which isn't behind any letter.
    const range = document.createRange();
    range.setStartBefore(own[0]);
    range.setEndAfter(own[own.length - 1]);
    const r = range.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.top < 0 || r.bottom > innerHeight) continue;
    const size = parseFloat(s.fontSize);
    el.dataset.words = String(out.length);
    out.push({ n: out.length, what: `${String(el.className).split(" ")[0] || el.parentElement.className.split(" ")[0]} "${el.textContent.trim().slice(0, 20)}"`,
      colour: s.color, see, big: size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700), box: { x: r.x, y: r.y, width: r.width, height: r.height } });
  }
  return out;
}

// Makes the words of data-words="n" (and anything inside it) invisible, or shows them again,
// so a picture of the box shows only what is behind them.
export function hideWords([n, hide]) {
  const el = document.querySelector(`[data-words="${n}"]`);
  for (const e of [el, ...el.querySelectorAll("*")]) {
    if (hide) {
      e.style.setProperty("color", "transparent", "important");
      e.style.setProperty("text-shadow", "none", "important");
    }
    else {
      e.style.removeProperty("color");
      e.style.removeProperty("text-shadow");
    }
  }
}

// Contrast between the words' colour and what is behind them, from two pictures of the same box
// (PNGs, as base64): `bare` with the words hidden and `shown` with them. Only the pixels the
// letters actually cover count (the ones that differ), so a rounded badge's corners or the empty
// end of a line can't decide it. The answer is the value 90% of those pixels beat. WCAG's sum.
export async function contrastOver({ bare, shown, colour, see }) {
  const pixels = async (png) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, img.width, img.height).data;
  };
  const [behind, words] = [await pixels(bare), await pixels(shown)];
  const [r, gr, b, a = 1] = colour.match(/[\d.]+/g).map(Number);
  const alpha = a * see;
  const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (x, y, z) => 0.2126 * lin(x) + 0.7152 * lin(y) + 0.0722 * lin(z);
  const all = [];
  for (let i = 0; i < behind.length; i += 4) {
    const moved = Math.abs(words[i] - behind[i]) + Math.abs(words[i + 1] - behind[i + 1]) + Math.abs(words[i + 2] - behind[i + 2]);
    if (moved < 24) continue; // no letter here
    const ink = lum(r * alpha + behind[i] * (1 - alpha), gr * alpha + behind[i + 1] * (1 - alpha), b * alpha + behind[i + 2] * (1 - alpha));
    const back = lum(behind[i], behind[i + 1], behind[i + 2]);
    all.push((Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05));
  }
  if (!all.length) return Infinity;
  all.sort((x, y) => x - y);
  return all[Math.floor(all.length * 0.1)];
}

// For each row or grid of posters side by side: does the right arrow key, pressed on its first
// poster, move the keyboard's cursor to the second? Answers the rows where it doesn't.
export function rowsArrowsSkip() {
  const seen = new Set();
  const stuck = [];
  for (const p of document.querySelectorAll("#view .poster, #sheet .poster")) {
    const strip = p.closest(".row, .grid");
    if (!strip || seen.has(strip) || p.closest(".billboard")) continue;
    seen.add(strip);
    const two = [...strip.querySelectorAll(".poster")].slice(0, 2);
    if (two.length < 2 || Math.abs(two[0].getBoundingClientRect().top - two[1].getBoundingClientRect().top) > 4) continue;
    two[0].focus();
    two[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    if (document.activeElement !== two[1]) stuck.push(`${strip.className.split(" ").join(".")}${strip.id ? `#${strip.id}` : ""}`);
  }
  return stuck;
}

// The control the keyboard is on, and whether it shows a ring (an outline or a box shadow).
// null when the keyboard is on nothing.
export function focusRing() {
  const el = document.activeElement;
  if (!el || el === document.body) return null;
  const now = getComputedStyle(el);
  const ring = (now.outlineStyle !== "none" && parseFloat(now.outlineWidth) > 0) || (now.boxShadow !== "none" && now.boxShadow !== "");
  return { what: `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} "${(el.getAttribute("aria-label") || el.textContent).trim().slice(0, 25)}"`, ring };
}
