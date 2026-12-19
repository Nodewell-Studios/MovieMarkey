# The MovieMarkey standard

The bar every change has to clear. **The goal is B+ or better in every area of a cold review.**
Titus's test: if a review still finds something to fix, the bar wasn't high enough, so we raise it.

## How grading works

- An area is **B+ only when every rule in its section holds**, apart from the "Titus's
  exceptions" at the bottom. One broken rule caps the area at B. A broken privacy or security
  promise caps the area at C.
- An area is **A+** when it is B+ and three more things hold. It has nothing in `KNOWN_GAPS`.
  Every rule in its section is checked by a machine (a test or a GitHub check), so no "(audit)"
  tag is left there, apart from rules about GitHub's own settings, Linear or the live site (a test
  in the repo can't read them). And the rules
  under "A+ rules" in its section hold. Code and Tests have A+ rules (Titus, Dec 14: "the code and
  tests have to be at A+"), and so does Accessibility (Dec 16); the other areas aim for B+ until
  he says otherwise.
- **The graded areas** are the fourteen sections below: Privacy, Security, Performance, Visual
  design, Ease of use, Accessibility, Code, Tests, Docs, Shipping, Organization, Code
  organization, Database and GitHub. Titus added Organization and Code organization on Dec 16 ("I
  want organization and code organization added"), then Database and GitHub ("Add database and
  GitHub to the things that are graded"). Code (section 7) is how well each piece is written;
  Code organization (section 12) is how the pieces are split up and fit together. A rule that
  belongs to two areas counts in both: a broken one lowers both grades.
- **Known gaps count as broken rules.** `KNOWN_GAPS` in `tests/checks/standards.test.js` lists every rule
  break we know about. An area with a gap there is not B+ yet, however close it is.
- A rule tagged **guarded** names the test file that fails when the rule breaks, and `tests/checks/standards.test.js` checks that the file exists, so a rule can't claim a
  guard it doesn't have.
- **(audit)** means a person or the monthly cold review checks it, because no free automatic
  check can yet. Each one is a candidate for a new test.
- **A rule a cold review found broken stays broken until its fix ships**, with a test wherever a
  free test can check it. The review's Linear issue lists them (the Dec 14 review is NOD-522).
- Speed numbers use the phone setup: Playwright phone (375 x 812), 4x slower CPU, "Fast 4G", a
  cold visit each time, and the middle value of 5 runs.
  "100 people" means 100 active accounts with 50 friends' worth of data between them.

## How the ratchet works (tests/checks/standards.test.js)

- **If you break a rule in a new place**, the test fails and names it. Fix it there. Never add a
  new entry to `KNOWN_GAPS`.
- **If you fix a known gap**, the test also fails, saying "fixed: take it out of KNOWN_GAPS".
  Delete that line, so the gap can't quietly come back. The list only ever shrinks.

## 1. Privacy

1. **The database enforces every privacy promise on its own.** Nothing a person writes into
   their own record unlocks anyone else's. (guarded: migrations-sql.test.js)
2. **Nobody can list everyone.** Strangers see only what the public profile link shows, and only
   for people who chose "Everyone". (guarded: migrations-sql.test.js)
3. **Private settings stay private.** Ignored requests, hidden and excluded people, rating limits
   and starter state live where only the owner can read them. (guarded: migrations-sql.test.js)
4. **Live updates leak nothing.** No table whose deleted rows name two people is in the
   live-updates list. (guarded: quiet-deletes.test.js)
5. **Every sentence about privacy is true, word for word**: Settings, the tutorial, "What we store",
   Copy my data, site/privacy.html and docs/security.md. A claim in docs/security.md about who a
   database function answers for has a SQL test proving it. (guarded: privacy-panel.test.js) (audit)
6. **Every stored key has a sentence.** Each key the app can save (in your record, in your private
   settings, as a table column, or as a note on your device) is named in site/privacy.html and in
   "What we store". A new key ships in the same pull request as its sentence, and a sentence about
   something the site no longer offers is removed. (guarded: privacy-stored-keys.test.js)

## 2. Security

1. **No secrets or passwords in the repo.**
2. **Row Level Security is on for every table, the private schema's included, and every rule asks who you are once per query**
   (`(select auth.uid())`, never a bare `auth.uid()`). (guarded: the sql tests for RLS; migrations-auth-uid.test.js for `(select auth.uid())` from 0033 on; files 0001-0032 aren't checked)
3. **Every SECURITY DEFINER function is listed in `docs/security.md`** with who may call it and why.
   The Supabase security advisor shows nothing that isn't on that list.
   (guarded: standards.test.js names any function missing from the page) (audit for the advisor)
4. **The Content Security Policy lists only what the page really uses**: no host that nothing
   loads any more (for example Google Fonts after the fonts moved in-house). **No published page
   can be put in another site's frame**: every HTML file the build publishes carries the policy and
   the frame check, the legal pages and the 404 page included.
   (guarded: security-hardening.test.js checks every page the publish step copies) (audit for leftover hosts)
5. **Everything a person typed goes through `esc()`**; photos go through `safePhoto()`.
6. **Size checks count real bytes**, never a header the sender wrote. (guarded: security-hardening.test.js)
7. **Every guessable thing has a per-person slow-down that survives restarts**: sign-in codes,
   TV link codes (asking for one, typing one, waiting on one), friend codes, and every server
   function (`push` included). No one person can lock everyone else out.
   (guarded in part: security-hardening.test.js and server-functions.test.js for the server functions)
8. **Deleting an account needs a recent sign-in.** (guarded: security-hardening.test.js)
9. **`npm audit` shows 0 high problems, GitHub Actions are pinned to exact commits, and no workflow
   keeps GitHub's write key after checkout** (`persist-credentials: false`). (guarded: standards.test.js)
10. **Shared and checked data can only change through a checked door.** Signed-in people have no
    insert, update or delete rights on `movies` or `posters` (new movies go through the `movies`
    function, which checks TMDB), and your record changes only through `patch_me`.
    (guarded: standards.test.js)
11. **What is live is what is in the repo.** A server function is deployed again in the same
    sitting as the pull request that changes its code, and `docs/security.md` never calls a
    protection live before it is. (audit: each function's deploy time against the last commit that
    touched its files)
12. **main is locked.** No direct pushes, the `test` check must pass before a merge, and GitHub's
    secret scanning, push protection and Dependabot security updates are on. (audit)

## 3. Performance

1. **The first download is 500 KB or less (gzipped)** for the sign-in page and the code
   (guarded: speed.test.js), **and a signed-in first open downloads 600 KB or less before Home's
   first screen is drawn**, the movie list included. (audit)
2. **Home's first screen is drawn within 2.5 s**, never frozen for more than 200 ms while starting,
   for an account with a full library as well as a new one. (audit)
3. **A tap answers within 200 ms** and nothing freezes for more than 100 ms after it. "Answers"
   means the first frame of the new screen is on the page, not only the button's pressed look. (audit)
4. **A save sends only what changed, and a live update is used as it arrives.** The row it carries
   is never downloaded again, and your own change is never read back. (guarded: save-one-movie.test.js) (audit)
5. **Two devices never wipe each other's changes.** (guarded: save-one-movie.test.js)
6. **Opening the app reads 50 KB or less from Supabase** for an account with an empty library.
   Anything the build can supply (movies, posters, scores) comes in the build's files, never from
   a whole-table read. (audit)
7. **Re-reads are rationed:** a tab switch re-reads at most once every 15 seconds, and the
   60-second check only touches tables that still exist and still need it. (audit)
8. **The free plan lasts at 100 people:** Supabase downloads stay under 1.5 MB per active person
   per day (5 GB a month across 100 people). (audit)
9. **Fonts are our own files, posters load at the size shown and lazily below the screen, and the
   installed app falls back to its saved copy after 3 s.**
10. **No published picture over 150 KB** (use JPEG or WebP), and no picture loaded twice on one
    screen. (guarded: standards.test.js)

## 4. Visual design (OG Netflix, Titus's taste)

1. **Every colour comes from a theme variable.** A raw hex code outside themes.css is only allowed
   as the fallback inside `var()`. In code, a `#hex` colour lives only in one palette file in the
   data folder (palette.js, made by Looks part 6) and the two drawing files (`avatars.js`,
   `badge-art.js`). (guarded: styles-design-rules.test.js, styles-looks.test.js)
2. **A small set of sizes.** 8 text sizes (`--fs-1` to `--fs-8`) and 8 display sizes (6 headlines,
   1 drawn-poster title, 1 star), 6 corner radii, 6 layers and 4 breakpoints, all as variables in
   themes.css, including the size inside a `font:` shorthand. **No text under 12 px anywhere**, including the smallest end of a `clamp()` and the
   titles on drawn posters. (guarded: standards.test.js)
3. **One red button per screen.** Everything else uses the quieter see-through style
   (`.btn.see-through`). (guarded: one-red.test.js)
4. **No neon.** A coloured glow only lives inside the Neon look's own theme block.
   (guarded: styles-design-rules.test.js)
5. **One glass style:** pop-outs join `glass.css`, dropdowns use `ui/glass-select.js`, and Home's
   tiles all share one card style. No gradient tiles, no lonely tiles, no gaps in a row: a tile
   grid ends in a full row, and a row of cards fills at least half its width.
   (guarded: looks.test.js)
6. **No grey helper text under headings** (ⓘ instead) (guarded: tips.test.js). **Empty spots use
   `emptyState()`, broken pages `oopsPage()`** (guarded: empty-states.test.js).
7. **No fixed `style="..."` in templates**; inline style only for values that change.
   (guarded: styles-looks.test.js)
8. **One home per CSS class.** A class's look (fill, border, corners, shadow, text colour and
   font) is set in one file; another file may only place it (margin, gap, size, padding,
   position). Only the layer files (themes, glass, snappy, easy-use) add to another file's class.
   (guarded: styles-looks.test.js)
9. **One button kit.** Every button on every screen is one of: see-through `.btn`, red
   `.btn.pri`, round `.btn-icon`, `.chip`, the glass dropdown, or the ⓘ icon. The kit lives in
   components.css, so changing it changes every screen at once. (guarded: looks.test.js)
10. **One picked look.** A pressed or picked button (a chip, a segment, a switch) is soft white
    glass like `.chip.on`, never a gold or red block. Gold is for stars. (guarded: looks.test.js)
11. **Four heading looks at most per screen:** title (a movie or person name), page title
    (`--fs-8`), row title (`--fs-h4`), card title. A title above a row is never smaller than the
    row size. (guarded: looks.test.js)
12. **One page frame.** Every tab's content starts the same distance from the left edge, on a
    phone and on a computer; long text is capped inside the frame, not by narrowing the page.
    (guarded: looks.test.js)

The breaks still open when these rules were written (Dec 16, NOD-551) are listed in
`tests/browser/looks-known/` and `tests/checks/looks-known/`, one file per build part. Each file
only shrinks; Visual design is A+ when every one of them is `{}` or empty lists.

## 5. Ease of use

1. **One welcome, one message.** Markey's words and every counter name the same number, taken
   from one constant (if Markey says 3, the counter says "0 of 3"). A tip never shows on the same
   visit as the tutorial, and never covers a button: it sits in the page above the tab. (guarded in part:
   onboarding.test.js, real-browser.test.js) (audit for Markey's words matching the counters)
2. **The main button of every screen is on screen without scrolling** at 360 x 640, 375 x 667,
   1024 x 768 and 1366 x 768, the sign-in page included. **No button's words are wider than the
   button** at 360, 375, 390 and 414 px wide. Every tab, the movie page and Settings. (guarded: real-browser.test.js)
3. **Every tap target is at least 44 x 44 px on touch screens**, text links in footers included.
   It is measured in a real browser by where a finger lands, so a widened invisible area only
   counts when nothing clips it. Every tab, the movie page and Settings. (guarded: real-browser.test.js, tips.test.js)
4. **No sideways scroll at 320 px wide.** (guarded: phone-width.test.js, real-browser.test.js)
5. **Same words everywhere:** failures end "Try again." (or "...and try again.", "Try again in a
   minute."); when trying again can't help, they name the step that will, ending "instead.".
   Confirms say "Yes, <verb> it", forms close with "Cancel". Titus's own wording is kept.
   (guarded in part: same-words.test.js) (audit for confirms and Cancel)
6. **Offline mode works on a real phone**: the service worker registers without errors. (audit)
7. **The word filter never refuses a movie title or a cast or director name from the catalog**, in
   a review, a list name or a display name, and its message names the word it refused. (audit)

## 6. Accessibility

1. **axe-core finds 0 problems** on every tab, the movie page, Settings and the sign-in page:
   every rule it has, minor ones included, in a real browser with real colours. (guarded:
   a11y.test.js, real-browser.test.js)
2. **Text contrast is at least 4.5:1** (3:1 for big text), including text over posters and the
   billboard, measured over a plain white poster (the hardest case). (guarded: a11y.test.js,
   real-browser.test.js)
3. **Everything works with only a keyboard**: every Tab stop shows a ring, the arrow keys step
   along every row and grid of posters, and Tab never leaves an open movie page. (guarded:
   real-browser.test.js, a11y.test.js)
4. **Headings go in order** on every tab, a person's page and the movie page. (guarded: a11y.test.js)
5. **No text under 12 px** (see Visual 2), so nobody has to zoom just to read. (guarded: standards.test.js)

**A+ rules for Accessibility** (Titus, Dec 16: "bring accessibility up to A+")

6. **Two fingers can zoom every page**, and a double tap never does (so tapping fast stays a
   tap). No viewport tag says `user-scalable=no` or `maximum-scale=1`. (guarded: phone-width.test.js)
7. **Voice control can find every button by the words on it**: a button's spoken name holds the
   words you see on it, in the same order (axe's label-in-name rule, never skipped). (guarded:
   a11y.test.js, real-browser.test.js)
8. **Anything that moves by itself has a pause button on every screen size**, phones included,
   at least 44 px. (guarded: real-browser.test.js)

## 7. Code

1. **No file over 400 lines** (movie data in `src/data` doesn't count), **no line over 200
   characters and no file over 30 KB**, so the line rule can't be met by joining lines. The line
   rule also holds in the server functions, `tests/`, `scripts/` and the top-level files.
   (guarded: standards.test.js for `src` and the server functions, `npm run lint` for the rest)
2. **The code checker runs on every pull request: ESLint on the site, Deno's checker and type
   check on the server functions**, with 0 warnings. (guarded: standards.test.js "Code 2 and 11"
   checks that test.yml's checks job runs `npm run lint` and `npm run check:functions`, that
   nothing skips it, and that the gate waits for it)
3. **A removed feature leaves nothing running**: no code, no styles, no 60-second checks, no
   live-update entries, and (after Titus's yes) no tables. (guarded: standards.test.js)
4. **One build.** Nothing is built or tested that nobody uses (the old v1 page included). (guarded: standards.test.js)
5. **No silent limits: every cap is a named number in one limits file, and a test hits each cap
   and reads its plain-words message.** A person's caps live in `src/logic/limits.js` with the
   words they read; every capped text box carries `data-cap` and says so when full. (guarded:
   limits.test.js hits every cap; `npm run lint` refuses `.slice(0, n)` with a bare n of 10 or
   more and `.limit(n)` with a bare n, pinned by standards.test.js "Code 5")
6. **An idle screen changes nothing, and one tap redraws only its own part.** Home's billboard is
   the one thing that moves on its own (a new pick every 8 seconds), and it moves only its own
   slides; with animations off it holds still. (guarded: app-idle.test.js leaves every screen the
   visible-change check walks alone for 70 seconds and counts the page's changes, and checks that a
   tap inside a tab leaves the header, the tabs and the bell alone)
7. **Traps get an "If you do this / Then this happens" comment** where the trap is, and every
   trap comment has both lines. A machine checks the pair, not whether a trap was missed.
   (guarded: standards.test.js "Code 7" reads src, tests, scripts, supabase, site and the workflows)

**A+ rules for Code**

8. **No function over 120 lines, and none with more than 30 paths through it** (ESLint's
   `max-lines-per-function` and `complexity`). If a function grows past that, split it by what it
   does, never by joining lines. (guarded: `npm run lint`; nothing is let off, and standards.test.js
   fails if an `eslint-suppressions.json` comes back)
9. **The strict checker set passes with 0 warnings**: no empty `catch`, no name that hides an
   outer name (`no-shadow`; in `src`, `tests`, `scripts` and the top-level files), and no rule
   switched off with a comment (`noInlineConfig`). (guarded: `npm run lint` on every pull
   request, settings pinned by standards.test.js)
10. **No dead code.** No branch for a database older than the newest migration, no check for a
    platform that no longer exists, no code for a feature that is switched off for good, and no
    export that nothing imports. (guarded: `npm run knip` on every pull request finds unused files,
    exports and packages; standards.test.js "Code 10" finds code for an older database or the old
    Claude version)
11. **The server functions are checked like the rest**: Deno's code checker and type check run on
    `supabase/functions` on every pull request (see 2). (guarded: `npm run check:functions` in test.yml finds 0
    problems; its KNOWN list is empty and standards.test.js "Code 11" keeps it that way. Each
    function names its outside packages in its own `deno.json`)

## 8. Tests

1. **Coverage is reported on every pull request**: 80% of lines or more in `src/logic`, `src/store`
   and `src/shared`. (reported: `npm run test:coverage` in test.yml)
2. **Tests cover what jsdom can't see**: live updates, download sizes, and layout in a real browser.
   At least one test file in the suite opens the built site in a real browser and checks tap sizes,
   sideways scroll and the fold, and every server function has a test that runs it.
   (guarded: real-browser.test.js, server-functions.test.js, standards.test.js)
3. **A test never locks in a bug.** A known bug lives in a Linear issue, never in a test: no test is
   marked `todo`, `skip` or `only`. (guarded: the code checker refuses them, eslint.config.js;
   standards-parked-tests.test.js)
4. **Each test file's name contains a src file or folder name, or a feature from the code map**,
   never the session that wrote it. The rest of the code counts too: scripts, server functions,
   migrations, workflows, site and docs. (guarded: standards.test.js "Tests 4"; the features
   spread over many files are listed at the end of docs/code-map.md, from FEATURES in
   scripts/code-map.mjs)
5. **The full suite finishes in under 6 minutes on GitHub and runs once per commit** (publishing
   reuses the test result instead of running everything again). A commit on a pull request starts
   one run, not two, and no workflow runs the tests a second time to get past a flaky one.
   (guarded: standards.test.js for one run, no retry and the clock; test.yml's gate job fails a
   pull request over 6 minutes and warns from 4:30)
6. **No `todo` test without a Linear issue**, and none older than 14 days.
   (guarded: standards.test.js counts them, and the code checker refuses a new one, so none waits
   for an issue or grows old)

**A+ rules for Tests**

7. **Coverage is a gate, not a report.** The run fails under 95% of lines, 85% of branches and 90%
   of functions in `src/logic`, `src/store` and `src/shared`, and no file there is under 80% of lines.
   (guarded: standards.test.js and src-coverage.test.js for the gate, counted Node's way over all
   the test machines; the gate job prints the lowest file)
8. **The screens count too.** Everything under `src` except the movie data is counted: 90% or
   more of the lines that hold code overall, and no file under 70%. A line counts as run when
   any test ran it, a whole-page test included (`scripts/src-coverage.mjs` walks from the packed
   code back to the line in `src`). (guarded: src-coverage.test.js, standards.test.js; the gate
   runs in `npm run test:coverage`, and on GitHub in test.yml's gate job)
9. **A test waits for a thing, never for a time.** No fixed wait over 100 ms outside the shared
   wait helpers (`tests/wait.js`: wait until something is true, or move fake time on for a
   timer). (guarded: the code checker refuses a timer in any other test file, eslint.config.js;
   standards.test.js pins the helpers and the ban)
10. **Nothing is switched off.** No `todo` test, no skipped test, and no workflow that runs the
    tests twice to get past a flaky one. (guarded: standards.test.js)
11. **main stays green.** The last 30 runs of the Tests workflow on main all passed. To find a
    flaky test sooner, Tests also runs on main every 6 hours (those runs never publish; GitHub drops
    some, so "Tests catch-up" starts one by hand when the newest is over 5 hours old), and each
    new test runs 3 more times on its pull request, where one red run of the three fails. (checked
    by GitHub: the "Main stays green" workflow reads the last 30 runs and is red until all passed;
    the "New tests run 3 times" workflow on pull requests that touch tests/) (guarded:
    repeat-new-tests.test.js, standards.test.js for their shape)
12. **A new test can fail.** Every test file a pull request adds, and the new tests in a file it
    changes (a name main doesn't have, with a check main doesn't have), must catch at least one of
    the small bugs planted, one at a time, in the code they run (3 bugs, then 3 more if none is
    caught). A crash or a time-out doesn't count as catching one. (checked by GitHub: the
    "Mutation check" workflow on pull requests that touch tests/) (guarded: mutation-check.test.js,
    standards.test.js for its shape)
13. **Nothing changes on screen by accident.** On every pull request that changes the website's
    code, about 40 screens are opened with main's code and with the branch's, under fake time,
    and every screen that differs is listed on the pull request. A screen that differs fails the
    check unless the pull request's description has a line `Visible change: <what people will
    see>`. A pull request meant only to tidy code must list none. (checked by GitHub: the "Visible
    change check" workflow) (guarded: visible-check.test.js, standards.test.js for its shape)
14. **The core actions are tried on the live site, as two real friends.** After every publish and
    once a day, two test accounts that are friends send and accept a friend request, mark a movie,
    rate it, write a review, react to the review and the mark, and unfriend, on the live database,
    and each one is checked from the friend's side. A red run means a core action is broken for
    real people. The test accounts are hidden (nobody finds them by name, only friends see them),
    hold only one movie between runs, and the Supabase key they sign in with lives only in GitHub's
    secrets, in the one step that runs before any npm package. Added Dec 16 after reactions went
    live and every tap was refused, because every other test uses a pretend database (NOD-552,
    NOD-553). (checked by GitHub: the "Live check" workflow) (guarded: live-check.test.js,
    live-sessions.test.js)

## 9. Docs

1. **Docs name only things that exist**: features, numbers, files and `npm run` commands.
   (guarded: standards.test.js for npm scripts and STANDARDS.md's own wording; docs.test.js for
   every file path a doc names, every file in README's map, and README's server function list)
   (audit for features and numbers in plain words)
2. **The repo can rebuild the live database.** Migrations are numbered with no gaps, the README's
   Database list names every one (guarded: standards.test.js, docs.test.js), and every migration
   applied live has a file in the repo with the same body. Whoever applies a migration checks the
   live list against the files in the same sitting, applies it under its exact file name so the
   live list and the folder read the same, and moves the setup doc's "Last checked against the
   live list" line to it (guarded: docs.test.js for the line) (audit for the live list itself)
3. **Every privacy or security change updates `docs/security.md` in the same pull request.**
   (guarded: docs.test.js names any migration from 0037 on that changes a rule, a grant or a
   SECURITY DEFINER function without being named there; security-docs-check.test.js for the
   "Security doc check" on every pull request, which fails when a server function, its src code or
   a rule-changing migration changes without `docs/security.md`, unless the description says
   "Security doc: no change because <reason>")
4. **No exact counts that go stale** (the movie bot adds movies every month): say "about 10,000
   movies", not "9,789". (guarded: docs.test.js)

## 10. Shipping

1. Branch, pull request, every GitHub check green, Titus merges.
2. Database change: a new numbered migration with a test, applied only with Titus's yes.
3. A pull request lists what it didn't build under "Suggestions".
4. Free to run only (GitHub Pages, Supabase free, TMDB free). AI stays off on the website.
5. **A cold review runs once a month** (the moviemarkey-audit skill), and every finding becomes
   either a fix or a stricter rule here.
6. **Merged branches are deleted**: GitHub's "Automatically delete head branches" setting stays on. (audit)

## 11. Organization (easy to find)

Titus's test: if you have to hunt for where something lives, it isn't organized enough.

1. **Every place has a map.** README's map names every top folder and every file in `docs/`, and
   `docs/code-map.md` names every file in `src` with one sentence on what it's for, taken from the
   file's own top comment. (guarded: code-map.test.js, standards.test.js "Organization 1")
2. **Names say what's inside, never when it was made.** No file or folder is named after a version,
   a draft or a copy (`v2`, `old`, `temp`, `final`, `copy`, `backup`, `draft`). The dated movie
   waves and the numbered migrations are lists, so they don't count. (guarded: standards.test.js
   "Organization 2", scripts/organization-check.mjs)
3. **No folder holds more than 50 files of its own.** A folder that grows past that is split into
   folders by feature, so it can be scanned on one screen. The movie waves and the migrations
   don't count. (guarded: standards.test.js "Organization 3")
4. **One name, one file in each layer.** Two files share a name only when they are one feature's
   parts in different layers (`logic/diary.js` works it out, `ui/views/diary.js` draws it), never
   twice in one layer. (guarded: standards.test.js "Organization 4")
5. **A feature is found by its name.** Searching the repo for a feature's name from the code map
   finds its logic, its screen, its styles and its tests (a test file is named after what it checks,
   Tests 4). Every feature in the code map's list and every feature folder in `src` (`ui/movie-page`,
   `logic/for-you`...) has a test file named after it. (guarded: standards.test.js "Organization 5",
   scripts/organization-check.mjs)
6. **The top of the repo holds only entry files** (README, CLAUDE.md, STANDARDS.md, the package and
   checker settings, build.mjs) and the main folders. No loose notes, pictures or scratch files.
   (guarded: standards.test.js "Organization 6")
7. **On the site, every feature lives where its name says** (Friends things under Friends) and is
   at most two taps from a tab. (audit)
8. **Linear is tidy.** Every piece of work has one issue in the MovieMarkey project, no two open
   issues are about the same thing, nothing sits "In Progress" for over 7 days without an update,
   and an issue is Done only once its pull request is merged and live. (audit)

## 12. Code organization (how the code is split up)

1. **Code only points down the layers**: `ui` > `store` > `shared` (the code shared with the server
   functions) > `logic` > `data`. A lower folder never imports a higher one, so data and logic can
   be tested without a screen or a database. The entry pages (`src/public`, `src/tv`,
   `src/share.js`) may import any layer. (guarded: standards.test.js "Code organization 1")
2. **No import loops.** No file ends up importing itself through other files. (guarded:
   standards.test.js "Code organization 2")
3. **No copied code.** No run of 6 code lines (comments, imports and blank lines left out) appears
   in two files; shared code goes in one helper that both import. The server functions share code
   only through `supabase/functions/_lib` and `npm run functions:shared`. (guarded in part:
   standards.test.js "Code organization 3" reads `src`) (audit for the server functions)
4. **Logic decides, the store saves, the screens draw.** `src/logic` never touches the page, the
   device or the network (no `document`, `window`, `localStorage` or `fetch`), `src/store` draws
   nothing, and a screen asks logic for any answer a test needs. (guarded in part:
   standards.test.js "Code organization 4" for `src/logic`) (audit for the rest)
5. **One job per file.** A file's top comment names its one job in one sentence, and the file does
   that job and nothing else. A file whose sentence needs "and also" for two unrelated jobs is
   split. (audit; the sentence itself is guarded by code-map.test.js)
6. **One home per helper.** Escaping (`esc()`), photos (`safePhoto()`), TMDB calls, the test waits
   (`tests/wait.js`) and each shared number live in one file, and nothing writes its own copy. (audit)
7. **A feature's files sit together and are named alike**: its logic, its screen, its taps
   (`...-events.js`) and its styles carry the feature's name. (audit)

## 13. Database

1. **The repo can rebuild the live database, name for name.** Every migration applied live has a
   file in `supabase/migrations` with the same body, and the live list and the folder read the
   same (Docs 2). A migration file never changes once it's applied: a fix is a new numbered file.
   (audit: `list_migrations` against the folder)
2. **Every table has a primary key and Row Level Security** (Security 2), **and every foreign key
   has an index**, so deleting a person or a list never scans a whole table. (guarded:
   standards.test.js "Database 2")
3. **Every database function pins its `search_path`**, so nobody can slip in a look-alike table,
   and every SECURITY DEFINER function is listed in `docs/security.md` (Security 3). (guarded:
   standards.test.js "Database 3") (audit for the list)
4. **Supabase's security and performance advisors show 0 warnings**, apart from ones
   `docs/security.md` lists with the reason. (audit)
5. **Every migration runs in the tests' own database** (PGlite, in standards.test.js), and a
   migration that changes who can read or write has a SQL test as two different people.
   (guarded: standards.test.js builds the database from every file) (audit for the people tests)
6. **The free plan has room to grow.** The database stays under 250 MB (half of the free 500 MB),
   and every table that grows with each tap or visit (sent pushes, slow-down counters, feedback)
   has a cap or a cleanup. (audit)
7. **No table nobody uses.** Every table is read or written by the site, a server function or a
   workflow; a removed feature's tables are dropped after Titus's yes (Code 3). (audit)

## 14. GitHub

1. **main is locked** (Security 12): no direct pushes, no force pushes, and these checks must pass
   before a merge: `gate` (Tests), `screens` (Visible change), `mutants` (Mutation), `again` (New
   tests run 3 times) and `pr-text` (Tidy GitHub). (audit: GitHub's ruleset "Lock main")
2. **GitHub's guards are on**: secret scanning, push protection, Dependabot alerts and security
   updates, and `.github/dependabot.yml` checks both the npm packages and the Actions every week.
   (guarded: standards.test.js "GitHub 2" for dependabot.yml) (audit for the settings)
3. **Every Action is pinned to an exact commit and no checkout keeps the write key** (Security 9).
   (guarded: standards.test.js)
4. **Every workflow names the least rights it needs** (`permissions:` at the top) **and every job
   has a time limit** (`timeout-minutes`), so a stuck job can't eat the free minutes.
   (guarded: standards.test.js "GitHub 4")
5. **No workflow pushes to main.** A bot writes to its own branch (`movie-bot-data`, the scores
   branch) and the site reads it from there. (guarded: standards.test.js "GitHub 5")
6. **Branches are tidy.** Merged branches are deleted (Shipping 6), and no branch without an open
   pull request is older than 14 days, apart from the bots' own branches (rule 5). The "Tidy GitHub"
   check lists any once a day, and its "Clean old branches" button deletes them. (guarded: github-check.test.js "untidy", standards.test.js "GitHub 6
   and 7")
7. **Pull requests are tidy.** Each names its Linear issue and has a "## Suggestions" heading
   (Shipping 3), checked by `pr-text` on every pull request (Dependabot's own are let off). Each has
   a `Visible change:` line when a screen changes (Tests 13), and none sits open for over 7 days
   without an update (the daily "Tidy GitHub" check). (guarded: github-check.test.js
   "prTextProblems", standards.test.js "GitHub 6 and 7")
8. **Every pull request check reports on every pull request**, so the lock on main can require it:
   a check that only matters for some files looks at the changed files inside its job, never with
   `paths:` under `on:` (a pull request without those files would wait for it forever). The For You
   lab is for information only and is the one exception. (guarded: standards.test.js "GitHub 8")

## Titus's exceptions (on purpose)

- **The sign-in slogan "True enthusiasts mark shit down."** stays word for word.
- **Leaked-password checking** needs a paid Supabase plan, so it stays off.
- **`public_profile` can be called signed out**: that's what makes the public profile link work.
