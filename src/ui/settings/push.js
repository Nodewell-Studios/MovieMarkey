// Phone pop-ups on THIS device (NOD-467): the switch at the bottom of the bell.
// Turning it on asks the browser's permission, signs this device up with its push service
// (Google, Apple or Mozilla run these for free) and saves the device's address so the push
// server function knows where to send. site/sw.js shows the pop-ups.
//
// What a device can be:
//   unsupported   this browser can't do pop-ups (the switch isn't shown)
//   ios-install   iPhone/iPad Safari: only works once MovieMarkey is on the Home Screen
//   denied        pop-ups were blocked for this site in the browser's settings
//   off / on      the switch
//
// If you do this: ask for permission the moment the page opens
// Then this happens: browsers punish sites that ask out of nowhere (Chrome hides the ask,
// and people say no). So it's only ever asked after someone presses "Turn on".
import { LIMITS } from "../../logic/limits.js";

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = () => navigator.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
const canPush = () => window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function current() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

// The server's key arrives as base64url text; the browser wants bytes.
function keyBytes(text) {
  const b64 = (text + "=".repeat((4 - (text.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

let serverKey; // undefined = not asked yet, null = pop-ups aren't set up on the server
async function keyOf(store) {
  if (serverKey === undefined) serverKey = await store.pushKey().catch(() => null);
  return serverKey;
}

// Where this device stands. null = don't show the switch at all.
export async function pushStatus(store) {
  try {
    const ios = isIos() && !installed();
    if (!ios && !canPush()) return null;
    if (!(await keyOf(store))) return null; // the server side isn't switched on yet
    if (ios) return "ios-install";
    if (Notification.permission === "denied") return "denied";
    return (await current()) && Notification.permission === "granted" ? "on" : "off";
  } catch { return null; }
}

// Returns "" when it worked, or words saying why not.
export async function turnOnPush(store) {
  try {
    const key = await keyOf(store);
    if (!key) return "Pop-ups aren't available right now.";
    const answer = await Notification.requestPermission();
    if (answer !== "granted") return answer === "denied" ? "Pop-ups are blocked. You can allow them in your browser's site settings." : "";
    const reg = await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    const j = sub.toJSON();
    const saved = await store.savePushDevice({ endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth });
    if (saved !== true) {
      await sub.unsubscribe().catch(() => {});
      return saved === "full" ? LIMITS.pushDevices.says : "Pop-ups didn't turn on. Check your connection and try again.";
    }
    return "";
  } catch {
    return "This browser couldn't turn pop-ups on. Allow notifications for MovieMarkey in its settings, then try again.";
  }
}

export async function turnOffPush(store) {
  try {
    const sub = await current();
    if (!sub) return;
    await store.forgetPushDevice(sub.endpoint);
    await sub.unsubscribe();
  } catch { /* nothing more to do: the server drops devices that stop answering */ }
}

// Signing out: this device stops getting your pop-ups (someone else may sign in on it next).
export async function forgetPush(store) {
  if (!canPush()) return;
  await turnOffPush(store);
}
