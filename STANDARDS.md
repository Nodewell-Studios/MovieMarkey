# The MovieMarkey standard

The bar every change has to clear. **The goal is B+ or better in every area** (the grades
come from the Dec 14, 2026 cold review). Each rule has a number or a yes/no check, so "is it
good?" has a real answer. If an audit against this file finds nothing to fix, the bar is too
low: raise it.

How to read a rule: **the rule**, then *how we check it*. (guarded) means a test already fails
when the rule is broken. The rest are checked in an audit until a test is added.

An area is **B+ when every rule in its section holds**, apart from the "Known exceptions" at
the bottom. One broken rule caps the area at B; a broken privacy promise caps Privacy at C.

Phone test setup for every speed number: Playwright phone (375 x 812), 4x slower CPU, "Fast 4G".

## 1. Privacy

1. **The database enforces every privacy promise on its own.** Nothing a person writes into
   their own record can unlock someone else's. *SQL tests sign in as a stranger, fill their own
   record with anything, and must read 0 rows of anyone else.* (guarded once the H1 fix lands)
2. **Nobody can list everyone.** A stranger can't page through people's records; they only see
   what the public profile link shows.
3. **Private settings stay private.** Ignored requests, hidden people, excluded people, rating
   limits and starter state live where only the owner can read them, never in the record friends get.
4. **Live updates leak nothing.** No table whose deleted rows name two people (friendships,
   reviews, reactions, invites) is in the live-updates list; those are re-read instead.
5. **The words match the database.** Settings, the tutorial, "What we store", Copy my data,
   site/privacy.html and docs/security.md all describe the rules exactly as the database runs them.
   Only movie-related info about people. (guarded in part: privacy-panel.test.js)

## 2. Security

1. **No secrets or passwords in the repo.**
2. **Row Level Security is on for every table** and every rule writes `(select auth.uid())`.
   (RLS on every table: guarded by the sql tests. `(select auth.uid())`: guarded for every
   migration from 0033 on by tests/migration-rules.test.js. Files 0001-0032 aren't checked; 0033
   rewrote the list and movie night rules, and any older rule the live warnings still list waits
   for the next rewrite.)
3. **Every SECURITY DEFINER function is listed in `docs/security.md`** with who may call it and why.
   The Supabase security advisor shows nothing that isn't on that list.
4. **The site sends a Content Security Policy** (meta tag with the script's hash) and **can't be
   put inside another site's frame**.
5. **Everything a person typed goes through `esc()`**; photos go through `safePhoto()`.
6. **Size checks count real bytes**, never a header the sender wrote.
7. **Limits survive restarts:** per-person slow-downs and daily budgets are counted in a table,
   not in server memory, and no single person can lock everyone else out (TV linking included).
8. **Deleting an account asks you to sign in again.**
9. **`npm audit` shows 0 high problems** and GitHub Actions are pinned to exact commits. (guarded)

## 3. Performance

1. **The first download is 500 KB or less (gzipped).** The movie list loads as its own file
   after the first paint and is kept by the service worker. *A test fails if the page grows past it.*
2. **Home's first screen is drawn within 2.5 s**, and the page is never frozen for more than 200 ms
   at a time while starting.
3. **A tap answers within 200 ms** (Google's "good" mark for taps) and nothing freezes the screen
   for more than 100 ms after it. Opening a movie takes 200 ms or less.
4. **A save sends only what changed** (one movie, not the whole record), and **a live update
   re-reads only the row it names**.
5. **Two devices never wipe each other's changes.**
6. **Starting up makes at most 3 requests before Home can draw** (posters come with the movie list).
7. **Fonts are hosted on moviemarkey.com and never block drawing**; at most 3 families.
8. **Posters load at the size they're shown** (w92, w342, w780) and lazily below the screen.
9. **The installed app falls back to its saved copy after 3 s** on a weak signal.

## 4. Visual design and consistency (OG Netflix, Titus's taste)

1. **Every colour comes from a theme variable.** A raw hex code outside themes.css is only allowed
   as the fallback inside `var()`. *A stylelint rule fails the build otherwise.*
2. **A small set of sizes:** at most 6 corner radii, 8 font sizes, 6 layers (z-index) and 4
   screen-width breakpoints, all as variables. No text under 12 px.
3. **One red button per screen.** Red means "the main thing to do here"; everything else uses the
   quieter glass or outline style (`.btn.see-through`). (guarded: tests/one-red.test.js)
4. **No neon.** A coloured glow is only allowed inside the Neon look's own theme block.
5. **One glass style:** pop-outs join `glass.css`, dropdowns use `ui/glass-select.js`, tiles match
   each other (`tiles.css`). No gradient tiles, no lonely tiles, no gaps in a row.
6. **No grey helper text under headings** (ⓘ instead). (guarded) **Empty spots use `emptyState()`,
   broken pages `oopsPage()`.** (guarded)
7. **No fixed `style="..."` in templates**; inline style only for values that change.
8. **One home per CSS class.** Only the layer files (themes, glass, snappy, easy-use) add to
   another file's class. New class names are unique.

## 5. Ease of use (phone and desktop)

1. **One welcome, not four.** The tutorial has a Skip button from the first screen; after it,
   no intro card repeats it; at most one tip per visit, covering no more than 15% of the screen.
2. **Every tip and hint makes sense for a brand-new account** (no "tap the big title" before there is one).
3. **Every tap target is at least 44 x 44 px on touch screens and visible without a first tap**,
   rating stars included. (guarded for most buttons; needs a real-layout check)
4. **No sideways scroll at 320 px wide.** (guarded)
5. **Same words everywhere:** failures end "Try again.", confirms say "Yes, <verb> it", forms close
   with "Cancel". Titus's own wording is kept.

## 6. Accessibility

1. **axe-core finds 0 problems** on every tab, the movie page and Settings, apart from the known
   exception below. (guarded)
2. **Text contrast is at least 4.5:1** (3:1 for big text and icons), **including text over posters**
   (a dark scrim keeps it there). (guarded for plain colours)
3. **Everything works with only a keyboard:** visible focus, every button reachable, arrow keys
   along poster rows.
4. **Headings go in order** on every tab; no skipped levels.
5. **Screen readers hear changes** (`#say`), and dialogs use a `<dialog>` or an element that
   allows `role="dialog"`.

## 7. Code

1. **No file over 400 lines** (movie data in `src/data` doesn't count).
2. **A code checker (ESLint) runs on every pull request with 0 warnings.** (guarded: `npm run lint`)
3. **No dead code or dead tables.** A removed feature (challenges, Markey AI while it's off) takes
   its code, styles, tests, live-update entries and, after Titus's yes, its tables with it.
4. **No silent limits.** When a cap is hit (5,000 movies, 30 friends loaded, a size limit), the
   person is told in plain words.
5. **Draw only what changed.** A change redraws the panel it touches, not the whole tab.
6. **Traps get an "If you do this / Then this happens" comment** where the trap is.

## 8. Tests

1. **Every file in `src/logic`, `src/store` and `src/v2` has tests, and line coverage there is
   80% or more**, reported on every pull request. (reported: `npm run test:coverage` in test.yml)
2. **Tests cover the things jsdom can't see:** live updates, page size, and tap-target sizes in a
   real browser layout.
3. **A test never locks in a bug** (a test that passes because a hole is open is a bug in the test).
4. **Test files are named after the feature they check**, not the session that wrote them.
5. **The full suite finishes in under 6 minutes on GitHub** (the limit is 10).

## 9. Docs

1. **Docs match the code:** README, docs/, and code comments name only features, numbers and
   commands that exist today (no AI that's off, no 157 movies, no missing npm scripts).
2. **The live migration history matches `supabase/migrations`** file for file, in order, and the
   setup docs give commands that work against it.
3. **Every privacy or security rule change updates `docs/security.md` in the same pull request.**

## 10. Shipping

1. Branch, pull request, every GitHub check green, Titus merges.
2. Database change: a new numbered migration with a test, applied only with Titus's yes.
3. A pull request lists what it didn't build under "Suggestions" instead of building it.
4. Free to run only (GitHub Pages, Supabase free, TMDB free). AI stays off on the website.

## Known exceptions (Titus's choices)

- **Pinch zoom is off** (his call). The Settings text size (up to 130%) covers it instead. This is the
  one axe rule we skip; it keeps Accessibility from a clean A.
- **The sign-in slogan "True enthusiasts mark shit down."** stays word for word.
- **Leaked-password checking** needs a paid Supabase plan, so it stays off; email sign-in stays
  switched off unless it requires long passwords.
- **`public_profile` can be called signed out**: that's what makes the public profile link work.
