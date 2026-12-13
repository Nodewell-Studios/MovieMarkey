// The rules for the sign-in choices (NOD-351, NOD-459): which buttons show, what a good
// email, password and 2FA code look like, and plain-words messages for what went wrong.
// No page or network here, so the tests can check every rule.
//
// If you do this: show the email choice before it's switched on in Supabase
// Then this happens: people never get their confirmation email. So it stays hidden until
// its switch below is on.
//
// Microsoft sign-in was built and then taken out (NOD-476): Microsoft's side refused
// personal accounts, the button had been hidden since, and hidden code still has to be
// kept working. It's in Git history if it's ever wanted again.

// Flip the switch to true once that sign-in is turned on in the Supabase project.
// email: needs a free mail sender set up in Supabase → Auth → SMTP (the built-in one only
// mails the project's own team, so strangers would never get their emails).
export const SIGN_IN_SWITCHES = { email: false };

export const PASSWORD_MIN = 8;

// The choices on the sign-in screen, in order. Google is always on.
export function signInChoices(switches = SIGN_IN_SWITCHES) {
  return ["google", ...(switches.email ? ["email"] : [])];
}

// Supabase's own name for each button.
export const PROVIDER = { google: "google" };
export const PROVIDER_NAME = { google: "Google" };

export function cleanEmail(text) {
  return String(text ?? "").trim().toLowerCase();
}

export function emailProblem(text) {
  const e = cleanEmail(text);
  if (!e) return "Type your email address.";
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return "That doesn't look like an email address.";
  return "";
}

// One rule people can remember: 8 or more characters, not all one kind.
export function passwordProblem(pw) {
  const p = String(pw ?? "");
  if (!p) return "Type a password.";
  if (p.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (p.length > 72) return "Use 72 characters or fewer.";
  if (/^\d+$/.test(p) || /^[a-z]+$/i.test(p)) return "Mix in a number or a symbol, not only letters or only numbers.";
  return "";
}

export function nameProblem(text) {
  const n = String(text ?? "").trim();
  if (!n) return "Type your first name, so friends know it's you.";
  if (n.length > 40) return "Keep it to 40 characters.";
  return "";
}

// A code from an authenticator app: 6 digits. People paste "123 456" too.
export function cleanCode(text) {
  return String(text ?? "").replace(/[\s-]/g, "");
}
export function codeProblem(text) {
  return /^\d{6}$/.test(cleanCode(text)) ? "" : "Type the 6-digit code from your authenticator app.";
}

// Supabase's error codes, in plain words. Never says whether an email has an account:
// a wrong email and a wrong password get the same message.
const MESSAGES = {
  invalid_credentials: "That email and password don't match. Try again, or reset your password.",
  email_not_confirmed: "Confirm your email first: open the link we sent you, in this browser.",
  user_already_exists: "Check your email to finish signing up.",
  email_exists: "Check your email to finish signing up.",
  weak_password: "Pick a stronger password: at least 8 characters, with a number or symbol.",
  same_password: "That's your current password. Pick a new one.",
  over_email_send_rate_limit: "Too many emails were sent just now. Try again in an hour.",
  over_request_rate_limit: "Too many tries. Wait a few minutes and try again.",
  over_sms_send_rate_limit: "Too many tries. Wait a few minutes and try again.",
  email_address_not_authorized: "Email sign-up isn't open yet. Use Google for now.",
  signup_disabled: "Email sign-up isn't open yet. Use Google for now.",
  email_provider_disabled: "Email sign-in isn't open yet. Use Google for now.",
  mfa_verification_failed: "That code didn't work. Codes change every 30 seconds, so use the newest one.",
  mfa_challenge_expired: "That took too long. Type the newest code.",
  mfa_verification_rejected: "That code didn't work. Type the newest one.",
  mfa_factor_not_found: "2FA was turned off. Sign in again.",
  insufficient_aal: "Type your 2FA code first.",
  session_not_found: "You were signed out. Sign in again.",
  otp_expired: "That link has run out. Ask for a new one.",
};

export function friendlyError(err, fallback = "Something went wrong. Check your connection and try again.") {
  const code = err?.code || "";
  if (MESSAGES[code]) return MESSAGES[code];
  if (err?.status === 429) return MESSAGES.over_request_rate_limit;
  if (/invalid login/i.test(err?.message || "")) return MESSAGES.invalid_credentials;
  return fallback;
}

// The steps of the email box on the sign-in screen.
// "choose": the buttons only · "signin" · "signup" · "forgot" · "sent" (check your email)
// "code": 2FA code after the password · "new-password": after a reset link
export const EMAIL_STEPS = ["choose", "signin", "signup", "forgot", "sent", "code", "new-password"];
