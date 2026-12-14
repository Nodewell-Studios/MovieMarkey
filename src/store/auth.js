// Signing in and out. v1 (a Claude artifact): Claude signs people in, so there's
// nothing to do here. The v2 build swaps this file for auth-v2.js (see build.mjs).
export const auth = {
  available: false,
  signIn: async () => {},
  signOut: async () => {},
  deleteAccount: async () => {},
  deleteAgain: () => {}, // v2 only: signing in again before deleting your account
  takeDeleteAgain: () => false,
  // The TV app needs an account to link to, so it's v2 only.
  tv: async () => { throw new Error("TV linking needs the MovieMarkey website."); },
};
