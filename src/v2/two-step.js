// v2 server logic: two-step sign-in (2FA) for the server functions (NOD-470).
//
// The database already refuses a password-only sign-in when 2FA is on (migration 0015).
// But server functions use the service key, which skips the database rules, so each one
// has to ask the same question itself. Used by supabase/functions/movies, push and tv.
//
// If you do this: skip this check in a new server function
// Then this happens: someone with only a stolen password (no 2FA code) can use that
// function: link their own TV to the account and read its movies, or delete the account.

// The "aal" a sign-in token says it has: "aal1" (password only) or "aal2" (code typed).
// The token was already checked by Supabase (auth.getUser) before this reads it.
export function tokenLevel(authorization) {
  try {
    const part = String(authorization ?? "").replace(/^Bearer\s+/i, "").split(".")[1] || "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "=")));
    return typeof claims?.aal === "string" ? claims.aal : "";
  } catch { return ""; }
}

// true when this request may go ahead: 2FA is off for this person, or they typed the code.
//   user           the person from auth.getUser() (it lists their authenticator apps)
//   authorization  the request's Authorization header
export function twoStepOk(user, authorization) {
  if (!user) return false;
  const on = (Array.isArray(user.factors) ? user.factors : []).some((f) => f?.status === "verified");
  return !on || tokenLevel(authorization) === "aal2";
}
