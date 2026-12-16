// v2: email + password sign-in and 2FA (an authenticator-app code), through Supabase Auth.
// auth.js hands in its Supabase client; the tests hand in a pretend one.
//
// Passwords never touch MovieMarkey's database: Supabase Auth keeps only a scrambled
// version (a hash) it can check against, and nobody can turn it back into the password.
//
// 2FA in plain words: after your password, Supabase calls your sign-in "level 1" (aal1).
// Typing the 6-digit code from your app lifts it to "level 2" (aal2). If you've turned 2FA
// on, the database refuses level 1 (migration 0015), so a stolen password alone gets nothing.
import { cleanEmail, cleanCode } from "../logic/sign-in.js";
import { LIMITS } from "../logic/limits.js";

const fail = (error) => {
  if (error) throw error;
};

export function emailAuth(supabase, { backHere }) {
  const mfa = supabase.auth.mfa;
  return {
    async signInWithPassword(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail(email), password });
      fail(error);
    },
    // Sends a confirmation email. The link comes back to this page; opening it in another
    // browser fails, because the secret half of the sign-in stays in this one (PKCE).
    async signUp(email, password, name) {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail(email), password,
        options: { emailRedirectTo: backHere(), data: { name: String(name).trim().slice(0, LIMITS.firstName.max) } },
      });
      fail(error);
      return { signedIn: Boolean(data?.session) }; // true only if Confirm email is off
    },
    async sendReset(email) {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail(email), { redirectTo: backHere({ reset: true }) });
      fail(error);
    },
    async setPassword(password) {
      const { error } = await supabase.auth.updateUser({ password });
      fail(error);
    },
    // Signed in, but 2FA is on and the code hasn't been typed yet?
    async needsCode() {
      const { data, error } = await mfa.getAuthenticatorAssuranceLevel();
      if (error) return false;
      return data.currentLevel === "aal1" && data.nextLevel === "aal2";
    },
    // The verified authenticator app, or null.
    async factor() {
      const { data, error } = await mfa.listFactors();
      fail(error);
      return (data?.totp || []).find((f) => f.status === "verified") || null;
    },
    // Sign-in step 2: check the code against your app.
    async verifyCode(code) {
      const f = await this.factor();
      if (!f) throw { code: "mfa_factor_not_found" };
      const { error } = await mfa.challengeAndVerify({ factorId: f.id, code: cleanCode(code) });
      fail(error);
    },
    // Settings: start turning 2FA on. Clears any half-finished try first, because
    // Supabase refuses a second app with the same name.
    async startEnroll() {
      const { data: list } = await mfa.listFactors();
      for (const f of (list?.all || []).filter((x) => x.factor_type === "totp" && x.status !== "verified")) {
        await mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await mfa.enroll({ factorType: "totp", friendlyName: "MovieMarkey" });
      fail(error);
      return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
    },
    async finishEnroll(factorId, code) {
      const { error } = await mfa.challengeAndVerify({ factorId, code: cleanCode(code) });
      fail(error);
    },
    async turnOff(factorId) {
      const { error } = await mfa.unenroll({ factorId });
      fail(error);
    },
    // How you signed in: "email", "google" or "azure". Email accounts get 2FA pushed harder.
    async method() {
      const { data } = await supabase.auth.getUser();
      return data?.user?.app_metadata?.provider || "";
    },
  };
}
