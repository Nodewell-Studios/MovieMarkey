// Your account's extras: Copy my data, Import from Letterboxd's reviews, the public profile
// link, your name and picture, phone pop-ups on this device, feedback and Contact us. Each answers { ok, code } or false
// when it can't happen, and none of them stop the rest of the site saving.
import { validFeedback, validContact } from "../logic/feedback.js";
import { validProfileLook } from "../logic/profile-look.js";
import { validateReview, isSafeId } from "../logic/validate.js";

export function accountMethods(core) {
  return { ...importMethods(core), ...extraMethods(core) };
}

function importMethods(core) {
  const { state, emit, problem, retryOnce, canChange, pendingReviews } = core;
  return {
    // Import from Letterboxd (logic/letterboxd.js made the plan; this saves it).
    // The movies are one save. Reviews are saved one at a time, so `onProgress(done, total)`
    // lets the screen show how far along it is. Returns how many reviews were saved and
    // which movies they were for (so Undo can take exactly those back).
    //
    // If you do this: stop at the first review that fails and say nothing
    // Then this happens: the screen says "done" with half the reviews missing. So it stops,
    // and tells the caller how many made it.
    async importReviews(list, onProgress = () => {}) {
      if (!canChange()) return { ok: false, saved: [] };
      const saved = [];
      let ok = true;
      for (const { movieId, review: raw } of list) {
        const review = validateReview(raw);
        if (!isSafeId(movieId) || !review || state.myReviews[movieId] || state.me.entries[movieId]?.s !== "watched") {
          onProgress(saved.length, list.length);
          continue;
        }
        pendingReviews[movieId] = review;
        try {
          await retryOnce(() => core.adapter.saveReview(state.meId, movieId, review));
        }
        catch (e) {
          delete pendingReviews[movieId];
          problem(e);
          ok = false;
          break;
        }
        state.myReviews = { ...state.myReviews, [movieId]: review };
        delete pendingReviews[movieId];
        saved.push(movieId);
        onProgress(saved.length, list.length);
      }
      emit();
      return { ok, saved };
    },
  };
}

function extraMethods(core) {
  const { state, canChange } = core;
  return {
    // Everything saved about you, for "Copy my data" and the move to v2.
    // `me` and `reviews` are already in memory. The rest (your name, email and photo,
    // recommendations you sent, linked TVs...) is fetched by the core.adapter when you ask.
    // If that fetch fails you still get me + reviews, with couldNotRead saying what's missing.
    async exportMine() {
      const base = { exportedAt: new Date().toISOString(), me: state.me, reviews: state.myReviews };
      if (!core.adapter?.exportExtras || !state.meId) return base;
      try {
        return { ...base, ...(await core.adapter.exportExtras(state.meId)) };
      } catch {
        return { ...base, couldNotRead: ["everything except me and reviews"] };
      }
    },

    // The public profile link (NOD-443), website only. readPublic: your row or null.
    // savePublic / removePublic answer { ok, code }; code "taken" = someone has that handle.
    async readPublic() {
      if (!core.adapter?.readPublic || !state.meId) return null;
      return core.adapter.readPublic(state.meId);
    },
    async savePublic(row) {
      if (!canChange() || !core.adapter?.savePublic) return { ok: false, code: "unavailable" };
      try {
        await core.adapter.savePublic(state.meId, row);
        return { ok: true };
      } catch (e) {
        return { ok: false, code: e?.code || "unavailable" };
      }
    },
    async removePublic() {
      if (!canChange() || !core.adapter?.deletePublic) return { ok: false, code: "unavailable" };
      try {
        await core.adapter.deletePublic(state.meId);
        return { ok: true };
      } catch (e) {
        return { ok: false, code: e?.code || "unavailable" };
      }
    },

    // Your display name and picture (NOD-461): the profiles table that
    // friends read your name from. Answers { ok, code }; code "invalid" = an empty name.
    canEditProfile: () => Boolean(core.adapter?.saveProfile),
    async saveProfile(raw) {
      const p = validProfileLook(raw);
      if (!p) return { ok: false, code: "invalid" };
      if (!canChange() || !core.adapter?.saveProfile) return { ok: false, code: "unavailable" };
      try {
        await core.adapter.saveProfile(state.meId, p);
        return { ok: true, profile: p };
      } catch (e) {
        return { ok: false, code: e?.code || "unavailable" };
      }
    },
    // The photo from the account you signed in with (Google), so you can go back to it.
    async signInPhoto() {
      try {
        return (await core.adapter?.signInPhoto?.()) || "";
      } catch {
        return "";
      }
    },

    // Feedback for the MovieMarkey team (NOD-458). Answers { ok, code }:
    // code "limit" = 5 already sent today, "invalid" = no stars picked.
    canFeedback: () => Boolean(core.adapter?.sendFeedback),

    // ---- phone pop-ups on this device (ui/push.js, migration 0019) ----
    async pushKey() {
      if (state.mode !== "shared" || !core.adapter?.pushKey) return null;
      return core.adapter.pushKey();
    },
    async savePushDevice(sub) {
      if (!canChange() || state.mode !== "shared" || !core.adapter?.savePushDevice) return false;
      try {
        await core.adapter.savePushDevice(state.meId, sub);
        return true;
      } catch (e) {
        // The database's own "at most 10 devices" (migration 0019) answers push_limit.
        return /push_limit/.test(String(e?.message)) ? "full" : false;
      }
    },
    async forgetPushDevice(endpoint) {
      if (!state.meId || !core.adapter?.forgetPushDevice) return;
      try {
        await core.adapter.forgetPushDevice(state.meId, endpoint);
      } catch { /* gone already, or offline: the server drops dead devices itself */ }
    },

    async sendFeedback(raw) {
      const fb = validFeedback(raw);
      if (!fb) return { ok: false, code: "invalid" };
      if (!canChange() || !core.adapter?.sendFeedback || !state.meId) return { ok: false, code: "unavailable" };
      try {
        await core.adapter.sendFeedback(state.meId, fb);
        return { ok: true };
      } catch (e) {
        return { ok: false, code: e?.code === "limit" ? "limit" : "unavailable" };
      }
    },

    // Contact us (NOD-468): a bug, suggestion or question for the team. Same answers as sendFeedback.
    canContact: () => Boolean(core.adapter?.sendContact),
    async sendContact(raw) {
      const c = validContact(raw);
      if (!c) return { ok: false, code: "invalid" };
      if (!canChange() || !core.adapter?.sendContact || !state.meId) return { ok: false, code: "unavailable" };
      try {
        await core.adapter.sendContact(state.meId, c);
        return { ok: true };
      } catch (e) {
        return { ok: false, code: e?.code === "limit" ? "limit" : "unavailable" };
      }
    },
  };
}
