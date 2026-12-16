// "What we store" must match the Privacy Policy (site/privacy.html) and what is really saved.
import test from "node:test";
import assert from "node:assert/strict";
import { privacyView } from "../../src/ui/settings/privacy.js";

test("what we store: the website lists the taste page and nothing from Markey's AI", () => {
  const html = privacyView({});
  for (const words of ["taste page", "favourite four", "accent colour", "which sections you show", "badges you've earned", "you've equipped", "Roku TVs you link",
    "display name and email, and your profile picture", "drawn movie picture", "can't upload photos", "scrambled copy", "two-step sign-in (2FA)", "Movie notes"]) {
    assert.ok(html.includes(words), `the website panel should mention "${words}"`);
  }
  // Markey's AI is off on the website, so no new summary, picks or daily count is saved there.
  for (const words of ["if you ask Markey", "Ask Markey picks", "used Markey today"]) {
    assert.ok(!html.includes(words), `the website panel should not mention "${words}"`);
  }
});
