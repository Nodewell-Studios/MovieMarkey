// The code checker (ESLint). It reads every JavaScript file and points at mistakes that
// tests can miss: a name that was never defined, a variable nobody uses, a typo in a
// comparison. `npm run lint` runs it; GitHub runs it on every pull request (test.yml).
//
// If you do this: use a name that doesn't exist (say `moive` instead of `movie`)
// Then this happens: `npm run lint` fails with "'moive' is not defined", before anyone
// opens the site and finds a blank screen.
//
// If you do this: leave a variable or import you no longer use
// Then this happens: the checker fails with "is defined but never used". Delete it. If it
// must stay (a function's unused first argument), start its name with _ (like `_event`).
import js from "@eslint/js";
import globals from "globals";

export default [
  // Built files, downloaded packages and the server functions (Deno TypeScript) aren't ours to check here.
  { ignores: ["dist/**", "node_modules/**", "supabase/**", "roku/**", "public/**", "waves/**"] },
  js.configs.recommended,
  {
    // Every file: warnings count as failures (npm run lint uses --max-warnings 0).
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
      // We strip control characters (\x00-\x1f) out of names and links on purpose.
      "no-control-regex": "off",
      // A catch that swallows a problem says why in a comment (an empty one is an error).
      "no-empty": ["error", { allowEmptyCatch: false }],
    },
  },
  {
    // The website's code runs in the browser. build.mjs fills in __CATALOG_URL__.
    files: ["src/**/*.js"],
    languageOptions: { globals: { ...globals.browser, __CATALOG_URL__: "readonly" } },
    // If you do this: name an inner variable the same as one outside it (`open` inside a function that already has `open`)
    // Then this happens: the inner one quietly wins, and the next edit changes the wrong thing. The checker stops it here.
    rules: { "no-shadow": "error" },
  },
  {
    // Offline mode's service worker runs in the browser's background.
    files: ["site/**/*.js"],
    languageOptions: { globals: { ...globals.serviceworker, __ASSETS__: "readonly" } }, // build.mjs fills in __ASSETS__
  },
  {
    // Tests, the build and the scripts run in Node (tests also use jsdom's browser names).
    files: ["tests/**/*.js", "scripts/**/*.mjs", "*.mjs", "*.js"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
