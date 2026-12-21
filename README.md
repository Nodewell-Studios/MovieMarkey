# MovieMarkey

Track movies, rate and review them, build a taste profile, share with friends, and get picks from **Markey**, a little bookmark who knows your taste.

- **Watched**: rate from ½ to 5 stars and write a review
- **Mark it**: save a movie for later (your **Marked** list)
- **Friends**: see each other's taste and read all of each other's reviews.
- **Movie nights**: pick a movie and a time, invite friends, and chat about the night. Only the host and the invited see it.
- **Movie diary**: every watch by month, with rewatches and the date you can change (`#diary`)
- **Custom lists**: your own named lists, like "Halloween night". Friends can see them.
- **Reactions**: tap 🍿 😂 or 😱 on a friend's rating. Only friends can react.
- **Movie notes**: reply under a movie a friend sent you (instead of messages)
- **Public profile link**: off by default. Turning it on gives a link (`u.html#handle`) that shows your favourite four, top genres and badges to anyone. First name only, never reviews.
- **Badges**: drawn metal pins in five tiers. Equip your favourites on Taste. Finishing a whole series gives a goofy badge and a gold star (**Mark series watched**).
- **More pages**: Stats (`#stats`), Share card (`#share`), Marathon planner (`#marathon`), Series tracker (`#series`), Actor and director pages (`#person/...`), Pick for tonight, Year recap.
- **Cast awards**: wins like "Oscar · Best Supporting Actor" under Key cast, looked up in the browser from Wikidata (free, nothing about you is sent)
- **Themes**: five looks in Settings (Marquee, Midnight, Noir, Neon, Emerald City), each with one small light effect on the header
- **Offline mode**: the installed app opens with no internet and syncs your changes when it's back
- **Notification bell** in the header, **keyboard shortcuts**, hover preview on posters, **Roku TV app** (`roku/`)
- **Import from Letterboxd**: drop in your Letterboxd export and bring over what you've watched, your ratings, reviews and watchlist. The file never leaves your device.
- **For you**: recommendations from your ratings and friends with similar taste (no AI)

Live site: https://moviemarkey.com

## Where everything lives

Every code file, with one line on what it's for, is in [docs/code-map.md](docs/code-map.md) (made by `npm run code-map`, so it never goes stale). The map below is the guided tour.

```
src/
  index.html              the page shell (header, tabs, empty slots the app fills)
  styles/
    base.css              colours, fonts, header, tab bar, page layout
    components.css        posters, buttons, the sign-in screen
    home.css              Home: the hero, the billboard and rows, Markey's bubble, the quick start (loaded right after components.css)
    screens.css           loaded right after: lists, Library, empty spots, Taste, the movie sheet, Search, Friends, Settings
    screens-more.css      loaded after that: motion, Triggers, the Taste page, Customize, badges, Watch on your TV
    sheet.css             the movie page only (where to watch, links, review box)
    person.css            an actor's or director's page only
    series.css            the franchise tracker only (Series page, series strip, Home row caption)
    letterboxd.css        the Import from Letterboxd screen only
    settings.css          the Settings panel only: section list, section cards, phone chips
    themes.css            the looks you can pick in Settings: each theme's colours, and the picker's cards
    stats.css             the Stats page only (charts, the calendar)
    share-card.css        the Share card page only (the preview, the switches)
  data/
    movies.js             the starter list (157 movies) + every wave, about 10,000 movies together
    cast.js               main cast for the starter movies
    waves/                movie waves added later, one file each (docs/adding-movies.md)
    genres.js             every genre MovieMarkey knows
    franchises.js         movie series, checked by hand: which movies belong together, in release order (and story order)
    backdrops/            each movie's wide TMDB backdrop picture, in 48 small files (written by the TMDB Actions; Home's billboard art)
  logic/                  pure logic, no page code: tested on its own
    validate.js           THE CHECKPOINT: every piece of data we didn't write goes through here
    catalog.js            movie ids, search, cleaning up added movies
    taste.js              taste profile math and taste match %
    taste-extras.js       your own Taste page's extras: next milestone, this year vs last, records, genres not tried
    commas.js             1500 -> "1,500", written by hand because the browser's own way is slow at start-up
    backdrops.js          which of the 48 backdrop files holds a movie, and its picture's address (NOD-560)
    limits.js             every cap a person can hit (5,000 movies, 280-letter notes...) with the words they read at it
    filter.js             the Search tab's filters
    recent.js             the recent searches list: newest first, last 5
    themes.js             the list of themes (Marquee, Midnight, Noir, Neon, Emerald City) and the preview colours
    stats.js              the Stats page's numbers: months, the calendar, genres over time, streaks, headlines (math only, saves nothing)
    share-card.js         what goes on the share card: the switches, and only the parts that are on (math only, saves nothing)
    recap.js              "Your year at the movies": the year's numbers (math only, saves nothing)
    person.js             actor and director pages: who is in the catalog, "7 of 12 seen", your average for them, who they work with
    franchises.js         the franchise tracker's math: progress through each series, up next, Home's "Finish the series" row
    letterboxd.js         Import from Letterboxd: reads the export's .csv files, plans what changes
    letterboxd-match.js   Import from Letterboxd: matches each film to a movie in the catalog (title and year)
    unzip.js              opens a .zip in the browser, only the files asked for (the Letterboxd import uses it)
    movie-check.js        the checker every new movie passes (waves and the Add form)
    first-moments.js      first Watched, rating, Mark, friend: what the badge toast adds (the next step)
    links.js              links to other sites (Where to watch)
    for-you/              For You: everything that picks movies for you (never AI)
      recommend.js        the For You algorithm: genres, directors, actors, friends, Not interested, variety
      recommend-facts.js  each movie's facts as numbers, worked out once per movie list, so the picks are quick (NOD-516)
      recommend-weights.js how much each For You signal counts (tune here, check with npm run lab)
      recommend-tilts.js  For You nudges sized to you: usual fame, what you watch, your era, a few hidden gems (NOD-529)
      diversify.js        For You's row: variety, and one film per series (NOD-529)
      rows.js             Home's extra rows ("Because you loved X", "Your top Thriller picks", directors you love, Hidden gems, Under 100 minutes, your best decade) and a movie's "More like this"
      tonight.js          "Pick for tonight": one movie from your Marked list that fits your time (math only)
    friends/              friends: requests, the bell, notes, movie nights, reactions, what friends see, your profile
      privacy.js          shapes friends' reviews (friendView)
      friends.js          friend requests, Watch together, You vs them, activity feed
      nights.js           movie nights: which ones to show, the checks before saving, how the time reads
      inbox.js            the notification bell: one list of what friends did that involves you, and what counts as new
  store/
    store.js              your data and everyone's; saves your changes (your record, friends' data)
    marks.js              your marks, ratings and diary
    reviews.js            reviews and movies sent to you, read live per person; your own review's save
    social.js             Find by name, Block, sending a movie, movie notes, reactions, movie nights
    list-saves.js         custom lists: make, rename, delete, add and take off movies
    movie-info.js         a movie's extras, read when asked: add from TMDB, details, where to watch, triggers
    account.js            Copy my data, Letterboxd review import, public link, name and picture, pop-ups, feedback
    posters.js            real posters, shared by everyone: the built-in ones, then 20 at a time from TMDB
    live.js               what arrives live after start-up: notes, added movies, lists, reactions, nights
    changes.js            what changed since the last save, so a tap sends one movie (0029)
    connect.js            where data is saved: Supabase once you're signed in (tests hand in a pretend one)
    auth.js               signing in and out (Google, 2FA) through Supabase; email + password is built but switched off in Supabase
    offline.js            offline mode: the copy of your movies kept on this device
    adapters/
      supabase.js         reading and saving in the Supabase database: friend links, reviews, Block, names
      people-db.js        everyone's records, read once and then only the rows that change
      my-record.js        your own record: the public half for friends, the private half only you read (0027, 0029)
      social-db.js        movies you sent, movie notes, reactions, Find by name
      nights-db.js        movie nights with their guest lists and chat
      lists-db.js         custom lists and their movies
      movies-db.js        Find it on TMDB, adding a movie, details, posters, where to watch, triggers
      account-db.js       Certified Original, public link, pop-ups, feedback, Contact us, name and picture
      export-extras.js    "Copy my data": everything held about you, one part at a time
      friend-links.js     the friendships table turned into who added whom, and back
      quiet-reads.js      re-reading the tables kept out of live updates (0028), and live() for the rest
      db-rows.js          what every read shares: Supabase's errors as plain codes, reading past 1,000 rows
      batch-reads.js      one shared reader for everyone's reviews and for movies sent to you
  ui/
    toast.js              the gold pill at the bottom, and the same words for screen readers
    derive.js             taste, friends, inbox and picks worked out for the screens, and the short steps they can be worked out in
    near-posters.js       posters near the screen: only those are looked up when they have no picture (NOD-517)
    search-warm.js        gets Search ready ahead of the tap, a slice at a time
    events.js             every tap and form: opening and closing a movie, Mark it, keyboard shortcuts
    tap-events.js         taps on data-open, data-status, data-rate, Search's filters, a friend's page
    actions.js            taps on data-action="..." (Settings, friends, lists), one function each
    taste-actions.js      the data-action taps for first steps (welcome, quick start) and your taste page and badges
    typing-events.js      forms and typing: replies, Search's box, Find by name
    refused.js            what a toast says when a change is refused (still loading, read-only, or a full Library)
    cap-notes.js          a text box that is full says so, once (its data-cap names its cap in logic/limits.js)
    shortcuts.js          keyboard shortcuts: / for search, M to Mark, and when they stay quiet
                          tap-the-tab-to-go-up, the header that slides away on phones, Skip to content
    dom.js                helpers: escaping, posters, stars, icons, Markey's drawing, and the two shared
                          "nothing here" pieces: emptyState() for an empty spot, oopsPage() for a page that can't show
    rails.js              the sideways rows on Home: arrows, no scrollbar
    snappy.js             snappy taps: a tapped Mark it / Watched / star lights up before the redraw (NOD-477)
    billboard.js          Home's billboard: when the big pick moves to the next one, and when it waits
    movie-art.js          Home's billboard art: the movie's wide backdrop behind it on computers, loaded after the draw (NOD-560)
    recent-searches.js    your last 5 searches under the Search box, kept in this browser only
    nights.js             movie nights: the planner on a movie, the list and chat on Friends, the calendar button on cards
    bell.js               the notification bell in the header: the list, its buttons, and the "read" note kept on this device
    starter.js            the optional taste starter
    person-events.js      the taps on an actor's or director's page (filters, sort, Mark the rest, Share)
    person-link.js        a name that opens that person's page, used by Home and the billboard
    views/                one file per tab: home, search, library, friends (+ friend-profile), profile (Taste)
                          stats.js: the Stats page (#stats, opened from Taste): your watching as charts; its taps are ui/stats-events.js
                          share-card.js: the Share card page (#share, opened from Taste and Stats): a picture of your taste to save or send;
                          painted by ui/share-card/share-card-draw.js (its frame in ui/share-card/share-card-frame.js, its fonts, colours and canvas tools in ui/share-card/share-card-paint.js), taps and saving in ui/share-card/share-card-events.js
                          person.js: an actor's or director's page (#person/christopher-nolan), opened by tapping a name
                          recap.js: the "Your year at the movies" card at the top of the Stats page
                          series.js: the Series page (#series) and one series (#series/the-matrix); opens from Library
                          home.js: the billboard at the top (your top 5 picks, one at a time), then rows of posters
    app/                  how the app starts and draws: app.js (START HERE), the page addresses, drawing a tab in parts
      app.js              START HERE: drawing the current tab and the panel over it
      app-start.js        getting going: the built-in movies, friends' names, the store's first answer
      ui-state.js         what's on screen that isn't saved: the tab, what's typed, which panel is open
      routes.js           the pages and their addresses (#home, #series/<name>, #friends/<id>, ...)
      bind-screens.js     wires up every screen's own taps once, at start-up
      in-steps.js         long work done in short steps so an old phone doesn't freeze: think first, then draw (NOD-516)
      parts.js            the long screens go on the page a part at a time, and a redraw changes only the pieces that differ
      tab-parts.js        the wiring between app.js and parts.js (which tabs are drawn in parts: Home, Search, Library, Series, Stats, Diary, Taste, a friend's page); says "mm-landed" when a whole tab is on the page
      keeping.js          what a redraw would lose and gets back: the keyboard's cursor, a row's sideways scroll
      chrome.js           what every tab shares: the browser tab's title, the offline strip, Reload buttons,
    movie-page/           a movie's page (the sheet) and everything inside it
      sheet.js            the movie sheet (opens when you tap a poster), with its "More like this" row
      sheet-later.js      puts the movie sheet's two bottom rows into the page already showing, a moment after it opens (NOD-517)
    sign-in/              the screen you see when you're not signed in
    settings/             the Settings panel and everything in it
      push.js             phone pop-ups on this device: the Turn on / Turn off switch at the bottom of the bell
      privacy.js          the "What we store" panel, with Copy my data
    share-card/           the share card's painting and taps (the page is views/share-card.js)
    letterboxd/           Import from Letterboxd
      letterboxd.js       Import from Letterboxd: the full-screen steps (drop the file, check the preview, import, undo)
      letterboxd-views.js what each of those steps looks like (letterboxd.js handles the taps and saving)
      letterboxd-file.js  opens the chosen file in the browser (a .zip is unzipped here), never uploading it
    series/               the franchise tracker's taps, its gold-star moment, and its pieces on other screens
      series-pieces.js    franchise tracker pieces on other screens: Home's row, the strip on a movie's page, Library's button
      series-events.js    the Series page's clicks, its find box, and reading #series/<id> from the address
  shared/                 the code the website and the server functions share: TMDB, push-server.js (who gets a phone pop-up), two-step.js (the 2FA check every server function makes), rate.js (slow-down and daily budget for outside lookups)
supabase/                 the database (migrations/) and server functions (functions/)
scripts/
  add-wave.mjs            checks a wave file and adds it (npm run movies:check / movies:add)
  backdrops-file.mjs      reads, fills in and writes the 48 backdrop files (used by tmdb-scores.mjs and the movie bot)
  movie-bot.mjs           the movie bot: adds well-known TMDB movies we don't have yet, best known first (npm run movies:bot; runs monthly on GitHub as "Movie bot")
  sync-shared.mjs         copies shared logic into the server functions
  for-you-lab.mjs         grades For You on real MovieLens ratings (npm run lab; runs on GitHub as "For You lab")
  src-coverage.mjs        how much of src the tests ran, screens included, and the coverage gates (npm run test:coverage; on GitHub each test machine saves its count and the gate job adds them up)
  suite-time.mjs          the clock on GitHub's Tests run: over 6 minutes fails a pull request
  tests-catch-up.mjs      starts Tests on main by hand when GitHub dropped the 6-hourly run and the newest is over 5 hours old (on GitHub as "Tests catch-up")
  mutation-check.mjs      a new test can fail: plants small bugs in what a new test runs (npm run test:mutants; on GitHub as "Mutation check")
  mutation-reporter.mjs   tells the mutation check how each test failed (an assert, or a crash)
  repeat-new-tests.mjs    runs each new test 3 more times, to find a flaky one before it lands (npm run test:repeat; on GitHub as "New tests run 3 times")
  security-docs-check.mjs a server-side change brings a docs/security.md change, or a "Security doc: no change because ..." line (on GitHub as "Security doc check")
  docs-check.mjs          do the docs match the repo: file paths, README's map, migrations, server functions, exact counts (STANDARDS 9, run by tests/checks/docs.test.js)
  database-check.mjs      which foreign keys lack an index, which database functions don't pin search_path (STANDARDS 13, run by tests/checks/standards.test.js)
  github-check.mjs        the workflows read as text: rights, time limits, no push to main, Dependabot (STANDARDS 14, run by tests/checks/standards.test.js)
  github-tidy.mjs         tidy pull requests and branches: a Linear issue and Suggestions in each description, no old branch or quiet pull request (STANDARDS 14; on GitHub as "Tidy GitHub", and the "Clean old branches" button)
  organization-check.mjs  is the repo easy to find your way around, and is the code split cleanly? (STANDARDS 11 and 12, run by tests/checks/standards.test.js)
  visible-check.mjs       did anything you can see change? main's screens against this branch's (npm run test:visible; on GitHub as "Visible change check")
roku/                     the Roku TV app, in the website's Looks; Roku's code checker and a colour check run in the tests
waves/                    wave files waiting to be checked and added (TEMPLATE.json shows the format)
tests/
  wait.js                 the only waits a test may use (STANDARDS Tests 9): until, shown, gone, pause, fakeClock
  logic/                  the thinking: taste, For You, filters, the checkpoint (no page, no database)
    logic.test.js         taste, privacy gate, recommendations
    for-you-personas.test.js made-up people and what their For You row must show (NOD-513, NOD-529)
    diversify.test.js     one film of a series per row: title roots and shared actors
    rows.test.js          Home's "Because you loved" and genre rows, and how "More like this" picks
    validate.test.js      the checkpoint, fed junk and attack text
    filter.test.js        the Search filters
    friends.test.js       friend requests, Watch together, You vs them, activity feed
  store/                  saving and loading, the account, offline, with a pretend database
    store.test.js         saving and loading, with a pretend database
    supabase.test.js      shared server logic, TMDB, import and the Supabase adapter, with fakes
  tabs/                   the real page, tab by tab: Home, Search, Library, Friends, Taste and their pages
    tonight.test.js       "Pick for tonight": the math, and the button in the real page
    nights.test.js        movie nights: the checks, saving, and the planner and list on the page
    franchises.test.js    the franchise tracker: every series checked against the catalog, the math, and the real page
    recent-searches.test.js recent searches: the list, the real page, and the privacy wording
    billboard.test.js     Home's billboard: five picks, when it moves, when it waits, with time faked
    stats.test.js         the Stats page: the math, and every chart on the real page
    share-card.test.js    the share card: a switched-off part is nowhere in the picture, every shape fits, the real page
    recap.test.js         Your year at the movies: the math, and the card on the real page
    taste-extras.test.js  the Taste extras, and the shortcuts from Taste into the Library
    library.test.js       the Library tab: Home-style cards, 48 at a time, sorting
    person.test.js        actor and director pages: the counting, and the page, its filters and its links in the real page
  app/                    the real page around the tabs: start-up, the movie page, Settings, sign-in, panels
    empty-states.test.js  one look for empty spots, and the first-moment toasts
    letterboxd.test.js    Import from Letterboxd: the file reader, matching, the plan, the zip opener, and the real page
    more-like-this.test.js the "More like this" row in the real page
    app.test.js           the real page, with a "friend" whose data is attack text
  database/               database rules and migrations in a real Postgres (PGlite)
    migrations-sql.test.js database rules in a real Postgres, as three different people
  server/                 the server functions and the Roku app
  checks/                 the rulebook's own checks (STANDARDS.md): sizes, names, speed, the checkers
    mutation-check.test.js the mutation check: which bugs it plants, and when it fails
    visible-check.test.js the visible change check: how a screen is written out and compared, and fake time
    waves.test.js         the whole catalog passes the full check, with no duplicates
    docs.test.js          the docs match the repo: every file a doc names exists, every migration and server function is listed
docs/
  how-it-works.md         how the pieces fit, in plain words
  security.md             what protects what, and the known limits
  setup.md                the free accounts and settings only Titus can change, step by step, and how the migration files line up with the live list
  adding-movies.md        how movies get added: waves and the Add form
.github/                  tests run on every push; Dependabot watches for updates
build.mjs                 joins src/ into the website (the only build): a small page dist/site/index.html plus
                          dist/site/assets/app.<fingerprint>.js (code), movies-first.<fingerprint>.json (the
                          ~2,000 best-known movies, Home can show from these) and movies-rest.<fingerprint>.json
site/fonts/               the website's own fonts (src/styles/fonts.css), not Google Fonts
```

## How it's built and published

- `npm run build` joins `src/` into the website (there is one build; the old v1 Claude artifact page was removed in Dec 2026, NOD-519). Speed (iPhone 8 Plus is the yardstick): the page itself stays small; the code and the ~10,000 movies are separate files named by fingerprints, which the service worker (`site/sw.js`) keeps on the phone until they change. `tests/checks/speed.test.js` holds the size budgets. The built files (`dist/`) are NOT saved in git: GitHub builds them fresh every time.
- Branch -> pull request -> GitHub runs the full tests -> Titus merges -> `.github/workflows/pages.yml` runs the tests again and publishes to https://moviemarkey.com (GitHub Pages).
- The publish only runs when `src/`, `site/`, `roku/`, the build files or `pages.yml` change. A README-only change publishes nothing, which is correct.
- Server functions (`supabase/functions/`: `movies`, `tv`, `catalog-fill`, `catalog-import`, `push`) and database changes are NOT deployed by GitHub. They go live through the Supabase connector, only with Titus's yes. After changing shared logic: `npm run functions:shared` first.

## Database (supabase/migrations)

0001-0007 the base (people, reviews, friends, triggers, TV links). Added later, all with row-level security:
0008 movie note replies, 0009 movie nights (3 tables), 0010 diary (no table, uses your own record), 0011 custom lists (2 tables), 0012 reactions, 0013 challenges (removed in Dec 2026; the tables were dropped in 0033), 0014 public profiles (opt-in, safe fields only), 0015 two-step sign-in, 0016 feedback, 0017 certified original, 0018 block and find by name, 0019 push, 0020 push keys, 0021 contact form, 0022 lock names, 0023 limits, 0024 tighten, 0025 friends read all reviews, 0026 close stranger reads, 0027 private settings (private_prefs), 0028 quiet deletes, 0029 save one movie at a time (patch_me), 0030 an entry needs a status, 0031 lasting limits, 0032 word block list, 0033 drop challenges and faster rules, 0034 check every save, 0035 lock the movie list (only the server adds movies), 0036 certified original stays fast.
0037 privacy rules worked out once per read (one "me and my friends" list per read instead of a check on every row; keeps reads fast as members grow).
0038 Row Level Security on the two tables in the private schema (the word list and the slow-down salt), each with one rule that says no to everyone.
0039 privacy leftovers: Markey's AI fields and the empty markey_usage table are gone, and the getting-started notes moved into private_prefs (only you read them).
0040 real names allowed: catalog titles and names that hold a blocked word ("Carrie Coon", "Kick-Ass") get through the word check when written out in full (private.allowed_phrases).

The live database keeps its OWN list of what ran, with timestamp versions (like `20261213005249`) and the file's name (like `0021_contact`). Since Dec 16 2026 the names match the files; the order differs a little (see "How the files and the live list line up" in `docs/setup.md`). Never run `supabase db push` against it.

## Outside services

Supabase (free), TMDB (free, credit required), Wikidata (cast awards, free, no key), JustWatch data via TMDB (where to watch).

## Commands

```
npm install      # once, to get the build tool
npm test         # build, then run every test. If one fails, the thing it names is broken.
npm run test:browser   # the built site in a real browser (tests/browser): tap sizes, sideways scroll, the fold.
                 # first time on your machine: npx playwright install chromium
npm run test:coverage  # every test, then how much of src the tests ran (scripts/src-coverage.mjs). GitHub runs the
                       # same thing dealt over 4 machines (.github/workflows/test.yml) and adds their counts up.
npm run test:mutants  # a new test can fail: plants small bugs in what this branch's new tests run (new files, and
                      # tests with a name main doesn't have), and checks each file catches one (GitHub runs it on
                      # pull requests that touch tests/)
npm run test:repeat   # runs this branch's new tests 3 more times; one red run fails (GitHub runs it on pull
                      # requests that touch tests/). GitHub also runs all of Tests on main every 6 hours.
npm run test:visible  # did anything you can see change? opens ~40 screens with main's code and this branch's,
                      # under fake time, and lists the ones that differ (GitHub runs it on pull requests that change src/).
                      # On GitHub it fails when a screen differs, unless the pull request's description has
                      # a line "Visible change: <what people will see>".
npm run lint     # the code checker (eslint.config.js). In src no function may pass 120 lines or 30 paths,
                 # and nothing is let off (no eslint-suppressions.json). A comment can't switch a rule off.
                 # In tests it refuses todo, skip and only.
npm run knip     # unused code (knip.json): any file, export or package nothing uses. Stopped exporting
                 # something? `npx knip --fix --fix-type exports` drops the word export for you.
npm run check:functions  # the server functions (supabase/functions) through Deno's type check and code
                         # checker. Problems already there are listed in KNOWN in scripts/check-functions.mjs,
                         # which can only shrink; fixing one means deploying that function again.
npm run build    # make the website in dist/site/ (not saved in git: GitHub builds it fresh when it publishes and tests)
                 # running one test file by hand? run `npm run build` first, or `npm test` does it for you
npm run movies:check -- waves/file.json   # check a wave of movies (changes nothing)
npm run movies:add   -- waves/file.json   # add it to the catalog
npm run movies:bot   -- --look            # the movie bot: list new TMDB movies it would add (needs TMDB_TOKEN)
```

## The website

`npm run build` builds MovieMarkey's website (`dist/site/index.html`; the folder kept its old
name), published to https://moviemarkey.com by `.github/workflows/pages.yml`.
Tests that click through the real page use `testPage()` in `tests/built-page.js`: the same
page, with a pretend database and the movies handed in, because tests can't sign in to Supabase.
`built-page.js` also has the waits for the page (`homeReady`, `tabReady`, `redrawn`,
`sheetClosed`, `savedWhen`). Every other wait comes from `tests/wait.js`: `until` (wait for
something to be true), `shown`/`gone`, a `pause` of 100 ms at most, and `fakeClock` (fake time
for the store's own timers). The code checker refuses a timer anywhere else in `tests/`.
What every database adapter must offer is in `docs/how-it-works.md` ("The adapter contract").
