// NOD-461: the Friends tab as a social page, opening anyone's profile from their name or
// picture, and your own display name and drawn profile picture.
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { friendsView } from "../../src/ui/views/friends.js";
import { profileEditView } from "../../src/ui/settings/profile-edit.js";
import { avatar, whoLink, whoTap } from "../../src/ui/dom.js";
import { AVATAR_KEYS, avatarUrlOf, presetOf, AV_BASE } from "../../src/ui/avatars.js";
import { validProfileLook, NAME_MAX } from "../../src/logic/friends/profile-look.js";
import { buildCtx } from "../../src/ui/derive.js";
import { validatePerson } from "../../src/logic/validate.js";

const now = Date.now();
function ctxWith({ friends = ["u_a", "u_b"], names = { u_me: "Titus M", u_a: "Aliyah Burse", u_b: "Sam Rivera" }, pics = {}, ui = {}, canEdit = true } = {}) {
  const person = (doc) => ({ doc: validatePerson({ joinedAt: 1, ...doc }), reviews: {}, sentToMe: [] });
  const people = Object.fromEntries(friends.map((id, i) => [id, { friends: ["u_me"], entries: i === 0 ? { m1: { s: "watched", r: 4, at: now - 1000 } } : {} }]));
  const state = {
    rev: 1, mode: "shared", meId: "u_me",
    me: validatePerson({ joinedAt: 1, friends }), myReviews: {},
    people: new Map(Object.entries(people).map(([id, doc]) => [id, person(doc)])), added: new Map(),
  };
  const profiles = new Map(Object.entries(names).map(([id, name]) => [id, { name, avatarUrl: pics[id] || "" }]));
  return buildCtx({ store: { state, canEditProfile: () => canEdit }, profiles,
    ui: { friend: null, friendLink: "", inviteHidden: false, peopleQ: "", peopleAll: false, feedAll: false, ...ui } });
}
const doc = (html) => new JSDOM(html).window.document;

test("Friends: your card at the top, with your name, counts and Edit profile", () => {
  const d = doc(friendsView(ctxWith()));
  const me = d.querySelector(".fr-me");
  assert.match(me.textContent, /Titus M/);
  assert.match(me.querySelector(".fr-me-stats").textContent, /2 friends/);
  assert.ok(me.querySelector('[data-action="profile-edit"]'), "Edit profile is right there");
  assert.equal(d.querySelector(".sec-h .count"), null, "no lone number next to the buttons (the stray 1)");
  assert.equal(d.querySelectorAll('[data-action="copy-friend-link"]').length, 1, "the friend link button shows once");
});

test("Friends: a row of faces, each opening that friend's profile", () => {
  const d = doc(friendsView(ctxWith()));
  const faces = [...d.querySelectorAll(".fr-row .fr-face")];
  assert.deepEqual(faces.map((f) => f.dataset.friend).sort(), ["u_a", "u_b"]);
  assert.match(faces.find((f) => f.dataset.friend === "u_a").textContent, /Aliyah/);
  assert.ok(faces.find((f) => f.dataset.friend === "u_a").classList.contains("fr-fresh"), "active today: gold ring");
  assert.ok(!faces.find((f) => f.dataset.friend === "u_b").classList.contains("fr-fresh"));
  assert.ok(d.querySelector(".person .fr-go"), "friend rows show they open");
});

test("Friends: one find box narrows your friends too", () => {
  const d = doc(friendsView(ctxWith({ ui: { peopleQ: "sam" } })));
  assert.deepEqual([...d.querySelectorAll("button.person")].map((b) => b.dataset.friend), ["u_b"]);
  const none = doc(friendsView(ctxWith({ ui: { peopleQ: "zzz" } })));
  assert.match(none.body.textContent, /No one called “zzz”/);
});

test("Friends: no friends yet says how to get some, without a second set of buttons", () => {
  const d = doc(friendsView(ctxWith({ friends: [] })));
  assert.ok(d.querySelector(".fr-none"));
  assert.equal(d.querySelector(".invite"), null);
});

test("a name or picture links to the profile only when there's a profile to open", () => {
  const ctx = ctxWith();
  assert.match(whoLink(ctx, "u_a", "Aliyah"), /href="#friends\/u_a"/);
  assert.equal(whoLink(ctx, "u_stranger", "Someone"), "Someone", "not a friend: plain");
  assert.match(whoLink(ctx, "u_me", "You"), /href="#taste"/);
  assert.match(whoTap(ctx, "u_a", "x"), /data-who="u_a"/);
  assert.equal(whoTap(ctx, "u_stranger", "x"), "x");
});

test("drawn pictures: saved as a short https address, drawn by the page", () => {
  assert.ok(AVATAR_KEYS.length >= 8);
  for (const k of AVATAR_KEYS) {
    assert.equal(presetOf(avatarUrlOf(k)), k);
    const svg = avatar({ name: "A", avatarUrl: avatarUrlOf(k) });
    assert.match(svg, /^<svg class="av av-art"/);
    assert.doesNotMatch(svg, /<img|href=/, "nothing fetched from anywhere");
  }
  assert.equal(presetOf(`${AV_BASE}nope`), "");
  assert.match(avatar({ name: "A", avatarUrl: `${AV_BASE}nope` }), /<img/, "an unknown one is just an address");
  assert.match(avatar({ name: "aliyah", avatarUrl: "" }), /initial.*>A</);
  // A picture on any other website is never loaded: it could be used to watch who sees it.
  for (const bad of ["https://evil.example/track.png", "https://lh3.googleusercontent.com.evil.example/a", "http://lh3.googleusercontent.com/a", "javascript:alert(1)"]) {
    const html = avatar({ name: "mallory", avatarUrl: bad });
    assert.doesNotMatch(html, /<img/, bad);
    assert.match(html, /initial.*>M</);
  }
  assert.match(avatar({ name: "g", avatarUrl: "https://lh3.googleusercontent.com/a/ACg8oc_x-Y=s96-c" }), /<img[^>]+referrerpolicy="no-referrer"/);
});

test("display name and picture are checked before saving", () => {
  assert.deepEqual(validProfileLook({ name: "  Titus   M  ", avatarUrl: avatarUrlOf("popcorn") }), { name: "Titus M", avatarUrl: `${AV_BASE}popcorn` });
  assert.equal(validProfileLook({ name: "   " }), null, "empty name");
  assert.equal(validProfileLook({ name: "x".repeat(NAME_MAX + 1) }), null, "too long");
  assert.equal(validProfileLook({ name: "T", avatarUrl: "javascript:alert(1)" }).avatarUrl, "", "only https");
  assert.equal(validProfileLook({ name: "T\u0007" }).name, "T", "control characters dropped");
});

test("Edit profile: name box and picture choices, and no name box where it can't be saved", () => {
  const draft = { tagline: "", bio: "", favs: [], hide: [], accent: "red", favQuery: "", pic: avatarUrlOf("ghost") };
  const d = doc(profileEditView(ctxWith({ pics: { u_me: "https://lh3.googleusercontent.com/me" } }), draft));
  assert.equal(d.querySelector("#pe-name").value, "Titus M");
  const pics = [...d.querySelectorAll("[data-mp-pic]")];
  assert.equal(pics.length, AVATAR_KEYS.length + 2, "initial, sign-in photo, and every drawn one");
  assert.equal(d.querySelector('[data-mp-pic][aria-pressed="true"]').dataset.mpPic, `${AV_BASE}ghost`);
  const cant = doc(profileEditView(ctxWith({ canEdit: false }), draft));
  assert.equal(cant.querySelector("#pe-name"), null);
});
