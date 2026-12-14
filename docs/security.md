# Security in MovieMarkey

## Where untrusted data comes from

Anything we didn't write ourselves is untrusted:

1. **Friends' records:** their entries, reviews, notes, taste summary and starter
2. **Movies people added**, and saved overviews and cast
3. **Claude's answers:** they can be wrong or oddly shaped
4. **Friends' names and avatars** from sign-in
5. **This browser's storage**

## What protects against what

| Risk | Protection | Proved by |
| --- | --- | --- |
| A friend's text becomes code on your screen (XSS) | Every value goes through `esc()` before it joins the HTML | `tests/page.test.js` loads the real page with attack text in every field and checks after every step. Removing `esc()` from any of 5 places makes it fail |
| A bad record crashes the page for everyone | `logic/validate.js` fixes or drops wrong types, huge text, impossible ratings and unsafe ids, once, as data arrives | `tests/validate.test.js`, `tests/store.test.js` |
| Ids like `__proto__` breaking plain objects | `isSafeId()` refuses them everywhere | `tests/validate.test.js` |
| Reading a friend's review of a movie you haven't seen | `logic/privacy.js` hides it until you've marked it Watched | `tests/logic.test.js`, `tests/page.test.js` |
| Someone outside a movie night reading it, its guest list or its chat (v2) | Database rules: only the host and the invited can read a night; only the host invites, and only friends; you answer only your own invite and delete only your own chat lines (`supabase/migrations/0009_movie_nights.sql`) | `tests/sql.test.js` tries each one as a friend who wasn't invited and as a stranger |
| (Challenges removed Dec 2026; tables kept until dropped) Someone outside a challenge reading it or its leaderboard, or writing someone else's count (v2) | Database rules: only the host and the people in it can read a challenge; only the host invites, and only friends; you change only your own row (your answer and your count) and nobody can edit the challenge itself (`supabase/migrations/0013_challenges.sql`) | `tests/sql.test.js` tries each one as a friend who wasn't invited and as a stranger |
| A stranger downloading every member's name and picture (v2) | Database rule: the profiles table shows you only your own row. Other people's name and picture come from `profile_cards(ids)`, which only answers for ids you already hold (`supabase/migrations/0022_lock_names.sql`) | `tests/sql.test.js` |
| A tracking picture: a profile picture on someone's own server, so they see who loads it (v2) | A picture is a drawn one or a Google sign-in photo, nothing else. Checked by the database (`private.avatar_ok`) and again by the page (`logic/profile-look.js` `safePhoto`) | `tests/sql.test.js`, `tests/friends-social.test.js` |
| A stolen password skipping 2FA through a server function (v2) | `movies`, `push` and `tv` ask `twoStepOk()` (`src/v2/two-step.js`) after checking who you are, the same question the database rules ask | `tests/two-step-server.test.js` |
| Someone saving a wrong poster for everyone (v2) | The `movies` function only looks up posters for movies in the movies table, by their saved title (`posterJobs` in `src/v2/tmdb.js`) | `tests/two-step-server.test.js` |
| One person filling the free database with rows (v2) | A most-per-person on every table people add to (`private.row_limit` in `supabase/migrations/0023_limits.sql`) | `tests/sql.test.js` |
| One person using up the free outside lookups (v2) | The `movies` function slows each person down (`makeLimiter` in `src/v2/rate.js`) and counts a site-wide daily budget in the database (`spend_budget`, 0023). The count holds nothing about who asked | `tests/rate.test.js`, `tests/sql.test.js` |
| A big library that won't save (v2) | A record may be up to 1 MB, room for the 5,000 movies the site allows (0023) | `tests/sql.test.js` |
| A blocked person still in your movie nights, or their sent movies staying (v2) | A block also deletes sent movies and takes each of you out of the other's nights; guests at a third person's night stop seeing each other's chat lines (`private.after_block`, `supabase/migrations/0024_tighten.sql`) | `tests/block-find-sql.test.js` |
| Made-up words as a "favourite" on a public page (v2) | `public_profile()` only returns a favourite that is a real movie whose title matches its id (`private.movie_slug`, 0024) | `tests/sql.test.js` |
| A stranger's made-up name popping up on your phone (v2) | A friend request pop-up says "Someone" unless you share a friend (`plan` in `src/v2/push-server.js`) | `tests/push.test.js` |
| A vulgar name, or slurs and sexual words in a review, list name or chat (v2) | A word list (`src/data/blocked-words.js`): names and titles block swearing too, reviews and chat block slurs, hate and sexual words. The page says so before saving (`src/logic/words.js`); the database refuses it anyway (`private.words_bad`, `supabase/migrations/0032_block_words.sql`). No photo uploads at all: a picture is drawn or the Google sign-in photo | `tests/words.test.js`, `tests/words-sql.test.js` |
| Our server made to send requests to any website (v2) | A pop-up device must be a Google, Apple, Mozilla or Microsoft push address: database check `push_subs_real_service` (0024) and `PUSH_HOST` in `src/v2/push-server.js` | `tests/push.test.js`, `tests/sql.test.js` |
| Lookups answering before the 2FA code (v2) | `find_people` and `my_original_number` ask `two_step_ok()` too (0024) | `tests/two-step-sql.test.js` |
| A TV key that works forever, or endless link codes (v2) | The `tv` function unlinks a TV not opened for 90 days, allows 10 codes per 10 minutes per internet address and 300 waiting at once | read the code: `supabase/functions/tv/index.ts` |
| `catalog-fill` open to the internet (v2) | Live it is the "off" version (`supabase/functions/catalog-fill/off.ts`) except during a fill run | `docs/adding-movies.md` |
| Writing into someone else's record | Database rule: each person writes only under `people/<their id>` | Set when the page is published (`people/{self}` rule) |
| Movie titles steering Claude (prompt injection) | Titles go into prompts quoted, as data. Every answer is checked before use | `tests/validate.test.js` |
| AI usage running up | Buttons only, daily and weekly limits, cheapest tier, details saved once | `tests/logic.test.js` |
| Unsafe links | Links are built in `logic/links.js`: always `https://`, encoded, opened with `noopener` | `tests/page.test.js` checks every link |
| A change lost while loading | Changes are refused until saved data has loaded | `tests/store.test.js` |
| A compromised build tool or Action | Exact versions, `npm audit` in CI, Actions pinned to commits, Dependabot | `.github/` |
| Secrets in the code | There are none. The page never holds an API key; v2 keeps the AI key on a server | |

## Known limits of v1 (fixed in v2)

- **Friends are Editors.** Claude's sharing needs friends at Editor level to save their own
  movies, and Editors can also publish a new version of the page. Only invite people you trust.
- **The privacy gate hides reviews; it doesn't lock them.** Someone who reads the raw data
  directly could see every review. v2 turns it into a database rule.
- **AI limits are counted in each person's own record**, so a determined person could reset
  their own count. v2 checks limits on a server.
- **Shared movies and details can be overwritten** by anyone who can save. Everything shown
  is still checked and escaped, so the worst case is a wrong title or overview.

## Rules for new code

1. New kind of shared data? Add a `validate…()` in `logic/validate.js` and call it where the
   data arrives, in `store/store.js`.
2. Showing any value in HTML? Wrap it in `esc()`. `markeySays()` takes HTML: only our own wording.
3. New link to another site? Build it in `logic/links.js`.
4. New AI button? Check `canUseAi()` first. See `ui/markey-actions.js`.
5. Then add a line to `tests/page.test.js` that puts attack text in the new field.
