// Reviews and what friends sent you: each person's are read live, two subscriptions each, for
// at most MAX_PEOPLE people. Your own review saves on its own, straight away.
import { validatePerson, validateReview, validateRec, isSafeId } from "../logic/validate.js";
import { MAX_PEOPLE } from "../logic/friends/friends.js";

export const emptyMe = () => validatePerson({});

export function createReviews(core) {
  const { state, emit, problem, retryOnce, canChange } = core;
  const watching = new Set();
  function person(id) {
    if (!state.people.has(id)) state.people.set(id, { doc: emptyMe(), reviews: {}, sentToMe: [] });
    return state.people.get(id);
  }
  function watchPerson(id) {
    if (watching.has(id) || watching.size >= MAX_PEOPLE) return;
    watching.add(id);
    const isMe = id === state.meId;
    core.adapter.watchReviews(id, (rows) => {
      const reviews = {};
      for (const { id: movieId, data } of rows) {
        const r = isSafeId(movieId) && validateReview(data);
        if (r) reviews[movieId] = r;
      }
      if (isMe) state.myReviews = { ...reviews, ...pendingReviews };
      else person(id).reviews = reviews;
      emit();
    });
    if (!isMe) {
      core.adapter.watchSentTo(id, state.meId, (rows) => {
        person(id).sentToMe = rows
          .map(({ id: recId, data }) => validateRec(data, `${id}:${recId}`, id))
          .filter((r) => r && r.to === state.meId);
        emit();
      });
    }
  }
  const pendingReviews = {};
  // Saves my review of a movie; empty text deletes it.
  async function saveMyReview(movieId, text) {
    if (!canChange() || !isSafeId(movieId)) return false;
    const review = validateReview({ text, at: Date.now() });
    const next = { ...state.myReviews };
    if (review) next[movieId] = review;
    else delete next[movieId];
    state.myReviews = next;
    pendingReviews[movieId] = review || undefined;
    emit();
    try {
      await retryOnce(() => core.adapter.saveReview(state.meId, movieId, review));
      return true;
    } catch (e) {
      problem(e);
      return false;
    }
    finally { delete pendingReviews[movieId]; }
  }
  return { person, watchPerson, pending: pendingReviews, save: saveMyReview };
}
