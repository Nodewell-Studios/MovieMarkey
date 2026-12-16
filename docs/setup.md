# Setting up MovieMarkey, step by step

The code for the database, server functions, TMDB movie data and v1 import already exists
and is tested (`tests/supabase.test.js`, `tests/migrations-sql.test.js`). What's left needs accounts that only
you can make. Do these in order. Each step says what you'll have when it's done.

## The free plan

MovieMarkey costs nothing to run. Every service below is on a free tier, and three rules keep it that way:

- **No money, no ads.** TMDB's free API and the free hosting are for non-commercial projects only.
- **No Apple sign-in.** It needs a paid Apple Developer account (about $99 a year). Google and Microsoft are free.
- **Markey's AI is off.** On our own site, AI is charged per request. TMDB gives every movie an
  overview, cast and poster for free, and For You never used AI. The AI code was removed on
  Dec 14 2026 (NOD-528); git history has it (commit `50dd4b9`) in case you ever want it.

## 1. Free accounts (about 20 minutes)

| Account | What it's for | Cost |
| --- | --- | --- |
| [Supabase](https://supabase.com) | Database and sign-in | Free plan: 2 projects, 500 MB each |
| [TMDB](https://www.themoviedb.org/settings/api) | Posters, movie details, cast | Free for non-commercial use, with credit |
| Google Cloud and Microsoft Entra | The "Sign in with" buttons | Free |
| GitHub (you have it) | Hosts the website on GitHub Pages | Free |

Done when: you can log in to each.

## 2. Database: done (Dec 8, 2026)

Project **Moviemarkey** in the **Nodewell** organization (free plan, region us-east-2).
Claude set it up through the Supabase connector:

- Ran every file in `supabase/migrations/` in order, through the connector (not the Supabase CLI). Every later file was applied the same way.
- Supabase's security check: 0 problems. Speed check: only "index not used yet" notes,
  which go away once people use the site.
- The website's public settings are in `src/shared/config.js`.

To change the database later: add a NEW numbered file in `supabase/migrations/`, run
`npm test` (the SQL tests run every file in order), then ask Claude to apply it through the
Supabase connector.

If you do this: run `supabase db push`
Then this happens: the CLI sees every file as new (the live list uses timestamps, the files use 0001-0025) and tries to run them all again. Don't.

### How the files and the live list line up

The live database records each migration as a timestamp version plus a name, in the order it
was applied. The files use plain numbers. They are the same changes, but:

| File | Live name | Note |
|---|---|---|
| 0001-0003 | `init`, `heartbeat`, `speed` | names have no number |
| 0004-0014 | `0004_posters` ... `0014_public_profile` | same names |
| 0015_two_step | `0015_two_step` | ran AFTER 0016 and 0017 live (order doesn't matter, they don't depend on each other) |
| 0016_feedback | `0016_feedback` | |
| 0017_certified_original | `certified_original` | |
| 0018_block_and_find | `0018_block_and_find` | |
| 0019_push, 0020_push_keys | `push`, `push_keys` | |
| **0021_contact** | **`0020_contact`** | the live name has the wrong number; same SQL as the file |
| 0022_lock_names | `lock_names` | |
| 0023_limits, 0024_tighten | `limits`, `tighten` | |
| 0025_friends_read_all_reviews | same | |

Two live names are off (`0020_contact` for file 0021, and the unnumbered ones). Nothing breaks:
the live list is only a record. To check the database matches the files, ask Claude to compare
the live tables and policies with the SQL, don't compare the version names.

If you do this: edit tables in the dashboard by hand
Then this happens: the files and the real database drift apart, and the tests stop proving anything.

## 3. Sign-in: Google done (Dec 8, 2026)

- **Google:** Google Cloud project `moviemarkey`, OAuth client "MovieMarkey website"
  (JavaScript origins `https://moviemarkey.com` and the old `https://titusmacphee7-debug.github.io`, redirect
  `https://bzrdmpwpobqgackirbao.supabase.co/auth/v1/callback`). Turned on in Supabase.
- **Email and password sign-up: off.** MovieMarkey only signs people in with Google
  (and later Microsoft), so the unused door is closed.
- **Supabase URL settings:** Site URL `https://moviemarkey.com/`, allowed redirects
  `https://moviemarkey.com/**`, `https://www.moviemarkey.com/**` and the old
  `https://titusmacphee7-debug.github.io/MovieMarkey/**`.
- **Before friends sign up:** Google's sign-in screen is in "Testing" mode, which only lets
  listed test users in. In Google Cloud: Google Auth Platform → Audience → **Publish app**.
  Basic sign-in (name, email, photo) needs no review from Google.
- **Microsoft: later, optional.** Same idea, in Microsoft Entra; Supabase calls it "Azure".

## 4. Secrets for the server functions: done (Dec 8, 2026)

Secrets go into Supabase, never into the code, the page or a chat. Claude can open the form
for each one (the value goes straight into the Supabase dashboard, Claude never sees it):

| Name | Value |
| --- | --- |
| `TMDB_TOKEN` | TMDB's "API Read Access Token" (needs the TMDB account) |
| `SITE_URL` | Optional extra address allowed to call the functions. They already allow `https://moviemarkey.com` and `https://www.moviemarkey.com` (`supabase/functions/_lib/site.ts`); the old github.io address was taken off on Dec 16 2026 |
| `DTDD_API_KEY` | DoesTheDogDie.com API key, free plan (saved). From doesthedogdie.com/profile → API. Free plan: non-commercial, 5,000 lookups a month, "Powered by DoesTheDogDie.com" credit required |

## 5. Server functions: done (Dec 8, 2026)

| Function | Does |
| --- | --- |
| `movies` | For signed-in people only: poster lookups for movies people add, TMDB search, and **Delete my account** |
| `catalog-fill` | Fills poster, overview, cast and TMDB number for every catalog movie, ahead of time. Takes no input, skips what's done. All 209 filled on Dec 8, 2026 |

To redeploy after a change: `npm run functions:shared`, then ask Claude to deploy it through the Supabase connector.

Don't deploy `markey`: that's the AI, and it would need a paid key. (The AI is off on the website.)

The functions use Supabase's new keys (`supabase/functions/_lib/keys.ts`). The old "anon" and
"service_role" keys stop working at the end of 2026.

## 6. Keep Supabase awake (2 minutes): to do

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
- [x] Markey's AI buttons hidden (they hide when no AI is available)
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
