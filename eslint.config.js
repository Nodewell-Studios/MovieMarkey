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

const TIMER_MESSAGE = "Tests wait for a thing (tests/wait.js: until, shown, gone, pause up to 100 ms, fakeClock), never for a time.";
const PARKED_MESSAGE = "A known bug lives in a Linear issue, never in a test: no todo, skip or only (STANDARDS Tests 3, 6 and 10).";
const TEST_CALL = "/^(test|it|describe|suite)$/";

export default [
  // Built files, downloaded packages and the server functions (Deno TypeScript) aren't ours to check here.
  { ignores: ["dist/**", "node_modules/**", "supabase/**", "roku/**", "public/**", "waves/**"] },
  js.configs.recommended,
  {
    // Every file: warnings count as failures (npm run lint uses --max-warnings 0). A comment
    // can't switch a rule off (STANDARDS Code 9): noInlineConfig.
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }],
      // We strip control characters (\x00-\x1f) out of names and links on purpose.
      "no-control-regex": "off",
      // A catch that swallows a problem says why in a comment (an empty one is an error).
      "no-empty": ["error", { allowEmptyCatch: false }],
    },
  },
  {
    // The website's code runs in the browser. build.mjs fills in the movie files' names and __ART_DIR__.
    files: ["src/**/*.js"],
    languageOptions: { globals: { ...globals.browser, __MOVIES_FIRST__: "readonly", __MOVIES_REST__: "readonly", __ART_DIR__: "readonly" } },
    // If you do this: name an inner variable the same as one outside it (`open` inside a function that already has `open`)
    // Then this happens: the inner one quietly wins, and the next edit changes the wrong thing. The checker stops it here
    // (and in tests/, scripts/ and the build file: see the block below).
    //
    // STANDARDS Code 8: no function over 120 lines (blank lines and comments don't count) and
    // none with more than 30 paths through it. None is let off: there is no
    // eslint-suppressions.json, and standards.test.js fails if one comes back.
    //
    // If you do this: grow a function past 120 lines or 30 paths
    // Then this happens: `npm run lint` fails. Split it by what it does, never by joining lines.
    rules: {
      "no-shadow": "error",
      "max-lines-per-function": ["error", { max: 120, skipBlankLines: true, skipComments: true, IIFEs: true }],
      complexity: ["error", 30],
    },
  },
  {
    // STANDARDS Code 1: no line over 200 characters, and one statement per line, so every line
    // can be read without scrolling sideways. The movie lists in src/data are made by scripts.
    //
    // If you do this: put `if (a) b(); else c();` on one line, or write a 300-character line
    // Then this happens: `npm run lint` fails. Break it where nothing changes: after a comma,
    // before ? or :, or between two attributes inside an HTML tag (never inside the words).
    files: ["src/**/*.js"],
    ignores: ["src/data/**"],
    rules: {
      "max-len": ["error", { code: 200 }],
      "max-statements-per-line": ["error", { max: 1 }],
      // STANDARDS Code 5: a cap is a named number. A person's caps live in src/logic/limits.js,
      // with the words they read when they hit one; any other cut gets a name where it is.
      // Small counts (.slice(0, 3): the first 3 to show) are a choice of how many to show, not a cap.
      //
      // If you do this: write .slice(0, 280) or .limit(50)
      // Then this happens: `npm run lint` fails. Use LIMITS.<name>.max, or a named const.
      "no-restricted-syntax": ["error",
        {
          selector: "CallExpression[callee.property.name='slice'][arguments.length=2][arguments.0.value=0][arguments.1.type='Literal'][arguments.1.value>=10]",
          message: "A cap is a named number: LIMITS in src/logic/limits.js for a person's cap (with its words), or a named const (STANDARDS Code 5).",
        },
        {
          selector: "CallExpression[callee.property.name='limit'][arguments.0.type='Literal']",
          message: "A cap is a named number: LIMITS in src/logic/limits.js for a person's cap (with its words), or a named const (STANDARDS Code 5).",
        },
      ],
    },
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
  {
    // The same two rules as src (Code 1 and 8): no line over 200 characters, and no inner name
    // that hides an outer one, in the tests, the scripts and the top-level files too.
    files: ["tests/**/*.js", "scripts/**/*.mjs", "*.mjs", "*.js"],
    rules: { "max-len": ["error", { code: 200 }], "no-shadow": "error" },
  },
  {
    // STANDARDS Tests 9: a test waits for a thing, never for a time. Every wait comes from
    // tests/wait.js (until, shown, gone, a short pause, fake time), so no other test file
    // touches a timer.
    //
    // If you do this: `await new Promise((r) => setTimeout(r, 300))` in a test
    // Then this happens: the checker fails with "Tests wait for a thing (tests/wait.js)".
    // Wait for what the 300 ms was for: until(() => ...), shown(doc, sel), gone(doc, sel).
    //
    // STANDARDS Tests 3, 6 and 10: a test never parks a bug. todo and skip hide a test that
    // fails; only quietly drops every other test in the file.
    //
    // If you do this: write test.todo(...), test.skip(...), test.only(...), t.skip(),
    // or test("...", { todo: true }, ...)
    // Then this happens: the checker fails with "A known bug lives in a Linear issue". Fix the
    // bug (or delete the test) and write the bug down in Linear instead.
    files: ["tests/**/*.js"],
    ignores: ["tests/wait.js"],
    rules: {
      "no-restricted-globals": ["error", ...["setTimeout", "setInterval", "setImmediate"].map((name) => ({ name, message: TIMER_MESSAGE }))],
      "no-restricted-syntax": ["error",
        { selector: "CallExpression > MemberExpression.callee[property.name=/^(setTimeout|setInterval|setImmediate|waitForTimeout)$/]", message: TIMER_MESSAGE },
        { selector: `CallExpression > MemberExpression.callee[object.name=${TEST_CALL}][property.name=/^(todo|skip|only)$/]`, message: PARKED_MESSAGE },
        { selector: "CallExpression > MemberExpression.callee[object.name='t'][property.name=/^(todo|skip|runOnly)$/]", message: PARKED_MESSAGE },
        { selector: `CallExpression[callee.name=${TEST_CALL}] > ObjectExpression > Property[key.name=/^(todo|skip|only)$/]`, message: PARKED_MESSAGE },
      ],
      "no-restricted-imports": ["error", { paths: ["timers", "node:timers", "timers/promises", "node:timers/promises"].map((name) => ({ name, message: TIMER_MESSAGE })) }],
    },
  },
];
