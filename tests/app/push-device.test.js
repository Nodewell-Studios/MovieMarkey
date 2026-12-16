// The phone pop-ups switch on THIS device (src/ui/settings/push.js): what the bell's switch shows, and
// what Turn on / Turn off do with the browser's permission, its push service and the server.
// The browser parts (service worker, push service, permission) are pretend ones.
import test from "node:test";
import assert from "node:assert/strict";
import { useBrowser } from "../helpers/browser.js";

const KEY = "BAEC-_w"; // base64url for the bytes 4, 1, 2, 251, 252 (a real key is 65 bytes)
let copy = 0;

// A browser that can do pop-ups. sub: this device's sign-up with the push service (null: none yet).
function pushBrowser(t, { permission = "default", answer = "granted", sub = null, ua = "Mozilla/5.0 (X11; Linux x86_64)", supported = true, standalone = false } = {}) {
  const log = [];
  const signup = (endpoint) => ({
    endpoint,
    toJSON: () => ({ endpoint, keys: { p256dh: "pub-key", auth: "secret" } }),
    unsubscribe: async () => { log.push(["unsubscribe", endpoint]); return true; },
  });
  let current = sub && signup(sub);
  const reg = {
    pushManager: {
      getSubscription: async () => current,
      subscribe: async (options) => { log.push(["subscribe", [...options.applicationServerKey], options.userVisibleOnly]); current = signup("https://push.example/new"); return current; },
    },
  };
  const Notification = { permission, requestPermission: async () => { log.push(["ask"]); Notification.permission = answer; return answer; } };
  const extra = supported ? { Notification, PushManager: class {} } : {};
  const { window } = useBrowser(t, { extra });
  Object.defineProperty(window, "isSecureContext", { value: true });
  Object.defineProperty(window.navigator, "userAgent", { value: ua });
  if (standalone) Object.defineProperty(window.navigator, "standalone", { value: true });
  if (supported) {
    Object.defineProperty(window.navigator, "serviceWorker", { value: {
      getRegistration: async () => (current !== undefined ? reg : undefined),
      register: async (file) => { log.push(["register", file]); return reg; },
      ready: Promise.resolve(reg),
    } });
  }
  return { log, Notification };
}

// The store's side: the server's key, and saving or forgetting this device.
function pushStore({ key = KEY, saves = true } = {}) {
  const calls = [];
  return {
    calls,
    pushKey: typeof key === "function" ? key : async () => key,
    savePushDevice: async (device) => { calls.push(["save", device]); return saves; },
    forgetPushDevice: async (endpoint) => { calls.push(["forget", endpoint]); },
  };
}

// push.js remembers the server's key once asked, so each test loads its own fresh copy.
const freshPush = () => import(`../../src/ui/settings/push.js?copy=${++copy}`);

test("the switch isn't shown when the browser can't do pop-ups or the server has no key", async (t) => {
  pushBrowser(t, { supported: false });
  assert.equal(await (await freshPush()).pushStatus(pushStore()), null, "no service worker or PushManager");
});

test("the switch isn't shown when the server's key can't be had", async (t) => {
  pushBrowser(t);
  assert.equal(await (await freshPush()).pushStatus(pushStore({ key: null })), null, "pop-ups aren't set up on the server");
  assert.equal(await (await freshPush()).pushStatus(pushStore({ key: async () => { throw new Error("offline"); } })), null, "the key couldn't be fetched");
});

test("an iPhone shows 'add to Home Screen first' until MovieMarkey is installed there", async (t) => {
  pushBrowser(t, { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", supported: false });
  assert.equal(await (await freshPush()).pushStatus(pushStore()), "ios-install");
});

test("an iPhone with MovieMarkey on the Home Screen gets the ordinary switch", async (t) => {
  pushBrowser(t, { ua: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", standalone: true });
  assert.equal(await (await freshPush()).pushStatus(pushStore()), "off");
});

test("the switch reads blocked, off or on from the permission and this device's sign-up", async (t) => {
  const browser = pushBrowser(t, { permission: "denied" });
  const push = await freshPush();
  assert.equal(await push.pushStatus(pushStore()), "denied");
  browser.Notification.permission = "granted";
  assert.equal(await push.pushStatus(pushStore()), "off", "allowed, but this device never signed up");
});

test("a device that signed up and is allowed shows on", async (t) => {
  pushBrowser(t, { permission: "granted", sub: "https://push.example/me" });
  assert.equal(await (await freshPush()).pushStatus(pushStore()), "on");
});

test("Turn on asks first, signs this device up with the server's key, and saves its address", async (t) => {
  const { log } = pushBrowser(t);
  const store = pushStore();
  assert.equal(await (await freshPush()).turnOnPush(store), "", "it worked");
  assert.deepEqual(log, [["ask"], ["register", "sw.js"], ["subscribe", [4, 1, 2, 251, 252], true]]);
  assert.deepEqual(store.calls, [["save", { endpoint: "https://push.example/new", p256dh: "pub-key", auth: "secret" }]]);
});

test("Turn on reuses this device's sign-up when it already has one", async (t) => {
  const { log } = pushBrowser(t, { permission: "granted", sub: "https://push.example/old" });
  const store = pushStore();
  assert.equal(await (await freshPush()).turnOnPush(store), "");
  assert.ok(!log.some(([what]) => what === "subscribe"), "no second sign-up");
  assert.equal(store.calls[0][1].endpoint, "https://push.example/old");
});

test("Turn on says why when pop-ups are blocked, and says nothing when the ask is just dismissed", async (t) => {
  pushBrowser(t, { answer: "denied" });
  assert.match(await (await freshPush()).turnOnPush(pushStore()), /blocked\. You can allow them in your browser's site settings/);
  pushBrowser(t, { answer: "default" });
  assert.equal(await (await freshPush()).turnOnPush(pushStore()), "");
});

test("Turn on undoes the sign-up when the server couldn't save it", async (t) => {
  const { log } = pushBrowser(t);
  assert.match(await (await freshPush()).turnOnPush(pushStore({ saves: false })), /didn't turn on\. Check your connection/);
  assert.deepEqual(log.at(-1), ["unsubscribe", "https://push.example/new"]);
});

test("Turn on with no server key, or a browser that fails, says so in words", async (t) => {
  pushBrowser(t);
  assert.equal(await (await freshPush()).turnOnPush(pushStore({ key: null })), "Pop-ups aren't available right now.");
  const browser = pushBrowser(t);
  browser.Notification.requestPermission = async () => { throw new Error("not allowed here"); };
  assert.equal(await (await freshPush()).turnOnPush(pushStore()), "This browser couldn't turn pop-ups on. Allow notifications for MovieMarkey in its settings, then try again.");
});

test("Turn off forgets this device on the server and leaves the push service", async (t) => {
  const { log } = pushBrowser(t, { permission: "granted", sub: "https://push.example/me" });
  const store = pushStore();
  await (await freshPush()).turnOffPush(store);
  assert.deepEqual(store.calls, [["forget", "https://push.example/me"]]);
  assert.deepEqual(log, [["unsubscribe", "https://push.example/me"]]);
});

test("Turn off with nothing signed up, or a server that fails, ends quietly", async (t) => {
  pushBrowser(t);
  const store = pushStore();
  await (await freshPush()).turnOffPush(store);
  assert.deepEqual(store.calls, [], "nothing to forget");
  pushBrowser(t, { sub: "https://push.example/me" });
  await (await freshPush()).turnOffPush({ forgetPushDevice: async () => { throw new Error("offline"); } });
});

test("signing out turns pop-ups off on this device, and skips browsers that can't do them", async (t) => {
  pushBrowser(t, { sub: "https://push.example/me" });
  const store = pushStore();
  await (await freshPush()).forgetPush(store);
  assert.deepEqual(store.calls, [["forget", "https://push.example/me"]]);
  pushBrowser(t, { supported: false });
  const none = pushStore();
  await (await freshPush()).forgetPush(none);
  assert.deepEqual(none.calls, []);
});
