# Security in MovieMarkey

## Where untrusted data comes from

Anything we didn't write ourselves is untrusted:

1. **Friends' records:** their entries, reviews, notes, taste summary and starter
2. **Movies people added**, and saved overviews and cast
3. **Friends' names and avatars** from sign-in
4. **This browser's storage**

## What protects against what

| Risk | Protection | Proved by |
| --- | --- | --- |
| A friend's text becomes code on your screen (XSS) | Every value goes through `esc()` before it joins the HTML | `tests/app/app.test.js` loads the real page with attack text in every field and checks after every step. Removing `esc()` from any of 5 places makes it fail |
| A bad record crashes the page for everyone | `logic/validate.js` fixes or drops wrong types, huge text, impossible ratings and unsafe ids, once, as data arrives | `tests/logic/validate.test.js`, `tests/store/store.test.js` |
| Ids like `__proto__` breaking plain objects | `isSafeId()` refuses them everywhere | `tests/logic/validate.test.js` |
| A stranger reading your record or your reviews | Database rules: only you and your friends read your record and reviews, never someone blocked, whatever the stranger writes into their own record (`private.can_see_person`, `supabase/migrations/0026_close_stranger_reads.sql`). Friends read all your reviews, watched or not (0025) | `tests/database/migrations-sql.test.js`, `tests/database/block-and-find-sql.test.js` |
| A friend reading your private settings | Exclude lists, age-rating limit, Not interested, ignored requests, taste starter, dismissed recommendations and the getting-started notes live in `private_prefs`, which only the owner can read or write; a trigger strips them (and the retired AI fields) out of `people.doc` whatever a page sends, and a yes note an old page sends is kept, never lost (`supabase/migrations/0027_private_prefs.sql`, `0039_privacy_leftovers.sql`, list in `src/logic/private-prefs.js`) | `tests/database/migrations-sql.test.js` (friend and stranger read 0 rows; a friend gets no getting-started notes), `tests/store/supabase.test.js` |
| Someone outside a movie night reading it, its guest list or its chat | Database rules: only the host and the invited can read a night; only the host invites, and only friends; you answer only your own invite and delete only your own chat lines (`supabase/migrations/0009_movie_nights.sql`) | `tests/database/migrations-sql.test.js` tries each one as a friend who wasn't invited and as a stranger |
| A stranger downloading every member's name and picture | Database rule: the profiles table shows you only your own row. Other people's name and picture come from `profile_cards(ids)`, which answers only for the exact ids you hand it (1 to 200 at a time, never a list of everyone, and never someone who blocked you). Ids are long random codes that can't be guessed; the page only ever asks for friends and requests (`supabase/migrations/0022_lock_names.sql`) | `tests/database/migrations-sql.test.js` |
| A tracking picture: a profile picture on someone's own server, so they see who loads it | A picture is a drawn one or a Google sign-in photo, nothing else. Checked by the database (`private.avatar_ok`) and again by the page (`logic/friends/profile-look.js` `safePhoto`) | `tests/database/migrations-sql.test.js`, `tests/tabs/friends-social.test.js` |
| A stolen password skipping 2FA through a server function | `movies`, `push` and `tv` all get their opening (who is calling, the 2FA question `twoStepOk()` from `src/shared/two-step.js`, the browser permission slip, the body size count) from one file, `supabase/functions/_lib/request.ts`, so a fix there reaches all three doors; it asks the same question the database rules ask | `tests/server/two-step-server.test.js`, `tests/server/push.test.js`, `tests/server/tv.test.js` |
| Someone saving a wrong poster for everyone | The `movies` function only looks up posters for movies in the movies table, by their saved title (`posterJobs` in `src/shared/tmdb.js`) | `tests/server/two-step-server.test.js` |
| One person filling the free database with rows | A most-per-person on every table people add to (`private.row_limit` in `supabase/migrations/0023_limits.sql`) | `tests/database/migrations-sql.test.js` |
| One person using up the free outside lookups | The `movies` function slows each person down to 300 asks per 5 minutes, counted in the database so a restart doesn't reset it (`lastingLimiter` in `src/shared/rate.js`, `take_turn` in `supabase/migrations/0031_lasting_limits.sql`, which keeps only a salted hash of the key and a count, for about an hour), and counts a site-wide daily budget (`spend_budget`, 0023) | `tests/checks/security-hardening.test.js`, `tests/store/rate.test.js`, `tests/database/migrations-sql.test.js` |
| A huge request filling a server function's memory | `movies`, `push` and `tv` read the body with `readJson()` (`src/shared/rate.js`), which counts the real bytes and stops past the limit. The sender's Content-Length header is never trusted | `tests/checks/security-hardening.test.js` |
| Someone else's script running on the site | A Content-Security-Policy `<meta>` tag (built in `build.mjs`): scripts only from our own files or the page's own inline scripts by their sha256 fingerprint; images, fonts, connections and frames only from the few websites listed there. No `onclick=`/`onerror=` in HTML. The small pages (Privacy, Terms, FAQ, the Roku guide, "page not found") get a tighter one still: our own files only, nothing from any other website (`withSmallCsp` in `build.mjs`) | `tests/checks/security-hardening.test.js` checks every page the publish step copies |
| The site shown inside another site's frame to trick taps (clickjacking) | A frame-buster script in `build.mjs`: inside a frame the page hides itself and tries to open on its own. GitHub Pages can't send a `frame-ancestors` header. Every published page has it, the small pages included | `tests/checks/security-hardening.test.js` |
| Someone at an unlocked device, or with a stolen sign-in token, deleting the account | The `movies` function deletes only within 10 minutes of a real sign-in (`signedInRecently` in `src/shared/two-step.js`, from the token's `amr` times). Otherwise Settings offers "Sign in again" and comes back to the delete box | `tests/checks/security-hardening.test.js` |
| A big library that won't save | A record may be up to 1 MB, room for the 5,000 movies the site allows (0023) | `tests/database/migrations-sql.test.js` |
| A blocked person still in your movie nights, or their sent movies staying | A block also deletes sent movies and takes each of you out of the other's nights; guests at a third person's night stop seeing each other's chat lines (`private.after_block`, `supabase/migrations/0024_tighten.sql`) | `tests/database/block-and-find-sql.test.js` |
| Made-up words as a "favourite" on a public page | `public_profile()` only returns a favourite that is a real movie whose title matches its id (`private.movie_slug`, 0024) | `tests/database/migrations-sql.test.js` |
| A stranger's made-up name popping up on your phone | A friend request pop-up says "Someone" unless you share a friend (`plan` in `src/shared/push-server.js`) | `tests/server/push.test.js` |
| Someone you blocked opening your public profile link and seeing your first name | The public page works signed out, so the database can't tell who is looking. Blocking gives your link a new name with 6 random letters or numbers on the end (about 2 billion endings, too many to guess), so their copy stops working; if that save fails, the toast says to change it in Settings (`freshLink` in `src/store/social.js`, `blockHandle` in `src/logic/friends/public-profile.js`, NOD-539) | `tests/app/block-and-find.test.js`, `tests/database/privacy-stored-keys.test.js` |
| A vulgar name, or slurs and sexual words in a review, list name or chat | A word list (`src/data/blocked-words.js`): names and titles block swearing too, reviews and chat block slurs, hate and sexual words. The page says so before saving, naming the word (`src/logic/words.js`); the database refuses it anyway (`private.words_bad`, `supabase/migrations/0032_block_words.sql`). A real title or name from the catalog that holds such a word ("Carrie Coon") gets through only written out in full (`src/data/allowed-phrases.js`, `private.allowed_phrases`, `0040_real_names_allowed.sql`); the word alone is still refused, and the movie bot leaves out new movies the check would refuse. No photo uploads at all: a picture is drawn or the Google sign-in photo | `tests/logic/words.test.js`, `tests/database/words-sql.test.js` |
| Our server made to send requests to any website | A pop-up device must be a Google, Apple, Mozilla or Microsoft push address: database check `push_subs_real_service` (0024) and `PUSH_HOST` in `src/shared/push-server.js` | `tests/server/push.test.js`, `tests/database/migrations-sql.test.js` |
| Lookups answering before the 2FA code | `find_people` and `my_original_number` ask `two_step_ok()` too (0024) | `tests/database/two-step-sql.test.js` |
| A TV key that works forever, or endless link codes | The `tv` function unlinks a TV not opened for 90 days, allows 10 codes per 10 minutes per internet address (counted in the database, `take_turn`) and 2,000 waiting at once. The address is the one Supabase's front door saw (`clientAddress` in `src/shared/rate.js`), never the first `x-forwarded-for` entry, which the sender can make up, so one person can't fill the list and lock every other TV out | `tests/checks/security-hardening.test.js`, `tests/server/server-functions.test.js` |
| Guessing a TV link code from the website, or hammering a server function | Every ask to `tv` and `push` is counted in the database too (`lastingLimiter`, `take_turn`): typing a TV code 10 tries per 10 minutes each, a TV waiting for its link 400 asks per 10 minutes per internet address, a linked TV or the TV settings 300 asks per 5 minutes per person, pop-ups 60 asks per 5 minutes per person | `tests/server/server-functions.test.js`, `tests/checks/security-hardening.test.js` |
| A table in the private schema read by mistake after a careless grant | `private.blocked_words`, `private.allowed_phrases` and `private.rate_salt` have Row Level Security with one rule that says no to everyone; only the owner's functions read them (`supabase/migrations/0038_private_tables_locked.sql`, `0040_real_names_allowed.sql`) | `tests/checks/standards.test.js`, `tests/database/words-sql.test.js` |
| `catalog-fill` open to the internet | Live it is the "off" version (`supabase/functions/catalog-fill/off.ts`) except during a fill run | `docs/adding-movies.md` |
| Writing into someone else's record | Database rule: you can update only the `people` row whose id is your own | `tests/database/migrations-sql.test.js` |
| A website we no longer own being trusted | The server functions name only `moviemarkey.com` and `www.moviemarkey.com` as allowed callers, and `tv` reads the movie list from `moviemarkey.com` only. The old github.io address is off both lists (`supabase/functions/_lib/site.ts`) | `tests/server/server-functions.test.js` |
| Unsafe links | Links are built in `logic/links.js`: always `https://`, encoded, opened with `noopener` | `tests/app/app.test.js` checks every link |
| A change lost while loading | Changes are refused until saved data has loaded | `tests/store/store.test.js` |
| A compromised build tool or Action | Exact versions, `npm audit` in CI, Actions pinned to commits, Dependabot | `.github/` |
| Secrets in the code | There are none. The page holds only the Supabase address and its publishable key, which are public on purpose. The TMDB, DoesTheDogDie and pop-up keys live in Supabase's function secrets, never in the repo | |
| The live check's Supabase key leaking from GitHub | The "Live check" workflow (`.github/workflows/live-check.yml`, NOD-553) needs a Supabase secret key, saved only as the GitHub secret `LIVE_TEST_KEY` (its own named key, so it can be turned off alone). It runs only from main (after publishing, daily or by hand, never on a pull request). Only the sign-in step gets it, before `npm ci`, using nothing but Node (`scripts/live-sessions.mjs`), and that step uses it for two things only: make the two test accounts and a one-time sign-in link for each, never emailed. The checks themselves run as the test accounts through the normal database rules, with one-hour sign-ins that are masked in the log | `tests/checks/live-check.test.js`, `tests/checks/live-sessions.test.js` |

## Special database functions (SECURITY DEFINER)

A SECURITY DEFINER function runs with its owner's rights, so it skips the table rules. Each
one below is there on purpose, sets `search_path = ''`, and checks what it must itself.
`tests/database/migrations-sql.test.js` fails if a new function appears in `public` without being on this list,
and `tests/checks/standards.test.js` fails if any SECURITY DEFINER function, in either schema, isn't named on this page.

**Callable from the website (`public` schema):**

| Function | Who may call it | Why it skips the rules, and what it checks itself |
| --- | --- | --- |
| `public_profile(handle)` (0014, 0024) | Anyone, even signed out | The public profile link (`u.html`). Answers one handle with only the fields the person turned on, and only real movie titles as favourites |
| `find_people(q)` (0018, 0024) | Signed in, 2FA done | Search by name. Only finds people who turned on "find me by name", never blocked people |
| `my_original_number()` (0017, 0024) | Signed in, 2FA done | Your own place among the first 100 members, nothing about anyone else |
| `profile_cards(ids)` (0022) | Signed in, 2FA done | Names and pictures for up to 200 ids you hand it (the page asks only for friends and requests), block-aware. Replaces reading the profiles table |
| `spend_budget(kind, cap)` (0023) | Server functions only (service_role) | Counts the site-wide daily lookups. No person in it |
| `take_turn(key, cap, secs)` (0031) | Server functions only (service_role) | Counts per-person (or per-address) asks. Saves only a salted sha256 of the key (the salt changes daily) and a count, erased about an hour later |

**Helpers the rules use (`private` schema, not reachable from the website):**
`can_see_person`, `is_friend`, `has_watched`, `has_blocked`, `blocked_either`, `in_night`,
`night_host`, `can_react`, `can_reply`,
`on_rec`, `list_owner`, `two_step_ok`: answer one yes/no question about the signed-in person,
so a rule can ask it without being able to read the table behind it.
`my_people`, `my_lists`, `my_nights`, `my_recs` (0037): each answers "which ids are mine to
read?" once per read (you and your friends; their lists and yours; the nights you host or are
invited to; the sent movies you are on), for the signed-in person only, so a rule doesn't ask per row.
`words_bad(text, strict)` (0032, 0040): says whether a text holds a blocked word. It reads the word
list and the allowed titles and names, which nobody else can, and gives back only yes or no.
Triggers: `handle_new_user` (makes your profile when you sign up), `after_block` (a block
clears shared nights and sent movies), `drop_review_reactions`, `row_limit`, `lists_limit`,
`push_subs_limit`, `feedback_limit` (most-per-person counts), `keep_prefs_private` (0027, 0039: moves
your private settings out of your record into `private_prefs` on every save, whatever a page sends,
and keeps a yes getting-started note in your own private settings), `notes_stay_done` (0039: an
old page can't undo a finished tutorial).

If you do this: add a SECURITY DEFINER function to `public`
Then this happens: anyone with the website's public key can call it, skipping every table
rule. Add it to the table above (and to `ON_PURPOSE` in `tests/database/migrations-sql.test.js`) only after
deciding who may call it, and check that inside the function.

## Rules for new code

1. New kind of shared data? Add a `validate…()` in `logic/validate.js` and call it where the
   data arrives, in `store/store.js`.
2. Showing any value in HTML? Wrap it in `esc()`. `markeySays()` takes HTML: only our own wording.
3. New link to another site? Build it in `logic/links.js`.
4. No AI in the page. Markey's AI was removed (Dec 14 2026). If Titus ever brings it back, the
   key lives in a server function with its own limits, never in the page.
5. Then add a line to `tests/app/app.test.js` that puts attack text in the new field.
