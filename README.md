# MovieMarkey

Track movies, rate and review them, build a taste profile, share with friends, and get picks from **Markey**, a little bookmark who knows your taste.

- **Watched**: rate from ½ to 5 stars and write a review
- **Mark it**: save a movie for later (your **Marked** list)
- **Friends**: see each other's taste. Reviews unlock only once you've watched that movie too.
- **Movie nights**: pick a movie and a time, invite friends, and chat about the night. Only the host and the invited see it.
- **Challenges**: goals with a deadline, like 10 Horror movies in October, alone or against friends, with a leaderboard. Movies count when you mark them Watched. Finishing one earns a badge.
- **Movie diary**: every watch by month, with rewatches and the date you can change (`#diary`)
- **Custom lists**: your own named lists, like "Halloween night". Friends can see them.
- **Reactions**: tap 🍿 😂 or 😱 on a friend's rating. Only friends can react.
- **Movie notes**: reply under a movie a friend sent you (instead of messages)
- **Public profile link**: off by default. Turning it on gives a link (`u.html#handle`) that shows your favourite four, top genres and badges to anyone. First name only, never reviews.
- **Badges**: drawn metal pins in five tiers. Equip your favourites on Taste. Finishing a whole series gives a goofy badge and a gold star (**Mark series watched**).
- **More pages**: Stats (`#stats`), Share card (`#share`), Tier list maker (`#tiers`), Watchlist bracket, Marathon planner (`#marathon`), Series tracker (`#series`), Actor and director pages (`#person/...`), Pick for tonight, Pick for the group, Year recap.
- **Cast awards**: wins like "Oscar · Best Supporting Actor" under Key cast, looked up in the browser from Wikidata (free, nothing about you is sent)
- **Themes**: five looks in Settings (Marquee, Midnight, Noir, Neon, Emerald City), each with one small light effect on the header
- **Offline mode**: the installed app opens with no internet and syncs your changes when it's back
- **Notification bell** in the header, **keyboard shortcuts**, hover preview on posters, **Roku TV app** (`roku/`)
- **Swipe mode**: one poster at a time. Right to Mark it, left for Not interested, up if you've seen it (then the stars), down to skip. Arrow keys on a computer.
- **Guess the movie**: one mystery movie a day, the same for everyone. Six guesses, a new clue after every miss, a streak kept in your browser (no AI)
- **Import from Letterboxd**: drop in your Letterboxd export and bring over what you've watched, your ratings, reviews and watchlist. The file never leaves your device.
- **For you**: recommendations from your ratings and friends with similar taste (no AI)
- **Ask Markey**: AI picks, heavily limited (see `src/logic/limits.js`)

Live site: https://moviemarkey.com

## Where everything lives

```
src/
  index.html              the page shell (header, tabs, empty slots the app fills)
  styles/
    base.css              colours, fonts, header, tab bar, page layout
    components.css        posters, buttons, Markey's bubble, the movie sheet, taste charts
    sheet.css             the movie page only (where to watch, links, review box)
    person.css            an actor's or director's page only
    series.css            the franchise tracker only (Series page, series strip, Home row caption)
    swipe.css             swipe mode only (the card stack, stamps, round-up) and its banner on Home
    game.css              "Guess the movie", the daily game (every class starts with gm)
    letterboxd.css        the Import from Letterboxd screen only
    settings.css          the Settings panel only: section list, section cards, phone chips
    themes.css            the looks you can pick in Settings: each theme's colours, and the picker's cards
    stats.css             the Stats page only (charts, the calendar)
    share-card.css        the Share card page only (the preview, the switches)
  data/
    movies.js             the starter catalog (157 movies) + every wave
    cast.js               main cast for the starter movies
    waves/                movie waves added later, one file each (docs/adding-movies.md)
    genres.js             every genre MovieMarkey knows
    franchises.js         movie series, checked by hand: which movies belong together, in release order (and story order)
  logic/                  pure logic, no page code: tested, and moves to v2 unchanged
    validate.js           THE CHECKPOINT: every piece of data we didn't write goes through here
    catalog.js            movie ids, search, cleaning up added movies
    taste.js              taste profile math and taste match %
    taste-extras.js       your own Taste page's extras: next milestone, this year vs last, records, genres not tried
    privacy.js            the review privacy gate
    recommend.js          the For You algorithm: genres, directors, actors, friends, Not interested, variety
    rows.js               Home's extra rows ("Because you loved X", "Your top Thriller picks", directors you love, Hidden gems, Under 100 minutes, your best decade) and a movie's "More like this"
    filter.js             the Search tab's filters
    recent.js             the recent searches list: newest first, last 5
    themes.js             the list of themes (Marquee, Midnight, Noir, Neon, Emerald City) and the preview colours
    friends.js            friend requests, Watch together, You vs them, activity feed
    stats.js              the Stats page's numbers: months, the calendar, genres over time, streaks, headlines (math only, saves nothing)
    share-card.js         what goes on the share card: the switches, and only the parts that are on (math only, saves nothing)
    recap.js              "Your year at the movies": the year's numbers (math only, saves nothing)
    nights.js             movie nights: which ones to show, the checks before saving, how the time reads
    challenges.js         challenges: what counts, each person's count, the leaderboard, quick starts, the checks before saving
    inbox.js              the notification bell: one list of what friends did that involves you, and what counts as new
    person.js             actor and director pages: who is in the catalog, "7 of 12 seen", your average for them, who they work with
    swipe.js              swipe mode: which movies are in a round, when a drag counts, the round-up (math only)
    daily-game.js         "Guess the movie": which movie each day gets (date math), the six clues, what a guess shares, streaks, the share text
    tonight.js            "Pick for tonight": one movie from your Marked list that fits your time (math only)
    bracket.js            the watchlist bracket: 4, 8 or 16 Marked movies face off until one wins (math only, saves nothing)
    franchises.js         the franchise tracker's math: progress through each series, up next, Home's "Finish the series" row
    letterboxd.js         Import from Letterboxd: reads the export's .csv files, matches films to the catalog, plans what changes
    unzip.js              opens a .zip in the browser, only the files asked for (the Letterboxd import uses it)
    movie-check.js        the checker every new movie passes (waves and the Add form)
    first-moments.js      first Watched, rating, Mark, friend: what the badge toast adds (the next step)
    limits.js             AI usage limits
    links.js              links to other sites (Where to watch)
  store/
    store.js              your data and everyone's; saves your changes
    connect.js            picks where data is saved
    adapters/
      claude-db.js        Claude's database (v1, shared with friends)
      browser.js          this browser only
  ai/
    prompts.js            what we ask Claude, and how answers are checked
    claude.js             sends the requests (the only file that talks to Claude)
  ui/
    app.js                START HERE: screen state, drawing, routes
    derive.js             taste, friends, inbox and picks worked out for the screens
    events.js             every tap and form
    shortcuts.js          keyboard shortcuts: / for search, M to Mark, and when they stay quiet
    chrome.js             what every tab shares: the browser tab's title, the offline strip, Reload buttons,
                          tap-the-tab-to-go-up, the header that slides away on phones, Skip to content
    markey-actions.js     every Markey (AI) button, with limits checked first
    dom.js                helpers: escaping, posters, stars, icons, Markey's drawing, and the two shared
                          "nothing here" pieces: emptyState() for an empty spot, oopsPage() for a page that can't show
    sheet.js              the movie sheet (opens when you tap a poster), with its "More like this" row
    rails.js              the sideways rows on Home: arrows, no scrollbar
    billboard.js          Home's billboard: when the big pick moves to the next one, and when it waits
    recent-searches.js    your last 5 searches under the Search box, kept in this browser only
    views/tiers.js        tier list maker (#tiers): rank watched movies S to D. With tiers-events.js (taps, keys,
                          drags), tiers-state.js (kept in this browser only), tiers-picture.js (save as picture),
                          logic/tiers.js (the rules) and styles/tiers.css
    nights.js             movie nights: the planner on a movie, the list and chat on Friends, the calendar button on cards
    views/challenges.js   the Challenges page (#challenges) and the short list on Friends. With challenges.js
                          (taps, the form, sending your count) and styles/challenges.css
    bell.js               the notification bell in the header: the list, its buttons, and the "read" note kept on this device
    push.js               phone pop-ups on this device: the Turn on / Turn off switch at the bottom of the bell
    series.js             franchise tracker pieces on other screens: Home's row, the strip on a movie's page, Library's button
    series-events.js      the Series page's clicks, its find box, and reading #series/<id> from the address
    swipe-events.js       swipe mode (#swipe): opening it, drags, arrow keys, saving, Undo. It draws itself, outside app.js
    game-events.js        "Guess the movie": typing, picking, guessing, sharing, the midnight clock
    game-save.js          "Guess the movie": your guesses and streak, kept in this browser only
    starter.js            the optional taste starter
    privacy.js            the "What we store" panel, with Copy my data
    person-events.js      the taps on an actor's or director's page (filters, sort, Mark the rest, Share)
    person-link.js        a name that opens that person's page, used by Home and the billboard
    letterboxd.js         Import from Letterboxd: the full-screen steps (drop the file, check the preview, import, undo)
    views/                one file per tab: home, search, library, friends (+ friend-profile), profile (Taste)
                          stats.js: the Stats page (#stats, opened from Taste): your watching as charts; its taps are ui/stats-events.js
                          share-card.js: the Share card page (#share, opened from Taste and Stats): a picture of your taste to save or send;
                          painted by ui/share-card-draw.js, taps and saving in ui/share-card-events.js
                          person.js: an actor's or director's page (#person/christopher-nolan), opened by tapping a name
                          home.js: the billboard at the top (your top 5 picks, one at a time), then rows of posters
                          recap.js: the "Your year at the movies" card at the top of Taste
                          series.js: the Series page (#series) and one series (#series/the-matrix); opens from Library
                          swipe.js: swipe mode's screen (not a tab: it covers the page), and its banner on Home
                          game.js: "Guess the movie" (#game, not a tab), and its card on Home
                          home.js: the big pick at the top (the hero), then rows of posters
  v2/                     v2 only, not in the v1 page: server-side Markey, TMDB, v1 import, push-server.js (who gets a phone pop-up)
supabase/                 v2 only: the database (migrations/) and server functions (functions/)
scripts/
  add-wave.mjs            checks a wave file and adds it (npm run movies:check / movies:add)
  sync-shared.mjs         v2: copies shared logic into the server functions
waves/                    wave files waiting to be checked and added (TEMPLATE.json shows the format)
tests/
  logic.test.js           taste, privacy gate, recommendations, limits
  polish.test.js          one look for empty spots, and the first-moment toasts
  swipe.test.js           swipe mode: the deck, the drag math, and the real page driven by the keyboard
  daily-game.test.js      "Guess the movie": the date math and rules, a whole game played in the real page, the privacy wording
  tonight.test.js         "Pick for tonight": the math, and the button in the real page
  bracket.test.js         the watchlist bracket: seeding, picks, Undo, and a whole bracket played in the real page
  letterboxd.test.js      Import from Letterboxd: the file reader, matching, the plan, the zip opener, and the real page
  rows.test.js            Home's "Because you loved" and genre rows, and how "More like this" picks
  more-like-this.test.js  the "More like this" row in the real page
  validate.test.js        the checkpoint, fed junk and attack text
  store.test.js           saving and loading, with a pretend database
  page.test.js            the real page, with a "friend" whose data is attack text
  v2.test.js              v2 server logic, TMDB, import and the Supabase adapter, with fakes
  sql.test.js             v2 database rules in a real Postgres, as three different people
  nights.test.js          movie nights: the checks, saving, and the planner and list on the page
  challenges.test.js      challenges: the counting, the leaderboard, saving, Copy my data, badges and the page
  franchises.test.js      the franchise tracker: every series checked against the catalog, the math, and the real page
  filter.test.js          the Search filters
  recent-searches.test.js recent searches: the list, the real page, and the privacy wording
  tiers.test.js           tier list maker: the rules, the real page, and the privacy wording
  billboard.test.js       Home's billboard: five picks, when it moves, when it waits, with time faked
  friends.test.js         friend requests, Watch together, You vs them, activity feed
  stats.test.js           the Stats page: the math, and every chart on the real page
  share-card.test.js      the share card: a switched-off part is nowhere in the picture, every shape fits, the real page
  recap.test.js           Your year at the movies: the math, and the card on the real page
  taste-extras.test.js    the Taste extras, and the shortcuts from Taste into the Library
  library.test.js         the Library tab: Home-style cards, 48 at a time, sorting
  person.test.js          actor and director pages: the counting, and the page, its filters and its links in the real page
  waves.test.js           the whole catalog passes the full check, with no duplicates
docs/
  how-it-works.md         how the pieces fit, in plain words
  security.md             what protects what, and the known limits
  v2-migration.md         the plan for moving to our own website
  v2-setup.md             the free accounts and commands only Titus can do, step by step
  adding-movies.md        how movies get added: waves and the Add form
.github/                  tests run on every push; Dependabot watches for updates
build.mjs                 joins src/ into one page: dist/index.html
```

## How it's built and published

- `npm run build:v2` joins `src/` into the website. The built files (`dist/`) are NOT saved in git: GitHub builds them fresh every time.
- Branch -> pull request -> GitHub runs the full tests -> Titus merges -> `.github/workflows/pages.yml` runs the tests again and publishes to https://moviemarkey.com (GitHub Pages).
- The publish only runs when `src/`, `site/`, `roku/`, the build files or `pages.yml` change. A README-only change publishes nothing, which is correct.
- Server functions (`supabase/functions/`: `movies`, `tv`, `catalog-fill`, `catalog-import`, `markey`, `push`) and database changes are NOT deployed by GitHub. They go live through the Supabase connector, only with Titus's yes. After changing shared logic: `npm run v2:shared` first.

## Database (supabase/migrations)

0001-0007 the base (people, reviews, friends, triggers, TV links). Added later, all with row-level security:
0008 movie note replies, 0009 movie nights (3 tables), 0010 diary (no table, uses your own record), 0011 custom lists (2 tables), 0012 reactions, 0013 challenges (2 tables), 0014 public profiles (opt-in, safe fields only).

## Outside services

Supabase (free), TMDB (free, credit required), Wikidata (cast awards, free, no key), JustWatch data via TMDB (where to watch).

## Commands

```
npm install      # once, to get the build tool
npm test         # build, then run every test. If one fails, the thing it names is broken.
npm run build    # make dist/index.html (not saved in git: GitHub builds it fresh when it publishes and tests)
                 # running one test file by hand? run `npm run build && npm run build:v2` first, or `npm test` does it for you
npm run movies:check -- waves/file.json   # check a wave of movies (changes nothing)
npm run movies:add   -- waves/file.json   # add it to the catalog
```

## The website (v2)

`npm run build:v2` builds MovieMarkey's own website (`dist/v2/index.html`), published to
https://moviemarkey.com by `.github/workflows/pages.yml`.
How it differs from v1: the end of `docs/v2-migration.md`.

## Moving off Claude later (v2)

Only two files depend on Claude: `src/store/adapters/claude-db.js` (saving) and
`src/ai/claude.js` (AI). The full plan is in `docs/v2-migration.md`.
