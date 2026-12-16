// The little extras on taps: popcorn confetti (src/ui/confetti.js), the sounds made in code
// (src/ui/sound.js), Markey's hop and "celebrated once" (src/ui/effects.js). A pretend canvas
// and a pretend sound maker record what would be drawn and played.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser } from "../helpers/browser.js";

let copy = 0;

// A pretend Web Audio sound maker: counts the tones (oscillators) and noise bursts made.
function fakeAudio({ state = "running", fails = false } = {}) {
  const made = { contexts: 0, tones: 0, noises: 0, resumed: 0, gains: [] };
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime(v) { made.gains.push(v); } });
  const node = (extra = {}) => ({ connect: (next) => next, start() {}, stop() {}, ...extra });
  class AudioContext {
    constructor() {
      if (fails) throw new Error("no sound here");
      made.contexts++;
      this.state = state;
      this.currentTime = 0;
      this.sampleRate = 8000;
      this.destination = {};
    }
    resume() { made.resumed++; return Promise.resolve(); }
    createOscillator() { made.tones++; return node({ type: "", frequency: param() }); }
    createGain() { return node({ gain: param() }); }
    createBuffer(_n, length) { const data = new Float32Array(length); return { getChannelData: () => data }; }
    createBufferSource() { made.noises++; return node({ buffer: null }); }
    createBiquadFilter() { return node({ type: "", Q: { value: 0 }, frequency: param() }); }
  }
  return { AudioContext, made };
}

async function soundWith(t, audio, prefs = {}) {
  const { window } = useBrowser(t, { extra: audio ? { AudioContext: audio.AudioContext } : {} });
  const { setPrefs } = await import("../../src/ui/settings/prefs.js");
  setPrefs({ muted: false, volume: 0.8, ...prefs });
  const sound = await import(`../../src/ui/sound.js?copy=${++copy}`); // its sound maker starts empty
  return { window, sound };
}

test("each sound is made in code: tones for clicks and chimes, noise for the whoosh and pops", async (t) => {
  const audio = fakeAudio();
  const { sound } = await soundWith(t, audio);
  sound.play("click");
  assert.equal(audio.made.tones, 1);
  sound.play("mark");
  sound.play("star");
  sound.play("chime");
  assert.equal(audio.made.tones, 1 + 2 + 1 + 4);
  sound.play("whoosh");
  assert.equal(audio.made.noises, 1);
  sound.play("pop");
  assert.equal(audio.made.noises, 1 + 7, "a pop is seven quick bursts");
  assert.equal(audio.made.contexts, 1, "one sound maker for the whole visit");
  assert.ok(audio.made.gains.includes(0.25 * 0.8), "loudness follows the volume setting");
});

test("nothing plays when muted, at volume 0, for an unknown name, or without Web Audio", async (t) => {
  const audio = fakeAudio();
  const { sound } = await soundWith(t, audio, { muted: true });
  sound.play("click");
  const { setPrefs } = await import("../../src/ui/settings/prefs.js");
  setPrefs({ muted: false, volume: 0 });
  sound.play("click");
  setPrefs({ volume: 0.5 });
  sound.play("toString");
  assert.equal(audio.made.contexts, 0, "not even switched on");
  const none = await soundWith(t, null);
  none.sound.play("click"); // no AudioContext in this browser: quietly nothing
  const broken = fakeAudio({ fails: true });
  (await soundWith(t, broken)).sound.play("click");
  assert.equal(broken.made.tones, 0);
});

test("a sound maker the browser paused is woken up, and one that breaks never breaks the tap", async (t) => {
  const audio = fakeAudio({ state: "suspended" });
  const { sound } = await soundWith(t, audio);
  sound.play("star");
  assert.equal(audio.made.resumed, 1);
  audio.AudioContext.prototype.createOscillator = () => { throw new Error("closed"); };
  assert.doesNotThrow(() => sound.play("click"));
});

test("the first finger on the screen switches the sound maker on, once, unless sound is off", async (t) => {
  const audio = fakeAudio();
  const { window } = await soundWith(t, audio);
  window.document.dispatchEvent(new window.Event("pointerdown"));
  window.document.dispatchEvent(new window.Event("pointerdown"));
  assert.equal(audio.made.contexts, 1);
  const muted = fakeAudio();
  const second = await soundWith(t, muted, { muted: true });
  second.window.document.dispatchEvent(new second.window.Event("pointerdown"));
  assert.equal(muted.made.contexts, 0);
});

// A pretend canvas: records what popcorn() draws. Frames run when the test says so.
function canvasPage(t, { canvas = true, dpr = 1 } = {}) {
  const frames = [];
  const { window } = useBrowser(t, { extra: { requestAnimationFrame: (f) => frames.push(f), devicePixelRatio: dpr } });
  const drawn = { kernels: 0, stars: 0, cleared: 0, scale: null };
  window.HTMLCanvasElement.prototype.getContext = function () {
    if (!canvas) return null;
    return {
      set fillStyle(v) { if (v !== "rgba(120, 60, 20, 0.35)") (v.startsWith("#ff") && v !== "#fff8ea" && v !== "#ffe08a" ? drawn.stars++ : drawn.kernels++); },
      scale: (x, y) => { drawn.scale = [x, y]; }, save() {}, restore() {}, translate() {}, rotate() {},
      beginPath() {}, closePath() {}, lineTo() {}, arc() {}, fill() {}, clearRect: () => { drawn.cleared++; },
    };
  };
  return { window, frames, drawn };
}

test("popcorn bursts on a canvas, falls for 1.6 seconds, then the canvas is gone", async (t) => {
  const { window, frames, drawn } = canvasPage(t);
  const { setPrefs } = await import("../../src/ui/settings/prefs.js");
  setPrefs({ muted: true, reduceMotion: false });
  const { popcorn } = await import(`../../src/ui/confetti.js?copy=${++copy}`);
  popcorn({ x: 10, y: 20, count: 5 });
  const canvas = window.document.querySelector("canvas.confetti");
  assert.ok(canvas, "a canvas on the page");
  assert.equal(canvas.getAttribute("aria-hidden"), "true", "screen readers skip it");
  assert.deepEqual(drawn.scale, [1, 1]);
  popcorn({ count: 5 });
  assert.equal(window.document.querySelectorAll("canvas.confetti").length, 1, "one burst at a time");

  const start = performance.now();
  frames.shift()(start + 16);
  assert.equal(drawn.cleared, 1);
  assert.equal(drawn.kernels, 5, "each kernel: a shadow, then puffs of butter yellow or white");
  assert.equal(frames.length, 1, "asks for the next frame");
  frames.shift()(start + 1700);
  assert.equal(window.document.querySelector("canvas.confetti"), null, "removed when done");
  assert.equal(frames.length, 0);
  popcorn({ count: 1 });
  assert.ok(window.document.querySelector("canvas.confetti"), "a new burst can start");
});

test("finishing a series mixes gold stars into the popcorn", async (t) => {
  const { frames, drawn, window } = canvasPage(t, { dpr: 3 });
  const { setPrefs } = await import("../../src/ui/settings/prefs.js");
  setPrefs({ muted: true, reduceMotion: false });
  const random = t.mock.method(Math, "random", () => 0.1); // every piece is a star (under 0.55)
  const { popcorn } = await import(`../../src/ui/confetti.js?copy=${++copy}`);
  popcorn({ count: 3, stars: true });
  frames.shift()(performance.now() + 16);
  random.mock.restore();
  assert.deepEqual(drawn.scale, [2, 2], "sharp on a high-density screen, capped at 2x so it stays quick");
  assert.equal(window.document.querySelector("canvas").width, window.innerWidth * 2);
  assert.equal(drawn.stars, 3);
  assert.equal(drawn.kernels, 0);
});

test("no popcorn when animations are off or the browser has no canvas", async (t) => {
  const calm = canvasPage(t);
  const { setPrefs } = await import("../../src/ui/settings/prefs.js");
  setPrefs({ muted: true, reduceMotion: true });
  const { popcorn } = await import(`../../src/ui/confetti.js?copy=${++copy}`);
  popcorn();
  assert.equal(calm.window.document.querySelector("canvas"), null);

  const flat = canvasPage(t, { canvas: false });
  setPrefs({ reduceMotion: false });
  const again = await import(`../../src/ui/confetti.js?copy=${++copy}`);
  again.popcorn();
  assert.equal(flat.window.document.querySelector("canvas"), null, "the canvas is taken away again");
  assert.equal(flat.frames.length, 0);
});

test("Markey hops when you mark something, and only when animations are on", async (t) => {
  const { window } = useBrowser(t, { html: '<header class="brand"><span class="markey hop"></span></header>' });
  const { setPrefs } = await import("../../src/ui/settings/prefs.js");
  const { hop, center } = await import("../../src/ui/effects.js");
  const markey = window.document.querySelector(".markey");
  setPrefs({ reduceMotion: true });
  markey.classList.remove("hop");
  hop();
  assert.ok(!markey.classList.contains("hop"));
  setPrefs({ reduceMotion: false });
  hop();
  assert.ok(markey.classList.contains("hop"));
  assert.deepEqual(center(null), {}, "no element: no spot");
  markey.getBoundingClientRect = () => ({ left: 10, top: 20, width: 30, height: 40 });
  assert.deepEqual(center(markey), { x: 25, y: 40 }, "the middle of what was tapped");
});

test("a big moment is celebrated once per device, and still celebrated when storage is blocked", async (t) => {
  const { window } = useBrowser(t);
  const { celebrated } = await import("../../src/ui/effects.js");
  assert.equal(celebrated("five-stars:heat"), false, "first time: celebrate");
  assert.equal(celebrated("five-stars:heat"), true, "second time: already done");
  assert.equal(celebrated("friend:sam"), false);
  assert.deepEqual(JSON.parse(window.localStorage.getItem("moviemarkey:celebrated")), ["five-stars:heat", "friend:sam"]);
  window.localStorage.setItem("moviemarkey:celebrated", "not json");
  assert.equal(celebrated("five-stars:heat"), false, "unreadable: celebrate anyway");
});
