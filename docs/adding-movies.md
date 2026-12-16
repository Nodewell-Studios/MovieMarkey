# Adding movies

Movies get into MovieMarkey two ways. Both pass the same checker (`src/logic/movie-check.js`),
so the list stays complete and has no duplicates.

| Way | Who | What's required |
| --- | --- | --- |
| **Waves**: batches of about 50, added to the catalog in the code | Titus (with Claude) | Everything: title, year, 1 to 3 genres, director, runtime, 1 to 3 main actors |
| **Add a movie** form on the Search tab | Anyone using the site | Title and at least 1 genre. The rest is asked for, not forced |

## A wave, step by step

Each wave is one Linear issue (copy "Movie wave" below). Work through it in order; each step
says what "done" looks like.

1. **Pick the movies.** Write the list in the Linear issue: about 50 titles with years.
   Mix it up: some your friends asked for, some to fill thin genres or decades.
   *Done when:* the issue lists every title and year.

2. **Write the wave file.** Copy `waves/TEMPLATE.json` to `waves/wave-02-<theme>.json` and fill
   in one entry per movie. Claude can write this for you from the list, no AI cost to the site.
   Genres must be from the list in `src/data/genres.js` (it's "Sci-Fi", not "SciFi").
   *Done when:* the file has every movie from the issue.

3. **Check it.** `npm run movies:check -- waves/wave-02-<theme>.json`
   It lists every problem: missing fields, unknown genres, and movies already in the catalog
   (it ignores "The", punctuation and case, and allows a year off by one).
   *Done when:* it says "All good". Nothing is added until it does.

4. **Add it.** `npm run movies:add -- waves/wave-02-<theme>.json`
   This writes `src/data/waves/002-wave-02-<theme>.js` and adds it to `src/data/waves/index.js`.
   *Done when:* it prints "Added N movies".

5. **Test, build, publish.** `npm test` (the whole catalog must pass the full check and have no
   duplicates), then open a pull request. Once Titus merges it, GitHub builds and publishes the site.
   *Done when:* the new movies show up in Search on the live site.

6. **Commit and close.** Commit the wave JSON and the new wave file together, push, and close
   the Linear issue with the count.

If you do this: edit `src/data/movies.js` to add a movie
Then this happens: it skips the wave history. Add a wave instead, even for one movie.

If you do this: change a movie inside a wave file later (a typo, a missing actor)
Then this happens: that's fine. Edit it there and run `npm test` to recheck everything.

## Bringing in movies friends added

Movies added with the form live in the site's database, not in the code. Every so often:

1. Ask Claude to list the movies people added on the live site and write them as a wave file
   (it can read the site's database).
2. Fill in anything the form didn't require (runtime, actors).
3. Run steps 3 to 6 above. The checker skips any that are now duplicates.

Once a movie is in a wave, it's part of the catalog for everyone, with full details.

## Fill posters and details

After a wave is added, the website needs each new movie's poster, overview and cast from TMDB.
That's done once, on the server, for everyone, so nobody waits on TMDB while browsing:

1. `npm run functions:shared` (writes the new movie list into `supabase/functions/catalog-fill/catalog.js`)
2. Ask Claude to redeploy `catalog-fill` and run it. Each run does 30 movies; it says how many
   are `left`, and runs until that's 0. Movies already done are skipped, so running it again is safe.
3. Ask Claude to switch it off again: deploy `supabase/functions/catalog-fill/off.ts` over it (as
   `index.ts`). Between runs the live `catalog-fill` is this "off" version, because the real one
   answers anyone on the internet and reads the whole posters table every call.

If you do this: skip the fill after adding a wave
Then this happens: nothing breaks. The new movies' posters are looked up the first time someone
scrolls past them, but they get no overview or cast until the fill runs.

## The movie bot (new releases, every month)

The movie bot (`scripts/movie-bot.mjs`) keeps the catalog fresh without anyone typing a list.
No AI: it reads TMDB's free API and follows fixed rules (`src/logic/tmdb-wave.js`).

On the 1st of every month the GitHub Action **Movie bot** runs it. It:

1. Asks TMDB for every year's most-rated movies, going back to 1920.
2. Keeps only well-known ones: **300+ votes** for this year and last year (new films are still
   collecting votes), **500+ votes** for anything older. The catalog's least-known movies have
   about 400, so this keeps the same bar.
3. Throws out movies we have (title check, plus same director and year for other titles, like
   "Twelve Monkeys" for "12 Monkeys"), adult, NC-17, explicit and extreme movies (TMDB keywords
   plus a short skip list in `src/logic/tmdb-wave.js`), shorts under 40 minutes, and anything not out yet.
4. Adds up to **300**, best known first, as a normal wave (with their TMDB scores), then runs every test.
5. Saves it to the branch `movie-bot-data`. The run's summary has a link to open a pull request.
   Merge it and the movies are on the site.

It stops adding once the catalog reaches **12,000 movies**. Every 1,000 movies makes the movie file
phones download about 47 KB bigger (about 9,800 movies came to about 450 KB gzipped; 12,000 is about 550 KB).

To run it by hand: Actions tab -> Movie bot -> Run workflow. On a computer: set `TMDB_TOKEN`, then
`npm run movies:bot -- --look` (lists what it would add) or `npm run movies:bot` (adds them).

If you do this: merge the bot's pull request
Then this happens: the new movies show up in Search and For You. Their posters load the first
time someone scrolls past them; overviews and cast come with the next `catalog-fill` run.

If you do this: don't merge it
Then this happens: nothing changes. Next month's run starts again from the site as it is.

## Big waves from TMDB

For hundreds of movies at once (waves 23-69 were made this way), the movie details come
straight from TMDB instead of being typed by hand. The server function `catalog-import`
does it. It's **switched off** between runs: the live copy is the stub in
`supabase/functions/catalog-import/off.ts`, which answers every request with "off".

1. Ask Claude to deploy the real `catalog-import/index.ts` (it needs `TMDB_TOKEN`, already saved).
2. `POST {"page": N}` reads page N of TMDB's most-voted movies (20 a page, pages 1-500) and
   returns them as wave entries: title, year, genres, director, runtime, top 3 cast, US rating.
3. Throw out movies already in the catalog. Check by **TMDB number**, not only by title:
   long official titles ("Borat: Cultural Learnings of ...") slip past the title check.
4. Write waves of 100 to `waves/` and add them the normal way (`movies:check`, `movies:add`).
5. Save posters and details: `POST {"page": N, "keep": [ids]}` (up to 20 ids per call, only
   movies on that page). Then check posters and details both count the same as the catalog.
6. Trailers: `POST {"trailers": true}` checks 100 movies a call for a YouTube trailer and
   says how many are `left`. Run it until that's 0. A movie with no trailer on TMDB is marked
   checked (an empty trailer) so it isn't asked about again.
7. Deploy `off.ts` over it again.

If you do this: forget step 7
Then this happens: anyone who finds the address can make TMDB requests on MovieMarkey's key.
It can't change any data except posters and details of movies on TMDB's list, but turn it off.

TMDB's most-voted list stops at 10,000 movies (500 pages), and the catalog already holds
nearly all of them. Going further means obscure films and a much heavier page.

The import skips NC-17 movies and a few explicit or extreme ones on purpose, so the catalog stays a
place friends can browse without surprises.

## Linear template: Movie wave

> **Title:** Movie wave N: <theme>
>
> **Movies (about 50):** title (year), one per line
>
> - [ ] Wave file written (`waves/wave-NN-<theme>.json`)
> - [ ] `npm run movies:check` says All good
> - [ ] `npm run movies:add` done
> - [ ] `npm test` passes
> - [ ] Built and published; movies show in Search
> - [ ] `npm run functions:shared`, catalog-fill redeployed and run until `left` is 0
> - [ ] Committed and pushed
