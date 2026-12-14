# The MovieMarkey standard

The bar every change has to clear. **The goal is B+ or better in every area of a cold review.**
Titus's test: if a review still finds something to fix, the bar wasn't high enough, so we raise it.

## How grading works

- An area is **B+ only when every rule in its section holds**, apart from the "Titus's
  exceptions" at the bottom. One broken rule caps the area at B. A broken privacy or security
  promise caps the area at C.
- **Known gaps count as broken rules.** `KNOWN_GAPS` in `tests/standards.test.js` lists every rule
  break we know about. An area with a gap there is not B+ yet, however close it is.
- A rule tagged **guarded** names the test file that fails when the rule breaks, and `tests/standards.test.js` checks that the file exists, so a rule can't claim a
  guard it doesn't have.
- **(audit)** means a person or the monthly cold review checks it, because no free automatic
  check can yet. Each one is a candidate for a new test.
- Speed numbers use the phone setup: Playwright phone (375 x 812), 4x slower CPU, "Fast 4G".
  "100 people" means 100 active accounts with 50 friends' worth of data between them.

## How the ratchet works (tests/standards.test.js)

- **If you break a rule in a new place**, the test fails and names it. Fix it there. Never add a
  new entry to `KNOWN_GAPS`.
- **If you fix a known gap**, the test also fails, saying "fixed: take it out of KNOWN_GAPS".
  Delete that line, so the gap can't quietly come back. The list only ever shrinks.

## 1. Privacy

1. **The database enforces every privacy promise on its own.** Nothing a person writes into
   their own record unlocks anyone else's. (guarded: sql.test.js)
2. **Nobody can list everyone.** Strangers see only what the public profile link shows, and only
   for people who chose "Everyone". (guarded: sql.test.js)
3. **Private settings stay private.** Ignored requests, hidden and excluded people, rating limits
   and starter state live where only the owner can read them. (guarded: sql.test.js)
4. **Live updates leak nothing.** No table whose deleted rows name two people is in the
   live-updates list. (guarded: quiet-deletes.test.js)
5. **Every sentence about privacy is true, word for word**: Settings, the tutorial, "What we store",
   Copy my data, site/privacy.html and docs/security.md. A claim in docs/security.md about who a
   database function answers for has a SQL test proving it. (guarded: privacy-panel.test.js) (audit)

## 2. Security

1. **No secrets or passwords in the repo.**
2. **Row Level Security is on for every table, and every rule asks who you are once per query**
   (`(select auth.uid())`, never a bare `auth.uid()`). (guarded: the sql tests for RLS; migration-rules.test.js for `(select auth.uid())` from 0033 on; files 0001-0032 aren't checked)
3. **Every SECURITY DEFINER function is listed in `docs/security.md`** with who may call it and why.
   The Supabase security advisor shows nothing that isn't on that list. (audit)
4. **The Content Security Policy lists only what the page really uses**: no host that nothing
   loads any more (for example Google Fonts after the fonts moved in-house). The site can't be put
   in another site's frame. (guarded: security-hardening.test.js) (audit for leftover hosts)
5. **Everything a person typed goes through `esc()`**; photos go through `safePhoto()`.
6. **Size checks count real bytes**, never a header the sender wrote. (guarded: security-hardening.test.js)
7. **Every guessable thing has a per-person slow-down that survives restarts**: sign-in codes,
   TV link codes, friend codes, server functions. No one person can lock everyone else out.
   (guarded in part: security-hardening.test.js)
8. **Deleting an account needs a recent sign-in.** (guarded: security-hardening.test.js)
9. **`npm audit` shows 0 high problems, GitHub Actions are pinned to exact commits, and no workflow
   keeps GitHub's write key after checkout** (`persist-credentials: false`). (guarded: standards.test.js)
10. **Shared and checked data can only change through a checked door.** Signed-in people have no
    insert, update or delete rights on `movies` or `posters` (new movies go through the `movies`
    function, which checks TMDB), and your record changes only through `patch_me`.
    (guarded: standards.test.js)

## 3. Performance

1. **The first download is 500 KB or less (gzipped).** (guarded: speed.test.js)
2. **Home's first screen is drawn within 2.5 s**, never frozen for more than 200 ms while starting. (audit)
3. **A tap answers within 200 ms** and nothing freezes for more than 100 ms after it. (audit)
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
   as the fallback inside `var()`. (guarded: standards.test.js)
2. **A small set of sizes.** 8 text sizes (`--fs-1` to `--fs-8`) and 8 display sizes (4 headlines,
   2 drawn-poster titles, 2 stars), 6 corner radii, 6 layers and 4 breakpoints, all as variables in
   themes.css, including the size inside a `font:` shorthand. **No text under 12 px anywhere**, including the smallest end of a `clamp()` and the
   titles on drawn posters. (guarded: standards.test.js)
3. **One red button per screen.** Everything else uses the quieter see-through style
   (`.btn.see-through`). (guarded: one-red.test.js)
4. **No neon.** A coloured glow only lives inside the Neon look's own theme block.
5. **One glass style:** pop-outs join `glass.css`, dropdowns use `ui/glass-select.js`, and Home's
   tiles all share one card style. No gradient tiles, no lonely tiles, no gaps in a row.
6. **No grey helper text under headings** (ⓘ instead) (guarded: tips.test.js). **Empty spots use
   `emptyState()`, broken pages `oopsPage()`** (guarded: empty-states.test.js).
7. **No fixed `style="..."` in templates**; inline style only for values that change.
8. **One home per CSS class.** Only the layer files (themes, glass, snappy, easy-use) add to another
   file's class.

## 5. Ease of use

1. **One welcome, one message.** Markey's words and every counter name the same number, taken
   from one constant (if Markey says 3, the counter says "0 of 3"). A tip never shows on the same
   visit as the tutorial, and never covers a button. (guarded in part: onboarding.test.js) (audit)
2. **The main button of every screen is on screen without scrolling** at 360 x 640, 375 x 667,
   1024 x 768 and 1366 x 768, the sign-in page included. (audit)
3. **Every tap target is at least 44 x 44 px on touch screens**, text links in footers included.
   (guarded in part: tips.test.js) (audit for real layout)
4. **No sideways scroll at 320 px wide.** (guarded: phone-width.test.js)
5. **Same words everywhere:** failures end "Try again.", confirms say "Yes, <verb> it", forms close
   with "Cancel". Titus's own wording is kept.
6. **Offline mode works on a real phone**: the service worker registers without errors. (audit)

## 6. Accessibility

1. **axe-core finds 0 problems** on every tab, the movie page and Settings, apart from the zoom
   exception. (guarded: a11y.test.js)
2. **Text contrast is at least 4.5:1** (3:1 for big text), including text over posters. (guarded: a11y.test.js)
3. **Everything works with only a keyboard**, arrow keys along poster rows included.
4. **Headings go in order** on every tab.
5. **No text under 12 px** (see Visual 2), because zoom is off and small text can't be enlarged.

## 7. Code

1. **No file over 400 lines** (movie data in `src/data` doesn't count). (guarded: standards.test.js)
2. **ESLint runs on every pull request with 0 warnings.** (checked by `npm run lint` on every pull request)
3. **A removed feature leaves nothing running**: no code, no styles, no 60-second checks, no
   live-update entries, and (after Titus's yes) no tables. (guarded: standards.test.js)
4. **One build.** Nothing is built or tested that nobody uses (the old v1 page included). (guarded: standards.test.js)
5. **No silent limits**: when a cap is hit, the person is told in plain words.
6. **Draw only what changed.**
7. **Traps get an "If you do this / Then this happens" comment** where the trap is.

## 8. Tests

1. **Coverage is reported on every pull request**: 80% of lines or more in `src/logic`, `src/store`
   and `src/v2`. (reported: `npm run test:coverage` in test.yml)
2. **Tests cover what jsdom can't see**: live updates, download sizes, and layout in a real browser.
3. **A test never locks in a bug.**
4. **Test files are named after the feature they check**, never the session that wrote them.
5. **The full suite finishes in under 6 minutes on GitHub and runs once per commit** (publishing
   reuses the test result instead of running everything again). (audit)

## 9. Docs

1. **Docs name only things that exist**: features, numbers, files and `npm run` commands.
   (guarded: standards.test.js for npm scripts and STANDARDS.md's own wording) (audit)
2. **The repo can rebuild the live database.** Migrations are numbered with no gaps, the README's
   Database list names the newest one (guarded: standards.test.js), and every migration applied live
   has a file in the repo with the same body. Whoever applies a migration checks the live list
   against the files in the same sitting. (audit)
3. **Every privacy or security change updates `docs/security.md` in the same pull request.**
4. **No exact counts that go stale** (the movie bot adds movies every month): say "about 10,000
   movies", not "9,789".

## 10. Shipping

1. Branch, pull request, every GitHub check green, Titus merges.
2. Database change: a new numbered migration with a test, applied only with Titus's yes.
3. A pull request lists what it didn't build under "Suggestions".
4. Free to run only (GitHub Pages, Supabase free, TMDB free). AI stays off on the website.
5. **A cold review runs once a month** (the moviemarkey-audit skill), and every finding becomes
   either a fix or a stricter rule here.

## Titus's exceptions (on purpose)

- **Pinch zoom is off** (his call). Settings' text size (up to 130%) covers it, and no text may be
  under 12 px. Reviewers will still flag it: with zoom off, Accessibility tops out at B+.
- **The sign-in slogan "True enthusiasts mark shit down."** stays word for word.
- **Leaked-password checking** needs a paid Supabase plan, so it stays off.
- **`public_profile` can be called signed out**: that's what makes the public profile link work.
