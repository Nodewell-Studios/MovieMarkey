# How MovieMarkey works

## What happens when you tap a poster

1. `ui/events.js` catches the tap (the `open` tap in `ui/tap-events.js` reads `data-open`) and sets `ui.sheet` to that movie's id.
2. It calls `render()`, which draws `ui/movie-page/sheet.js` over the page.
3. Tapping **Watched** is caught in `ui/events.js`, which calls `store.setStatus(...)` in `store/store.js`.
4. The store updates your data right away so the screen changes instantly, then saves half a second later through the adapter (`store/adapters/`). Lots of quick taps become one save.
5. While the page is still loading, changes are refused with a "Still loading" message. Otherwise the saved copy arriving a moment later would overwrite them.

If you do this: change your data in `store.js` without going through `changeMe()`
Then this happens: the screen updates, but nothing is saved. A reload loses it.

## Data from other people

Friends' records, added movies, saved details and this browser's storage
all pass through `logic/validate.js` once, as they arrive. After that the app trusts the shape.
Everything shown on screen also goes through `esc()` in `ui/dom.js`. See `docs/security.md`.

## Where your data lives

In MovieMarkey's Supabase database (`store/adapters/supabase.js`). The tables and the rules
for who can read and write each one are in `supabase/migrations/`, and the database itself
enforces them (row-level security), not the page's code. A few settings stay on your device
only (`moviemarkey:device` in this browser's storage).

There is one build, the website (`npm run build`). The old v1 page, which ran inside Claude and
saved to Claude's database, was removed in Dec 2026 (NOD-519).

## The adapter contract

Every adapter returns an object with at least these functions (the Supabase one adds more
groups: movie nights, custom lists, Find by name and Block, and your account). `store/store.js` checks every
piece of data that comes back, so an adapter only moves data and never needs its own checks.
`tests/store/store.test.js` has a fake adapter you can copy as a starting point. The real one is
`store/adapters/supabase.js`, which gathers the method groups from the other files in that folder.

| Function | Does |
| --- | --- |
| `kind` | `"shared"` (signed in, friends work) or `"offline"` (the copy on this device, `store/offline.js`) |
| `connect()` | Returns `{ meId, canWrite, note? }` for whoever is signed in |
| `watchPeople(cb, onError)` | Calls `cb(rows, { confirmed })` now and whenever any person record changes. `rows` is `[{ id, data }]` |
| `watchReviews(personId, cb)` | Calls `cb(rows)` with that person's reviews (`id` is the movie id) |
| `watchSentTo(personId, myId, cb)` | Calls `cb(rows)` with recommendations that person sent to me |
| `watchMovies(cb)` | Calls `cb(rows)` with movies people added |
| `saveMe(myId, doc, changes)` | Saves my person record: only `changes` (store/changes.js, through `patch_me`, migration 0029) when given, the whole record when `changes` is null |
| `saveReview(myId, movieId, review)` | Saves `{ text, at }`, or deletes it when `review` is `null` |
| `sendRec(myId, rec)` | Adds `{ to, movieId, note, at }` |
| `watchMySent(myId, cb)` / `watchReplies(cb)` | Movie notes: movies I sent, and replies under sent movies I'm on |
| `sendReply(myId, { recId, text, at })` / `deleteReply(myId, replyId)` | Movie notes: add a reply under a sent movie, or delete my own |
| `findMovies(query)` / `addFromTmdb(tmdbId)` | "Find it on TMDB": the movies server function adds a movie for everyone (nobody can type one in, migration 0035) |
| `getDetails(movieId)` | Reads overview, cast and tags (the server writes them) |
| `names(ids)` | Returns `{ id: { name, avatarUrl } }`. Names are never saved |

Errors are thrown as `{ code }`: `"invalid_argument"` (not allowed), `"quota_exceeded"`,
`"unavailable"` (try again). The store retries `"unavailable"` once.

## The For You algorithm (`logic/for-you/recommend.js`)

For every movie you haven't watched:

```
guess = your baseline (your average rating; for a new person, pulled toward a neutral 3 stars)
      + genre, genre mix, director, actor, decade and age-rating bonus (from how you rated similar movies)
      + up to 0.5 star for being well known (earlier in the catalog = better known), less if you rate small films
      + nudges sized to you (logic/for-you/recommend-tilts.js): see below
      + friend bonus (friends with high taste match who rated it above their own average)
      + 0.5 if a friend sent it to you
```

The nudges (NOD-529) each fix a person the old math got wrong (`tests/logic/for-you-personas.test.js`):

- **Your usual fame.** A movie with 10 times more (or fewer) votes than the movies you rate is
  fine; past that it sinks a little. Someone who loves 200-vote dramas isn't handed blockbusters.
- **What you watch.** 40 horror films rated 2.5 still means you like horror. A genre you watch
  far more of than most movies are gets a lift, whatever the stars.
- **Your era.** "Newer movies" sinks anything before 2000 (and "classics" anything from 2000 on),
  fading as your own ratings take over.
- **Hidden gems.** Titus's choice for new people: your best 3 lesser-known movies that beat the
  usual score for their genres get a small lift, fading as you rate.

Then `diversify()` (`logic/for-you/diversify.js`) makes the row: no director, lead actor or main genre
too often, and one film per series. A series is the same title root ("Toy Story 2") or 2 of the
top 3 actors, same main genre, within 12 years (the Harry Potters).

The order uses the real guess. The guess that's shown never tops 5 stars.

New people start on Home with the quick start: 36 famous posters picked to split tastes, each
with three one-tap buttons. Loved it saves 5 stars, Liked it 4, Not for me 2. They are normal
ratings, so nothing new is stored. Picks show after 3 ratings and the quick start stays until 8.

The optional taste starter adds pretend ratings for genres you love (+1) or skip (-1.5). Each counts like one rated movie, so after 10 or 20 real ratings it barely matters.

If you do this: raise `WEIGHTS.director` in `recommend.js`
Then this happens: movies by directors you rate highly jump up the list.

If you do this: set `WEIGHTS.wellKnown` to 0
Then this happens: a movie nobody has heard of can tie with a classic that has the same genres, and For You fills with forgotten movies.

## Why Home doesn't freeze on an old phone (NOD-516)

Working out the picks for ~10,000 movies and drawing ~20 rows used to happen in one go, and an
iPhone 8 froze for 1.5 seconds while it did. Now it happens in short steps, with a breather
between them so the phone can scroll and show a tap:

1. **The movie files** are read 1,500 movies at a time (`data/movies-file.js`). There are two
   (NOD-527): the ~2,000 best-known movies first, then the rest once Home is on screen. Home can
   be drawn from the first part when all of your movies are in it and your Settings exclude
   nothing (`ui/app/app-start.js homeFromFirst`); the first part carries the whole list's
   numbers, so For You gives its movies the same guesses it gives once every movie is here.
   Every other screen waits for both.
2. **Think first, then draw** (`ui/app/in-steps.js`, `ui/derive.js thinkSteps`): each movie's facts,
   your taste, the two For You lists, who has a page, and Home's rows are each worked out in
   their own step, before the draw. The draw then finds everything ready.
3. **Home goes on the page a part at a time** (`ui/app/parts.js`): about 150 pieces per frame, top
   first. A redraw changes only the pieces that are different, so Mark it on one poster swaps
   that poster's button, not the whole row.

The rule that keeps this safe: the steps only get things ready early. They never decide what
is drawn. Skip them all and the page comes out the same, just in one long go. The tests run
both ways and compare (`tests/tabs/home-in-steps.test.js`), and the quick For You math is checked
against the old plain math pick by pick (`tests/logic/recommend-same.test.js`).

If you do this: call `buildCtx()` and draw without the steps
Then this happens: nothing breaks, but Home's opening is one long freeze again.

If you do this: raise `PER_FRAME` in `ui/app/parts.js` to 2000
Then this happens: all of Home goes on the page in one frame, and that frame is the freeze.

**Search works the same way (NOD-517).** `views/search.js searchParts` hands the app the search
bar, the filters panel and each row as parts, its lower rows wait as grey stand-ins like Home's,
and the parts are written in a step of their own before the draw, on a tap or a typed letter
too (`ui/app/tab-parts.js stale`). The box you type in is never swapped while it shows what you
typed. Tapping Search went from a 0.47 s freeze to about 0.12 s on the iPhone 8 test.

**So do Library, Series, Stats, Diary, Taste and a friend's page (NOD-517).** Each has a `...Parts`
function next to its view (`libraryParts`, `seriesParts`, `statsParts`, `diaryParts`, `meParts`,
`friendsParts`), listed in `ui/app/app.js` under `parts`. Their HTML is written in one step and put
on the page about 150 pieces per frame in the next ones, so no single step is a freeze. Every
part's name starts with its screen's name (`friends-<id>-profile`), so one friend's page is
never patched into the next one's. The Friends list answers `null` and is drawn the plain way.

Code that needs the WHOLE tab on the page (the Stats calendar scrolling to this week, the Diary
putting the cursor in a box) listens for `mm-landed` (`ui/app/tab-parts.js landed`), which comes
after the last frame. `mm-drawn` comes after the first.

If you do this: take `stats: statsParts` out of `parts` in `ui/app/app.js`
Then this happens: Stats works exactly as before, drawn in one go (a 0.36 s freeze on the
iPhone 8 test instead of 0.16 s). That is the way to switch one screen back if it misbehaves.

**A movie's page gets its two bottom rows put into it** (`ui/movie-page/sheet-later.js`). The page shows
first with an empty spot (`.sh-later`); a moment later More like this and More from this
director are written in one step and put where the spot is in the next.

If you do this: draw the whole movie page again to add the rows (it used to)
Then this happens: an old phone writes, styles and lays out the whole page a second time right
after showing it, which was the longest freeze of opening a movie (about 0.23 s).

Two first-time jobs are kept out of the tap that opens a movie: the sound maker is switched on
when a finger first touches the screen (`ui/sound.js`), and the clock writer for "ends around
11:40 PM" is made while the page is idle (`logic/sheet-text.js warmClock`). A panel that's new
on the page slides in by itself; only one that was already there is measured first
(`ui/app/app.js`, `samePanel`). Opening a movie went from a 0.23 s freeze to about 0.15 s on the
iPhone 8 test, and Settings from 0.18 s to 0.15 s.

A tab sliding in is started with the browser's own `view.animate()` (`ui/app/tab-parts.js slideIn`).

If you do this: restart the CSS animation the old way (remove the class, read `offsetWidth`, add it back)
Then this happens: reading `offsetWidth` makes the phone lay out the whole new tab inside the
draw, which was a quarter of the freeze on every tab switch.

**A poster waiting for its picture is plain, still grey** (`styles/components.css`; Titus's
pick, Dec 14). It used to shimmer. A moving shimmer is re-styled and repainted on every frame,
and pictures you can't see are never fetched, so every hidden poster shimmered for ever: over
half of an old iPhone's power on Search, with nothing on screen moving. Posters near the screen
are still the only ones looked up (`ui/near-posters.js`). `tests/app/posters.test.js` checks no
poster rule brings the shimmer back.

## More like this (`logic/for-you/rows.js`)

Every movie's page has a row of up to 12 movies close to it. No AI: each other movie gets points for how alike it is.

```
same director                +3.5
each shared main actor       +1.5 (up to 3)
shared genres                up to +2.5
same decade                  +0.5
```

Highest points first. Two rules keep the row honest: a movie has to share at least one genre, and at most 4 can come from the same director. Movies your exclude lists cover never show. Movies you marked Not interested lose 4 stars of rank, so they sink to the bottom (they are not blocked), and similar ones rank a little lower. Your taste only settles ties.

If you do this: raise `SAME_DIRECTOR_MAX` from 4 to 12 in `rows.js`
Then this happens: The Dark Knight's row is all Christopher Nolan movies and nothing else.

## Friends' reviews (`logic/friends/privacy.js`)

Friends can read all of each other's reviews, watched or not (NOD-479, Dec 13). The database
decides who is a friend: the reviews policy "read if friend" (migration 0025) refuses anyone
else, and anyone blocked. `friendView` only shapes the rows for the page.

## No AI

AI is charged per request, and MovieMarkey stays free to run, so Markey's AI was off on the
website. Its code (the AI buttons, their limits, the prompts and the `markey` server function)
was removed on Dec 14 2026 (NOD-528). The last commit that has it is `50dd4b9`, if it's ever
wanted. For You never used AI, and overview and cast come from TMDB.
