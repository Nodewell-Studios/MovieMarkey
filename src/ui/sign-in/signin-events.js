// The email box on the sign-in screen (ui/sign-in/signin-options.js) and the 2FA code step.
// Typing never redraws (the box keeps your cursor); the draft lives in ui.authDraft.
//
// If you do this: keep the password in ui.authDraft after signing in
// Then this happens: it sits in the page's memory for nothing. It's wiped as soon as it's sent.
import { auth } from "../../store/auth.js";
import { emailProblem, passwordProblem, nameProblem, codeProblem, friendlyError } from "../../logic/sign-in.js";

export function bindSignIn({ ui, render }) {
  ui.authStep = ui.authStep || "choose";
  ui.authDraft = {};

  const go = (step) => {
    ui.authStep = step;
    ui.signInError = "";
    ui.signingIn = false;
    render();
    focusFirst();
  };
  const focusFirst = () => requestAnimationFrame(() => document.querySelector(".si-form input")?.focus());
  // A redraw empties the password box (signin-options.js), so forget the typed one too.
  const stop = (msg) => {
    ui.signingIn = false;
    ui.signInError = msg;
    ui.authDraft.password = "";
    render();
  };

  // Run one step: check the boxes, then call Supabase. Returns false if a box was wrong.
  async function run(checks, work, fallback) {
    const problem = checks.map((c) => c()).find(Boolean);
    if (problem) {
      stop(problem);
      return;
    }
    ui.signingIn = true;
    ui.signInError = "";
    render();
    try {
      await work();
    }
    catch (e) { stop(friendlyError(e, fallback)); }
  }

  const d = ui.authDraft;
  const STEPS = {
    signin: () => run([() => emailProblem(d.email), () => (d.password ? "" : "Type your password.")], async () => {
      auth.remember();
      await auth.email.signInWithPassword(d.email, d.password);
      d.password = "";
      location.reload(); // connect.js takes it from here (and asks for the 2FA code if it's on)
    }, "Couldn't sign in. Check your connection and try again."),
    signup: () => run([() => nameProblem(d.name), () => emailProblem(d.email), () => passwordProblem(d.password)], async () => {
      auth.remember();
      const { signedIn } = await auth.email.signUp(d.email, d.password, d.name);
      d.password = "";
      if (signedIn) {
        location.reload();
        return;
      }
      ui.authSent = "signup";
      go("sent");
    }, "Couldn't make your account. Check your connection and try again."),
    forgot: () => run([() => emailProblem(d.email)], async () => {
      await auth.email.sendReset(d.email);
      ui.authSent = "reset";
      go("sent");
    }, "Couldn't send the link. Check your connection and try again."),
    code: () => run([() => codeProblem(d.code)], async () => {
      await auth.email.verifyCode(d.code);
      d.code = "";
      location.reload();
    }, "Couldn't check the code. Check your connection and try again."),
    "new-password": () => run([() => passwordProblem(d.password)], async () => {
      await auth.email.setPassword(d.password);
      d.password = "";
      location.reload();
    }, "Couldn't save it. Check your connection and try again."),
  };

  document.addEventListener("input", (ev) => {
    const key = ev.target instanceof Element && ev.target.dataset.authKey;
    if (key) ui.authDraft[key] = ev.target.value;
  });
  document.addEventListener("submit", (ev) => {
    const form = ev.target instanceof Element && ev.target.closest("[data-auth-form]");
    if (!form) return;
    ev.preventDefault();
    if (ui.signingIn || !auth.email) return;
    STEPS[form.dataset.authForm]?.();
  });
  document.addEventListener("click", async (ev) => {
    const b = ev.target instanceof Element && ev.target.closest("[data-auth]");
    if (!b || ui.signingIn) return;
    const to = b.dataset.auth;
    if (to === "cancel-code") {
      // signs out and reloads
      await auth.signOut();
      return;
    }
    d.password = "";
    go(to);
  });
}
