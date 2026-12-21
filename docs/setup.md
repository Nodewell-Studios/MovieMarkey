# Setting up MovieMarkey's accounts, step by step

The website's database, server functions and TMDB movie data are built and tested
(`tests/store/supabase.test.js`, `tests/database/migrations-sql.test.js`). Most steps below are done; the ones still
open need accounts that only you can use. Each step says what you'll have when it's done.

## The free plan

MovieMarkey costs nothing to run. Every service below is on a free tier, and three rules keep it that way:

- **No money, no ads.** TMDB's free API and the free hosting are for non-commercial projects only.
- **No Apple sign-in.** It needs a paid Apple Developer account (about $99 a year). Google is free.
- **Markey's AI is off.** On our own site, AI is charged per request. TMDB gives every movie an
  overview, cast and poster for free, and For You never used AI. The AI code was removed on
  Dec 14 2026 (NOD-528); git history has it (commit `50dd4b9`) in case you ever want it.

## 1. Free accounts (about 20 minutes)

| Account | What it's for | Cost |
| --- | --- | --- |
| [Supabase](https://supabase.com) | Database and sign-in | Free plan: 2 projects, 500 MB each |
| [TMDB](https://www.themoviedb.org/settings/api) | Posters, movie details, cast | Free for non-commercial use, with credit |
| Google Cloud | The "Sign in with Google" button | Free |
| GitHub (you have it) | Hosts the website on GitHub Pages | Free |

Done when: you can log in to each.

## 2. Database: done (Dec 8, 2026)

Project **Moviemarkey** in the **Nodewell** organization (free plan, region us-east-2).
Claude set it up through the Supabase connector:

- Ran every file in `supabase/migrations/` in order, through the connector (not the Supabase CLI). Every later file was applied the same way.
- Supabase's security check: only the warnings `docs/security.md` lists, each with its reason.
- The website's public settings are in `src/shared/config.js`.

To change the database later: add a NEW numbered file in `supabase/migrations/`, run
`npm test` (the SQL tests run every file in order), then ask Claude to apply it through the
Supabase connector.

If you do this: run `supabase db push`
Then this happens: the CLI sees every file as new (the live list uses timestamps, the files use plain numbers) and tries to run them all again. Don't.

### How the files and the live list line up

The live database records each migration as a timestamp version plus a name, in the order it
was applied. Since Dec 16 2026 every live name is its file's name (`0001_init` ... the newest),
so the two lists read the same. (Twelve old live names had no number or the wrong one; Titus
said yes to renaming them. Only the names changed, nothing in the database.)

Two things still differ, on purpose:

| What | Why it's fine |
|---|---|
| The live order: 0015 ran after 0016 and 0017; 0026 to 0032 ran out of order, and 0035 after 0037 | Each one stands on its own. The tests build the database from the files in number order, so that order works too |
| `0016_feedback.sql` has one more rule at the end than the live copy (the `two_step` rule, added by PR 142) | Live, 0015 ran after 0016 and gave feedback the same rule. Both end with the same four rules |

Last checked against the live list (`list_migrations`): **0040_real_names_allowed**, Dec 21 2026:
0001 to 0039 live, every body the same as its file (apart from 0016 above). 0040 goes live with
Titus's yes in the same sitting its pull request merges. Whoever applies a migration checks the
live list again in the same sitting and moves this line to the newest file
(`tests/checks/docs.test.js` fails until it names the newest).

If you do this: edit tables in the dashboard by hand
Then this happens: the files and the real database drift apart, and the tests stop proving anything.

## 3. Sign-in: Google done (Dec 8, 2026)

- **Google:** Google Cloud project `moviemarkey`, OAuth client "MovieMarkey website"
  (JavaScript origins `https://moviemarkey.com` and the old `https://titusmacphee7-debug.github.io`, redirect
  `https://bzrdmpwpobqgackirbao.supabase.co/auth/v1/callback`). Turned on in Supabase.
- **Email and password sign-up: off.** MovieMarkey only signs people in with Google, so the
  unused door is closed in Supabase. The page's email + password code (`src/store/auth-email.js`)
  is still there, ready if it's ever switched on.
- **Supabase URL settings:** Site URL `https://moviemarkey.com/`, allowed redirects
  `https://moviemarkey.com/**`, `https://www.moviemarkey.com/**` and the old
  `https://titusmacphee7-debug.github.io/MovieMarkey/**`.
- **Before friends sign up:** Google's sign-in screen is in "Testing" mode, which only lets
  listed test users in. In Google Cloud: Google Auth Platform → Audience → **Publish app**.
  Basic sign-in (name, email, photo) needs no review from Google.
- **Microsoft: dropped for now** (Dec 12 2026: Microsoft refused the sign-in, AADSTS90072). The
  button is hidden. Supabase calls it "Azure" if it ever comes back.

## 4. Secrets for the server functions: done (Dec 8, 2026)

Secrets go into Supabase, never into the code, the page or a chat. Claude can open the form
for each one (the value goes straight into the Supabase dashboard, Claude never sees it):

| Name | Value |
| --- | --- |
| `TMDB_TOKEN` | TMDB's "API Read Access Token" (needs the TMDB account) |
| `SITE_URL` | Optional extra address allowed to call the functions. They already allow `https://moviemarkey.com` and `https://www.moviemarkey.com` (`supabase/functions/_lib/site.ts`); the old github.io address was taken off on Dec 16 2026 |
| `DTDD_API_KEY` | DoesTheDogDie.com API key, free plan (saved). From doesthedogdie.com/profile → API. Free plan: non-commercial, 5,000 lookups a month, "Powered by DoesTheDogDie.com" credit required |
| `VAPID_KEYS` | Optional: the key pair for phone pop-ups (`push`). Without it, `push` uses the pair saved in the database |
| `TV_CATALOG_URL` | Optional: where `tv` reads the movie list. Without it, `https://moviemarkey.com/catalog.json` |

## 5. Server functions: done (first ones Dec 8, 2026)

| Function | Does |
| --- | --- |
| `movies` | For signed-in people only: poster lookups for movies people add, TMDB search, Find it on TMDB, details, where to watch, triggers, and **Delete my account** |
| `push` | Phone pop-ups: saves this device's pop-up address and sends a pop-up when a friend does something that involves you |
| `tv` | The Roku TV app: link codes, the linked TV's Home, and the TV settings on the website |
| `catalog-fill` | Fills poster, overview, cast and TMDB number for every catalog movie, ahead of time. Live it is the "off" version except during a fill run (`docs/adding-movies.md`) |
| `catalog-import` | Adds a list of well-known TMDB movies to the catalog. Live only while an import runs (`docs/adding-movies.md`) |

To redeploy after a change: `npm run functions:shared`, then ask Claude to deploy it through the Supabase connector (only with your yes).

The functions use Supabase's new keys (`supabase/functions/_lib/keys.ts`). The old "anon" and
"service_role" keys stop working at the end of 2026.

## 6. Keep Supabase awake (2 minutes): to do

Right now the job runs and fails twice a week (Dec 11 and Dec 15 2026), because the two secrets
below aren't added yet.

Free Supabase projects pause after a week with little activity. A free GitHub Actions job
(`.github/workflows/keep-alive.yml`) reads the one-row `heartbeat` table twice a week. To turn
it on, in GitHub: **Settings → Secrets and variables → Actions**, add two secrets:

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | `https://bzrdmpwpobqgackirbao.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_...` value in `src/shared/config.js` |

Both are public (the website uses them too), so they're fine to copy from the repo.

## 7. Built (Dec 8, 2026)

- [x] Sign-in screen (Google) (`store/connect.js` and `store/auth.js`)
- [x] Markey's AI buttons hidden, then removed with the AI code (Dec 14 2026)
- [x] Posters from TMDB on cards, the TMDB logo on each movie's card linking to its TMDB page,
      and the TMDB credit and logo in Settings → About
- [x] "Bring your v1 movies" was in Settings; removed Dec 12 (only Titus used the old site)
- [x] Privacy Policy and Terms pages (`site/`), run by NodeWell, North Carolina law
- [x] GitHub Pages workflow: builds, tests, then publishes

## 8. Before friends join (you): tracked in Linear as NOD-374

- [ ] Google Cloud → Google Auth Platform → Audience → **Publish app** (right now only test users can sign in)
- [ ] Google Cloud → Branding: add the Privacy Policy and Terms links
      (`https://moviemarkey.com/privacy.html` and `/terms.html`)
- [x] GitHub → Settings → Pages → Source: **GitHub Actions** (done Dec 8, 2026; the site is live)
- [ ] Step 6 above (keep Supabase awake)
- [ ] Use it yourself for a bit, then send friends your friend link (Friends tab)
