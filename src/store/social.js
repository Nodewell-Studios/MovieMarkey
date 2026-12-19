// You and your friends: Find by name and Block, sending a movie, movie notes, reactions and
// movie nights. Each answers false (or what went wrong, in plain words) when it can't happen.
import { isSafeId, text as cleanText } from "../logic/validate.js";
import { checkNight } from "../logic/friends/nights.js";
import { kindOf, tapResult, myReaction } from "../logic/friends/reactions.js";
import { WORDS_MSG, wordProblem } from "../logic/words.js";
import { LIMITS, fullSays } from "../logic/limits.js";
import { blockHandle } from "../logic/friends/public-profile.js";

// Blocking also gives your public profile link a new name (NOD-539), so a copy of the link
// the person you blocked has stops working. The public page works without signing in, so
// the database can't tell who is looking: a new name is the only way to shut them out.
// Answers the new name, null (your link is off) or false (couldn't: the toast says so).
//
// If you do this: take this out
// Then this happens: someone you blocked who has your link still sees your first name,
// and the privacy policy's block promise is untrue. tests/app/block-and-find.test.js fails.
async function freshLink({ adapter, state }) {
  if (!adapter?.readPublic || !adapter.savePublic) return null;
  let row;
  try {
    row = await adapter.readPublic(state.meId);
  } catch { return false; }
  if (!row) return null;
  for (let tries = 0; tries < 5; tries++) { // a name someone has, or a rude-word ending: try another
    const handle = blockHandle(row.handle);
    try {
      await adapter.savePublic(state.meId, { ...row, handle });
      return handle;
    } catch { /* next try */ }
  }
  return false;
}

export function socialMethods(core) {
  return { ...friendMethods(core), ...nightMethods(core) };
}

function friendMethods(core) {
  const { state, emit, problem, retryOnce, canChange, changeMe } = core;
  return {
    // Find by name and Block (NOD-465). findPeople answers { ok, people, code }.
    canBlock: () => Boolean(core.adapter?.block) && state.mode === "shared",
    async findPeople(q) {
      const text = String(q || "").trim().slice(0, LIMITS.findName.max);
      if (!core.adapter?.findPeople || text.length < 3) return { ok: true, people: [] };
      try {
        const blocked = new Set(state.blocked.map((b) => b.id));
        const people = (await core.adapter.findPeople(text)).filter((p) => p.id !== state.meId && !blocked.has(p.id));
        return { ok: true, people };
      } catch (e) { return { ok: false, people: [], code: e?.code || "unavailable" }; }
    },
    // Blocking also takes them off your friends list, so the next save doesn't ask again.
    // Answers true, false, or "full" when you've blocked the most there can be (the note at
    // the top says so, as for every save the database turns down for that).
    async block(id) {
      if (!canChange() || !core.adapter?.block || !id || id === state.meId) return false;
      try {
        await core.adapter.block(id);
      } catch (e) {
        if (e?.code !== "full") return false;
        problem(e);
        return "full";
      }
      state.blocked = [...state.blocked.filter((b) => b.id !== id), { id, at: Date.now() }];
      const me = state.me;
      if (me.friends.includes(id) || me.ignored.includes(id)) changeMe({ friends: me.friends.filter((x) => x !== id), ignored: me.ignored.filter((x) => x !== id) });
      state.linkAfterBlock = await freshLink(core);
      emit();
      return true;
    },
    async unblock(id) {
      if (!canChange() || !core.adapter?.unblock) return false;
      try {
        await core.adapter.unblock(id);
      } catch {
        return false;
      }
      state.blocked = state.blocked.filter((b) => b.id !== id);
      emit();
      return true;
    },

    async sendRec(to, movieId, note) {
      if (!canChange() || state.mode !== "shared" || !isSafeId(movieId) || !state.people.has(to)) return false;
      try {
        await retryOnce(() => core.adapter.sendRec(state.meId, { to, movieId, note: String(note || "").slice(0, LIMITS.sendNote.max), at: Date.now() }, { title: core.titleOf(movieId) }));
        return true;
      } catch (e) {
        problem(e);
        return false;
      }
    },

    // Movie notes: reply under a sent movie. `recKey` is the id the screens use
    // ("<sender>:<its own id>"); the database wants the part after the colon.
    //
    // If you do this: send a reply under a sent movie you're not on
    // Then this happens: the database refuses it, and "That didn't send" shows.
    async sendReply(recKey, words) {
      const recId = String(recKey || "").split(":").pop();
      const t = String(words || "").trim().slice(0, LIMITS.reply.max);
      if (!canChange() || state.mode !== "shared" || !core.adapter.sendReply || !recId || !t) return false;
      try {
        await retryOnce(() => core.adapter.sendReply(state.meId, { recId, text: t, at: Date.now() }));
        return true;
      } catch (e) {
        problem(e);
        return false;
      }
    },
    async deleteReply(replyId) {
      if (!canChange() || !core.adapter.deleteReply) return false;
      const mine = [...state.replies.values()].flat().find((r) => r.id === replyId && r.from === state.meId);
      if (!mine) return false;
      try {
        await retryOnce(() => core.adapter.deleteReply(state.meId, replyId));
        // Gone from the screen right away; the live update confirms it.
        state.replies = new Map([...state.replies].map(([k, v]) => [k, v.filter((r) => r.id !== replyId)]));
        emit();
        return true;
      } catch (e) {
        problem(e);
        return false;
      }
    },

    // ---- reactions ----
    // Tap an emoji on a friend's update: adds it, swaps it for another, or (same emoji
    // again) takes it away. Shown at once; put back as it was if the database says no.
    //
    // If you do this: send a refused reaction through problem()
    // Then this happens: one reaction the database turned down (say the friend just took
    // that movie off) stops the whole site saving. A reaction failing only says so itself
    // (false), unless you've left the most there can be ("full": the note says it, and a full
    // table never stops anything else saving).
    async react(owner, movieId, target, kind) {
      if (!canChange() || !state.canReact || !core.adapter.react || !kindOf(kind) || !["mark", "review"].includes(target)) return false;
      if (!isSafeId(movieId) || !owner || owner === state.meId || !state.people.has(owner)) return false;
      const before = state.reactions;
      const current = myReaction(before, state.meId, owner, movieId, target);
      const what = tapResult(current, kind);
      const r = { from: state.meId, to: owner, movieId, target, kind, at: Date.now() };
      const others = before.filter((x) => x !== current);
      state.reactions = what === "remove" ? others : [...others, r];
      emit();
      try {
        await retryOnce(() => (what === "remove" ? core.adapter.unreact(state.meId, r) : core.adapter.react(state.meId, r)));
        return what;
      } catch (e) {
        state.reactions = before;
        if (e?.code !== "full") {
          emit();
          return false;
        }
        problem(e);
        return "full";
      }
    },
  };
}

// Movie nights.
function nightMethods(core) {
  const { state, emit, problem, retryOnce, canChange } = core;
  return {
    // Plan one: a movie, a time, a note and the friends to invite. Returns "" when it's
    // saved, or what went wrong in plain words.
    async planNight({ movieId, at, note, invite }) {
      if (!canChange() || !state.nightsOn) return "Movie nights can't be saved right now.";
      if (!isSafeId(movieId)) return "That movie can't be planned.";
      const friends = (state.me.friends || []).filter((id) => state.people.get(id)?.doc.friends?.includes(state.meId));
      const list = [...new Set(invite || [])];
      const wrong = checkNight({ at, invite: list, friends }) || wordProblem(note);
      if (wrong) return wrong;
      const night = { id: crypto.randomUUID(), movieId, at, note: cleanText(String(note || ""), LIMITS.nightNote.max).trim(), invite: list };
      try {
        await retryOnce(() => core.adapter.planNight(state.meId, night, { title: core.titleOf(movieId) }));
        return "";
      } catch (e) {
        if (e?.code === "words") return WORDS_MSG;
        if (e?.code === "full") return fullSays(e.table);
        if (e?.code === "invalid_argument") return "That night couldn't be saved. Check everyone you picked is still your friend, then try again.";
        problem(e);
        return "That night didn't save. Check your connection and try again.";
      }
    },
    // Your answer to an invite: "going", "no" (can't make it) or "invited" (undecided again).
    async replyNight(nightId, reply) {
      if (!canChange() || !["going", "no", "invited"].includes(reply)) return false;
      const before = state.nights;
      // Shown straight away; put back if the save fails.
      state.nights = before.map((n) => (n.id !== nightId ? n : { ...n, invites: n.invites.map((i) => (i.person === state.meId ? { ...i, reply } : i)) }));
      emit();
      try {
        await retryOnce(() => core.adapter.replyNight(state.meId, nightId, reply));
        return true;
      }
      catch (e) {
        state.nights = before;
        problem(e);
        return false;
      }
    },
    async cancelNight(nightId) {
      if (!canChange() || !state.nights.some((n) => n.id === nightId && n.host === state.meId)) return false;
      const before = state.nights;
      state.nights = before.filter((n) => n.id !== nightId);
      emit();
      try {
        await retryOnce(() => core.adapter.cancelNight(state.meId, nightId));
        return true;
      }
      catch (e) {
        state.nights = before;
        problem(e);
        return false;
      }
    },
    // The night's chat: short text only, seen by the host and the people invited.
    async sayInNight(nightId, words) {
      const said = cleanText(String(words || ""), LIMITS.nightChat.max).trim();
      if (!canChange() || !said || !state.nights.some((n) => n.id === nightId)) return false;
      try {
        await retryOnce(() => core.adapter.sayInNight(state.meId, nightId, said));
        return true;
      }
      catch (e) {
        problem(e);
        return false;
      }
    },
    async unsayInNight(nightId, commentId) {
      const night = state.nights.find((n) => n.id === nightId);
      if (!canChange() || !night?.comments.some((c) => c.id === commentId && c.person === state.meId)) return false;
      const before = state.nights;
      state.nights = before.map((n) => (n.id !== nightId ? n : { ...n, comments: n.comments.filter((c) => c.id !== commentId) }));
      emit();
      try {
        await retryOnce(() => core.adapter.unsayInNight(state.meId, commentId));
        return true;
      }
      catch (e) {
        state.nights = before;
        problem(e);
        return false;
      }
    },
  };
}
