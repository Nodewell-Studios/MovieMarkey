// The Share card page's taps (the page is ui/views/share-card.js): the shape, time, name,
// switches and glow, painting the picture after every change, and Save / Copy / Share.
//
// Every redraw of the page makes a brand new, blank canvas (the page's HTML is replaced),
// so the card is painted again after each one. That's what the watcher at the bottom does.
import { posterUrl } from "../dom.js";
import { drawShareCard, CARD_FONTS } from "./share-card-draw.js";
import { cardFor, cardState } from "../views/share-card.js";
import { cardFileName, cleanName, CARD_PARTS, NAME_MAX } from "../../logic/share-card.js";

// Poster pictures for the card, by address. A canvas may only be saved as a picture when
// every image painted on it was fetched "with permission" (crossOrigin). TMDB allows
// that; if a poster still fails to load, the card paints the drawn poster instead.
//
// If you do this: paint the poster <img> tags already on the page
// Then this happens: the browser marks the canvas as "tainted" and Save, Copy and Share
// all fail with a security error.
const pictures = new Map(); // url -> { img, ok }
function pictureFor(id, repaint) {
  const url = posterUrl(id, "w780");
  if (!url || typeof Image !== "function") return null;
  let p = pictures.get(url);
  if (!p) {
    const img = new Image();
    p = { img, ok: false };
    pictures.set(url, p);
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      p.ok = true;
      repaint();
    };
    img.onerror = () => {
      p.ok = false;
    };
    img.src = url;
  }
  return p.ok ? p.img : null;
}

// ---- Save picture, Copy and Share ----
// The finished picture as a PNG file.
const pngOf = (paint) => new Promise((resolve, reject) => {
  const canvas = document.getElementById("sc-canvas");
  if (!canvas?.toBlob) {
    reject(new Error("no canvas"));
    return;
  }
  paint(); // make sure what's saved is the latest choices
  try {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("empty picture"))), "image/png");
  } catch (e) {
    reject(e);
  }
});
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function act(what, { getCtx, toast, paint }) {
  const { card, st } = cardFor(getCtx());
  if (!card.enough) return;
  const name = cardFileName(card, st.shape);
  let blob;
  try {
    blob = await pngOf(paint);
  } catch {
    toast("Couldn't make the picture. Try again.");
    return;
  }
  if (what === "share") {
    try {
      const file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "My MovieMarkey card" });
        return;
      }
    } catch (e) {
      if (e?.name === "AbortError") return; // you closed the share menu: nothing to say
    }
    download(blob, name); // this browser can't share a picture: save it instead
    toast("Saved the picture, ready to send");
    return;
  }
  if (what === "copy") {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      toast("Picture copied");
    }
    catch { toast("Couldn't copy. Use Save picture instead."); }
    return;
  }
  download(blob, name);
  toast("Picture saved");
}

export function bindShareCard({ ui, render, toast, getCtx }) {
  const onPage = () => ui.tab === "share";
  let queued = false;

  function paint() {
    queued = false;
    if (!onPage()) return;
    const canvas = document.getElementById("sc-canvas");
    if (!canvas) return;
    let g = null;
    try {
      g = canvas.getContext("2d");
    } catch { /* no canvas here */ }
    if (!g) return;
    const { card, st, accent } = cardFor(getCtx());
    if (!card.enough) return;
    const images = new Map();
    for (const p of card.posters?.items || []) {
      const img = pictureFor(p.id, schedule);
      if (img) images.set(p.id, img);
    }
    try {
      drawShareCard(g, card, { shape: st.shape, accent, images });
    } catch (e) {
      console.error(e);
    }
  }
  function schedule() {
    if (queued) return;
    queued = true;
    (window.requestAnimationFrame || setTimeout)(paint);
  }

  // The card's fonts must be ready before painting, or it's drawn in a stand-in font.
  let fontsAsked = false;
  function askFonts() {
    if (fontsAsked) return;
    fontsAsked = true;
    try {
      Promise.all(CARD_FONTS.map((f) => document.fonts.load(f))).then(schedule, () => {});
    } catch { /* old browser: stand-in fonts */ }
  }

  try {
    const view = document.getElementById("view");
    if (view) new MutationObserver(() => {
      if (onPage()) {
        askFonts();
        schedule();
      }
    }).observe(view, { childList: true });
  } catch { /* very old browser: no picture, the switches still show */ }

  document.addEventListener("click", (ev) => {
    if (!onPage()) return;
    const t = ev.target.closest("[data-sc-shape],[data-sc-year],[data-sc-accent],[data-sc-do]");
    if (!t) return;
    const st = cardState(ui, getCtx().state.me.profile);
    if (t.dataset.scShape) {
      st.shape = t.dataset.scShape;
      render();
      return;
    }
    if (t.dataset.scYear) {
      st.year = t.dataset.scYear === "all" ? null : Number(t.dataset.scYear);
      render();
      return;
    }
    if (t.dataset.scAccent) {
      st.accent = t.dataset.scAccent;
      render();
      return;
    }
    if (t.dataset.scDo && !t.disabled) act(t.dataset.scDo, { getCtx, toast, paint });
  });
  document.addEventListener("change", (ev) => {
    if (!onPage()) return;
    const key = ev.target?.dataset?.scPart;
    if (!key || !CARD_PARTS.some((p) => p.key === key)) return;
    cardState(ui, getCtx().state.me.profile).parts[key] = Boolean(ev.target.checked);
    render();
  });
  // Typing the name repaints the picture only. A full redraw on every letter isn't needed.
  document.addEventListener("input", (ev) => {
    if (!onPage() || ev.target?.id !== "sc-name") return;
    cardState(ui, getCtx().state.me.profile).name = cleanName(ev.target.value).slice(0, NAME_MAX);
    schedule();
  });
}
