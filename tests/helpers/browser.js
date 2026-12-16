// A pretend browser (jsdom) for tests that call a screen's code straight from src/ui, without
// building and opening the whole page. The coverage count credits the lines these tests run,
// the same as a page test (scripts/src-coverage.mjs).
//
//   const { window, document } = useBrowser(t, { url: "https://moviemarkey.com/#home" });
//   const { bindContact } = await import("../../src/ui/contact.js");
//
// It puts window, document and the rest on globalThis, where src/ui looks for them, and takes
// them off again when the test ends (t.after). extra: more globals for this test, such as a
// pretend AudioContext; they go on window too, since the code reads some as window.X.
//
// If you do this: import a src/ui file at the top of the test file, before useBrowser()
// Then this happens: a file that reads document while loading throws "document is not
// defined". Import it inside the test, after useBrowser(), with await import(...).
//
// If you do this: run two tests at once that both call useBrowser()
// Then this happens: they share one globalThis, and the second one's page replaces the first's.
// Node runs a file's tests one after another unless told otherwise, which is what this needs.
import { JSDOM, VirtualConsole } from "jsdom";

const NAMES = ["window", "document", "location", "history", "navigator", "localStorage", "sessionStorage", "CSS",
  "HTMLElement", "Element", "Node", "Event", "KeyboardEvent", "MouseEvent", "PointerEvent", "CustomEvent", "InputEvent",
  "MutationObserver", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "matchMedia", "devicePixelRatio", "innerWidth", "innerHeight"];

export function useBrowser(t, { url = "https://moviemarkey.com/", html = "<!doctype html><body></body>", extra = {} } = {}) {
  // jsdom can't reload or leave the page ("Not implemented"); the code under test may try. Other
  // page errors still show.
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => { if (!/Not implemented/.test(e.message)) console.error(e); });
  const dom = new JSDOM(html, { url, pretendToBeVisual: true, virtualConsole });
  const { window } = dom;
  window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  window.CSS ??= { escape: (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`) };
  for (const [k, v] of Object.entries(extra)) window[k] = v;

  const before = new Map();
  for (const name of [...NAMES, ...Object.keys(extra)]) {
    before.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    const value = name === "window" ? window : name in extra ? extra[name] : window[name];
    Object.defineProperty(globalThis, name, { value: typeof value === "function" && !/^[A-Z]/.test(name) ? value.bind(window) : value, configurable: true, writable: true, enumerable: true });
  }
  t.after(() => {
    for (const [name, had] of before) {
      if (had) Object.defineProperty(globalThis, name, had);
      else delete globalThis[name];
    }
    window.close();
  });
  return { window, document: window.document, dom };
}

// A key press the way a person makes one: on the element, bubbling up to window.
export const press = (el, key, more = {}) => el.dispatchEvent(new el.ownerDocument.defaultView.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));

// A tap (a click event that bubbles), on an element or the first match of a selector.
export const tap = (doc, target) => {
  const el = typeof target === "string" ? doc.querySelector(target) : target;
  if (!el) throw new Error(`nothing on the page matches ${target}`);
  el.click();
  return el;
};

// Typing into a box: sets its value and sends the input event the page listens for.
export const type = (el, text) => {
  el.value = text;
  el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", { bubbles: true }));
};
