# Code map

Every code file under `src/`, with the first sentence of its own top comment. Made by
`npm run code-map` (scripts/code-map.mjs); `tests/checks/code-map.test.js` fails when it's out of date.
The movie waves in `src/data/waves/` are left out.

## src/

- `index.html`: The website's page shell: header, tabs and the empty spots the app fills (build.mjs adds the styles, code and fonts).
- `share.js`: What a browser tab and a pasted link show for MovieMarkey: the tab icon, and the card (picture, name, one line) that iMessage, Discord, X and the rest draw.

## src/data/

- `allowed-phrases.js`: Real movie titles and real people from the catalog that hold a blocked word (NOD-561).
- `blocked-words.js`: The block list (NOD-497): words MovieMarkey won't show to other people.
- `cast.js`: Main cast (top-billed, up to 3) for every starter-catalog movie, keyed by movie id.
- `catalog-index.js`: Lookups over the built-in movies, made the first time they're needed.
- `franchises.js`: Movie series ("franchises"), written and checked by hand (NOD-432).
- `genres.js`: Every genre MovieMarkey knows.
- `movie-id.js`: How a movie's id is made from its title and year.
- `movies-file.js`: The website's stand-in for data/movies.js.
- `movies.js`: Starter catalog: well-known movies so search works right away.
- `pack.js`: The website's movie files (assets/movies-first.<fingerprint>.json and movies-rest), packed small.
- `palette.js`: Every colour the CODE paints with, in one named list (STANDARDS 4.1).
- `posters.js`: Each built-in movie's TMDB poster: id -> [poster path or null, TMDB number or 0].
- `quick-start.js`: Shown on the quick-start screen for brand new people: famous movies picked to SPLIT tastes, about 3 for each kind (horror, Pixar, arthouse, action, sci-fi, comedy, romance,...
- `ratings.js`: US MPA age ratings for every starter-catalog movie, keyed by movie id.
- `score-format.js`: How src/data/scores.js packs a TMDB score.
- `scores.js`: TMDB's score for each built-in movie: id -> [average x 10, number of votes].

## src/logic/

- `achievements.js`: Achievements: badges for watching, marking, rating and exploring.
- `awards.js`: Cast awards: the big acting awards a cast member won FOR THIS MOVIE.
- `backdrops.js`: Big movie art (NOD-560): which of the 48 small backdrop files holds a movie, and how a saved backdrop path becomes a picture address.
- `catalog.js`: Pure helpers for movie ids, search and genres.
- `commas.js`: 1500 -> "1,500".
- `diary.js`: The diary (#diary, opened from Library): every time you watched a movie, by day, rewatches included.
- `features.js`: The list of MovieMarkey's "extra" features, in one place (NOD-464), so the tile shelves on Home and Taste and the feature tiles in Search all agree on names and where each one...
- `feedback.js`: Feedback (NOD-458): when to ask for it, and what a valid one looks like.
- `filter.js`: The Search tab's filters: several genres (any or all), actors and directors, decades, and your status.
- `first-moments.js`: First moments: your first Watched, first rating, first Mark, first friend, first review.
- `franchises.js`: The franchise tracker's math (NOD-432): how far you are through each movie series, what's up next, and which movies go in Home's "Finish the series" row.
- `hover-preview.js`: The thinking behind the hover preview (ui/hover-preview.js draws it): how big the card is, where it sits, how long you have to point before it opens, and the words in it.
- `letterboxd-match.js`: Import from Letterboxd, step 3: each Letterboxd film -> a movie in MovieMarkey's catalog, by title and year (logic/letterboxd.js has the other steps;...
- `letterboxd.js`: Import from Letterboxd: the thinking part.
- `library.js`: The Library tab's thinking: which orders you can sort by, the quick filters, the find box, and the "Did you watch it?" check-ins.
- `limits.js`: Every cap a person can hit, in one place, each with the plain words they see when they hit it (STANDARDS Code 5: no silent limits).
- `links.js`: Links to other sites.
- `lists.js`: Custom lists (NOD-393): the thinking behind them.
- `look.js`: A movie card that looks like its movie: colours sampled from the poster, and a title style picked from the genre.
- `marathon.js`: The marathon planner's math (NOD-431): pick a series, a director or your Marked list, and get a schedule: when each movie starts, the breaks between them, and when it ends.
- `movie-check.js`: The checker every movie in a wave file passes before it joins MovieMarkey (scripts/add-wave.mjs).
- `people-search.js`: People in Search: type a name ("Nolan", "Keanu Reeves") and get a row of that person's movies, without opening the Filters panel.
- `person.js`: Actor and director pages (NOD-433): everything a person's page shows, worked out from the catalog's own cast and director names plus your lists.
- `private-prefs.js`: Private settings (NOD-485, migration 0027_private_prefs.sql).
- `qr.js`: QR codes, drawn by the page itself.
- `recap.js`: "Your year at the movies": the December recap.
- `recent.js`: Recent searches as a plain list, newest first.
- `series-badges.js`: WATCHED SERIES badges (NOD-449): finish every movie in a series and you earn a goofy badge for it, like "Reviewer of Ogre Layers" for Shrek.
- `share-card.js`: The share card's words and numbers (NOD-435).
- `sheet-text.js`: Small lines of text on the movie page that are worked out, not just printed.
- `sign-in.js`: The rules for the sign-in choices (NOD-351, NOD-459): which buttons show, what a good email, password and 2FA code look like, and plain-words messages for what went wrong.
- `stats.js`: The Stats page's math (the page itself is ui/views/stats.js).
- `taste-extras.js`: Extra numbers for your own Taste page: the next milestone, this year against last year, your records, and the genres you haven't tried.
- `taste.js`: Taste math: turns a person's ratings and watches into a taste profile and compares two people.
- `themes.js`: The looks you can pick in Settings.
- `tmdb-wave.js`: The movie bot's rules (scripts/movie-bot.mjs, NOD-499): which TMDB movies are worth adding, and how one TMDB answer becomes a wave entry.
- `unzip.js`: Opens a .zip file in the browser, with no extra library.
- `validate.js`: The checkpoint for data we didn't write ourselves.
- `watch-links.js`: Where to watch, tidied for the movie page.
- `words.js`: The word check (NOD-497): does this text use a word from the block list?

## src/logic/for-you/

- `diversify.js`: For You's last step: turning the ranked list into a row with some variety (logic/for-you/recommend.js ranks; this picks).
- `exclude.js`: Your exclude settings: actors, directors, genres, movies and an age-rating limit.
- `home-extra.js`: Seven more Home rows (NOD-424), on top of the ones in logic/for-you/rows.js: "With actors you love" unseen movies with actors you rate 4 stars or more "New and recent for you"...
- `quality.js`: How good TMDB's voters think a movie is, used to SINK famous-but-bad movies in For You (NOD-414).
- `recommend-facts.js`: The For You picks' "facts" (NOD-516): everything about a movie list that's the same for every person, worked out once per list and stored as numbers.
- `recommend-tilts.js`: For You's per-person nudges (NOD-529), on top of the guess in logic/for-you/recommend.js.
- `recommend-weights.js`: For You's weights: how much each signal counts (logic/for-you/recommend.js, logic/for-you/recommend-tilts.js).
- `recommend.js`: The "For you" recommendation algorithm.
- `rows.js`: The extra rows on Home, like a streaming site: "Because you loved Se7en" movies close to one you rated highly "Your top Thriller picks" your best-guess movies in a genre you...
- `tonight.js`: "Pick for tonight": you say how much time you have, Markey picks ONE movie.

## src/logic/friends/

- `friend-lists.js`: Small list helpers for the Friends tab: the order friends are listed in, when a friend was last active, which lines of Lately to show, and the order of a friend's movies.
- `friends.js`: Friend requests, Watch together, You vs them, and the activity feed.
- `inbox.js`: The notification bell's thinking: one list of everything friends did that involves you.
- `nights.js`: Movie nights: the thinking behind the planner.
- `notes.js`: Movie notes: the small back-and-forth under a movie a friend sent you.
- `privacy.js`: What a viewer sees of a friend's watched movies, reviews included.
- `profile-look.js`: Your display name and picture (NOD-461): checked here before they're saved to the profiles table, so every friend's screen gets something sensible.
- `public-profile.js`: The public profile link (NOD-443): rules shared by Settings (ui/settings/public-profile.js) and the public page itself (public/u.js).
- `reactions.js`: Reactions (NOD-399): 🍿, 😂 or 😱 on a friend's movie news.

## src/public/

- `u.html`: The public profile page's shell (moviemarkey.com/u.html#handle): build.mjs adds its own small styles and code.
- `u.js`: The public profile page's code (u.html, NOD-443).
- `view.js`: What the public profile page draws (NOD-443).

## src/shared/

- `config.js`: Where the website finds its Supabase project.
- `friend-link.js`: Friend links.
- `push-server.js`: Server logic for phone pop-ups (web push, NOD-467).
- `rate.js`: Server logic: "slow down" for the server functions (NOD-470).
- `tmdb.js`: Turns TMDB (The Movie Database) answers into MovieMarkey's movie shape.
- `triggers.js`: Trigger warnings from DoesTheDogDie.com ("Does the dog die?", "Is there self-harm?" ...).
- `two-step.js`: Server logic: two-step sign-in (2FA) for the server functions (NOD-470).

## src/store/

- `account.js`: Your account's extras: Copy my data, Import from Letterboxd's reviews, the public profile link, your name and picture, phone pop-ups on this device, feedback and Contact us.
- `auth-email.js`: Email + password sign-in and 2FA (an authenticator-app code), through Supabase Auth.
- `auth.js`: Signing in with Google or email + password (store/auth-email.js), through Supabase.
- `changes.js`: Saving only what changed (NOD-488, migration 0029).
- `connect.js`: Where data is saved: MovieMarkey's Supabase database.
- `list-saves.js`: Custom lists: make, rename, delete, and put a movie on or off one of yours.
- `live.js`: Start-up and what arrives live from the database after it: connecting, everyone's records (handed to the store's onPeople), then movie notes, added movies, lists, reactions,...
- `marks.js`: Your marks, ratings and diary: the changes to your own record.
- `movie-info.js`: A movie's extra facts, each read when asked: adding one from TMDB, its details, where to watch it, and trigger warnings.
- `offline.js`: Offline mode (website): a copy of your movies kept on this device, so the installed app still opens with no internet and shows your Library and Want to watch.
- `posters.js`: Real movie posters, shared by everyone.
- `reviews.js`: Reviews and what friends sent you: each person's are read live, two subscriptions each, for at most MAX_PEOPLE people.
- `social.js`: You and your friends: Find by name and Block, sending a movie, movie notes, reactions and movie nights.
- `store.js`: The store: holds your data and everyone else's, and saves your changes.

## src/store/adapters/

- `account-db.js`: Your account's extras in the database: Certified Original, the public profile link, phone pop-ups, feedback and Contact us, your name and picture, and "Copy my data".
- `batch-reads.js`: Shared readers for everyone's reviews and the movies sent to you (NOD-511).
- `db-rows.js`: What every database read and save shares: turning rows into { id, data }, Supabase's errors into the codes the store understands, and reading past the 1,000-row limit.
- `export-extras.js`: "Copy my data": everything saved about you that isn't already in your record or your reviews, read from the database one part at a time.
- `friend-links.js`: Friend links: the friendships table is the real list (the database decides who sees what from it).
- `lists-db.js`: Custom lists in the database (migration 0011): reading them with their movies, and the adapter's list saves.
- `movies-db.js`: A movie's extras through the movies server function and shared tables: Find it on TMDB, adding one, details, posters, where to watch and trigger warnings.
- `my-record.js`: Your own record in the database: the public half in people (friends read it) and the private half in private_prefs (migration 0027, only you can read it).
- `nights-db.js`: Movie nights in the database (migration 0009): the nights I host or am invited to, with their guest lists and chat, and the adapter's night saves.
- `people-db.js`: Everyone's records in the database: yours, your friends' and anyone linked to you by a request or a friend link, with each person's 'friends' rebuilt from the friendships table.
- `quiet-reads.js`: Re-reading without live updates: the tables kept out of them (0028) are re-read when the tab comes back and every 60 seconds, paused once nobody has touched the page for 5 minutes.
- `social-db.js`: You and your friends in the database: movies you sent, movie notes, reactions, and Find by name.
- `supabase.js`: Adapter: Supabase (MovieMarkey's own website).

## src/styles/

- `base.css`: VOICE everyday hobby, playful but tidy IDEA a cinema at night: marquee lights, a wall of posters, a ticket-red bookmark (Markey) PICTURE the poster wall itself, plus Markey in...
- `bell.css`: The notification bell (ui/bell.js): a round button in the header and the list that drops down from it.
- `components.css`: Buttons, chips, form fields
- `diary.css`: The Diary (#diary): ui/views/diary.js draws it, logic/diary.js does the math.
- `easy-use.css`: Starter tips (ui/tips.js): one small card the first time you open each main tab.
- `feedback.css`: Feedback (ui/feedback.js, NOD-458): a small card from Markey over the page.
- `fonts.css`: The website's own copies of its three fonts (site/fonts/, OFL licence in LICENSE.txt).
- `friends-social.css`: Friends tab, social style, and profile pictures (NOD-461).
- `glass.css`: Glass pop-outs: ONE look for everything that floats over the page (Search Filters, the bell, starter tips, toasts, the hover preview).
- `home.css`: Home: the hero, the billboard, the rows of posters, Markey and the quick start's one-tap ratings.
- `hover-preview.css`: The hover preview (ui/hover-preview.js): the card a poster grows into when you rest the mouse on it.
- `letterboxd.css`: Import from Letterboxd (ui/letterboxd/letterboxd.js): a full screen of its own, over everything.
- `lists.css`: CUSTOM LISTS (NOD-393): the "Your lists" block on a movie, list cards on Taste and a friend's page, and the page for one list (#list/<id>).
- `marathon.css`: The marathon planner (NOD-431, ui/views/marathon.js).
- `person.css`: An actor's or director's page (ui/views/person.js).
- `public-profile.css`: The public profile page (u.html, src/public/).
- `reactions.css`: Reactions (ui/reactions.js): three small round emoji buttons under a friend's update, and the "Sam reacted to your rating" line on your own movie's page.
- `screens-more.css`: The screens' own looks, part 2 (loaded right after screens.css): motion, Triggers, the Taste page, Customize, badges and Watch on your TV.
- `screens.css`: The screens' own looks, part 1 (split out of components.css, loaded after it and home.css): lists, Library, empty spots, Taste, the movie sheet, Search, Friends and Settings.
- `series.css`: The franchise tracker (NOD-432): the Series page (ui/views/series.js), the series strip on a movie's page and the caption under Home's "Finish the series" posters...
- `settings.css`: ---------- Settings (ui/settings/settings.js) ---------- A wide panel on a computer: the section list on the left, the sections as cards on the right.
- `share-card.css`: The Share card page (#share): ui/views/share-card.js draws it, ui/share-card/share-card-draw.js paints the picture.
- `sheet.css`: The movie page (the sheet that opens over any tab).
- `signin-options.css`: Sign-in choices (ui/sign-in/signin-options.js) and Settings → Account → 2FA (ui/settings/two-step.js).
- `snappy.css`: SNAPPY TAPS: what a tap looks like the moment your finger lands (ui/snappy.js does the rest).
- `stats.css`: The Stats page (#stats): ui/views/stats.js draws it, logic/stats.js does the math.
- `themes.css`: THEMES: the looks you can pick in Settings (the list is logic/themes.js).
- `tiles.css`: Tile shelves (NOD-464): Home "Play and plan", Taste "Your stuff", Search feature tiles.
- `tutorial.css`: Markey's tutorial for brand-new accounts (ui/tutorial.js, NOD-457).

## src/tv/

- `tv-home.js`: The TV app's Home, worked out on the server (supabase/functions/tv) with the SAME logic as the website's Home (ui/derive.js + ui/views/home.js), so Markey picks the same movies...

## src/ui/

- `achievement-sync.js`: Saves achievements as you earn them, and celebrates each new one.
- `actions.js`: The taps that carry data-action="..." (buttons all over the site), one function each: opening Settings, friends and blocking, Triggers, Find it on TMDB, your friend link, your...
- `avatars.js`: Drawn profile pictures (NOD-461).
- `badge-art.js`: Badge art: every badge is a little metal pin, drawn here as SVG (no image files).
- `bell.js`: The notification bell in the header: one place for everything friends did that involves you.
- `billboard.js`: Home's billboard: the big pick at the top moves through Markey's top 5 picks, a new one fading in every 8 seconds.
- `cap-notes.js`: A text box that is full says so (STANDARDS Code 5: no silent limits).
- `closing.js`: Two phone ways to close what's open (a movie, Settings, What we store...), besides ✕: Back the phone's Back button, or a Back swipe from the screen's edge swipe down drag a...
- `confetti.js`: Popcorn confetti for the big moments: a 5-star rating, finishing onboarding, becoming friends, a 90%+ taste match.
- `contact.js`: Contact us (NOD-468): a message to the MovieMarkey team about a bug, a suggestion, a question, or anything else.
- `derive.js`: Works out everything the screens need from saved data: your taste, your friends and their taste match, your inbox, For You picks and Markey's star guesses.
- `diary-events.js`: The Diary's taps and typing (the page is ui/views/diary.js, the rules logic/diary.js).
- `dom.js`: Small helpers every view uses: escaping text, posters, stars and icons.
- `effects.js`: Small visual effects used by taps (ui/events.js).
- `events.js`: Every tap, form and keypress.
- `feedback.js`: Feedback (NOD-458): "How's MovieMarkey treating you?" A small card from Markey with 1 to 5 stars and a box for what to build or fix next.
- `friends-events.js`: Taps and keys on the Friends tab that only change how it is shown (nothing is saved): Feed or Friends, the order of your friends, the kind of news in the Feed, the order of a...
- `glass-select.js`: Glass dropdowns instead of the browser's own <select> list (light-blue highlight, plain list).
- `home-events.js`: Clicks that only Home has (NOD-424): Shuffle on "Top picks for you", "See all" on a genre row, "Dismiss all" on recommendations from friends, and "Back to top" at the very end.
- `hover-preview.js`: The hover preview: rest the mouse on a poster and it grows into a card, like a streaming site.
- `info.js`: Info icons instead of grey subtitle text (Titus: "the sub title text under things needs to go, change it out for an icon that hovering over or clicking on shows that info").
- `later-rows.js`: Home draws its first rows straight away, and builds the rest only as you scroll toward them (NOD-514).
- `library-events.js`: The Library tab's own taps, typing and keys (the shared ones are in ui/events.js): the find box, the quick filters, Sort (each list remembers its own), "Not yet" on a check-in,...
- `lists.js`: Custom lists on the page (NOD-393).
- `marathon-events.js`: The marathon planner's own clicks and typing (NOD-431).
- `movie-art.js`: Big movie art (NOD-560): the movie's wide TMDB backdrop picture behind Home's billboard, on computers and tablets, the way a streaming site shows it.
- `near-posters.js`: Posters near the screen (the website only: it has real poster pictures).
- `nights.js`: Movie nights on the page (the thinking is logic/friends/nights.js, the saving is store/store.js): nightBlock "Plan a movie night" on a movie: day and time, a note, which...
- `person-events.js`: The taps on an actor's or director's page (ui/views/person.js), and getting to one.
- `person-link.js`: A name that opens that person's page (views/person.js).
- `rails.js`: Rows of posters that scroll sideways, like a streaming site: no scrollbar, an arrow on each side (on computers, when you point at the row), and the arrow hides at either end.
- `reactions.js`: Reactions (NOD-399): 🍿, 😂 or 😱 on a friend's movie news, and who reacted to yours.
- `recent-searches.js`: Recent searches: your last 5, shown under the Search box while it's empty.
- `refused.js`: What a toast says when the store refuses a change (setStatus or setRating returned false).
- `search-events.js`: The Search tab's own taps and keys (the older ones live in ui/events.js): ✕ in the search box empties it and keeps the cursor there Esc in the search box empties it; Esc again...
- `search-warm.js`: Gets Search ready ahead of the tap (ui/app/app.js calls this after each draw of a tab).
- `shelves.js`: The streaming-site pieces Home and Search share: the big spotlight (hero), sideways rows of posters (shelves) and the poster cards in them.
- `shortcuts.js`: Keyboard shortcuts, for people on a computer: / jump to the search box M Mark the open movie (press it again to unmark) Esc close what's open This file only decides WHICH...
- `snappy.js`: Snappy taps: a tapped Watched, Mark it, star or quick-start button lights up straight away, before the rest of the page redraws around it.
- `sound.js`: Sound effects, made in code with the Web Audio API: no sound files, nothing to license.
- `starter.js`: The optional taste starter: tell Markey which genres you love or skip, and whether you lean newer or classic.
- `stats-events.js`: The Stats page's own taps (the page is ui/views/stats.js): the "All time / 2026 / 2025" buttons, the Movies / Hours switch on the month chart, and the small label that shows...
- `tap-events.js`: Taps on buttons that carry a data-* word other than data-action: open a movie, mark it, rate it, Search's filters, a friend's page, the quick start.
- `taste-actions.js`: The data-action taps for a new person's first steps and for your taste page: the welcome, the quick start, the taste starter, hiding a movie, the taste page's editor and badges.
- `tips.js`: Starter tips: the first time you open each main tab, Markey says in a line or two what the tab is for and the one thing to try there.
- `toast.js`: The gold pill at the bottom ("Saved", "Marked it!"), and the same words for screen readers.
- `tonight.js`: The "Pick for tonight" panel at the top of the Library tab.
- `tutorial.js`: Markey's tutorial: the first thing a brand-new account sees (NOD-457).
- `typing-events.js`: Forms and typing outside a screen's own file: a reply under a sent movie, recommending a movie to one friend, Search's box (redrawn once you pause), Find by name, typing in the...

## src/ui/app/

- `app-start.js`: How the app gets going (ui/app/app.js uses these): the built-in movies, friends' names, and what happens once the store has its first answer (signed in, signed out, or a 2FA step).
- `app.js`: START HERE.
- `bind-screens.js`: Every screen's own taps and forms, wired up once at start-up.
- `chrome.js`: The parts of the page every tab shares: the browser tab's title, the "you're offline" strip, Reload buttons, tapping the tab you're already on, the header that slides away on...
- `in-steps.js`: Doing long work in short steps (NOD-516), so an old phone can scroll and show a tap in between.
- `keeping.js`: Redraws swap HTML on the page.
- `parts.js`: A tab drawn as parts (NOD-516).
- `routes.js`: The pages and their addresses: #home, #search, #library, #friends, #taste and the pages opened from them (#stats, #series/<name>, #person/<name>, #friends/<id>, ...).
- `tab-parts.js`: A tab drawn a part at a time: the wiring between the app's draw (ui/app/app.js) and the part patcher (ui/app/parts.js).
- `ui-state.js`: Everything about the screen that isn't saved data: which tab, what's typed, which panel is open.

## src/ui/letterboxd/

- `letterboxd-file.js`: Import from Letterboxd: opening the file you chose, in this browser (it's never uploaded).
- `letterboxd-views.js`: Import from Letterboxd: what each step of the screen looks like (pick, preview, saving, done).
- `letterboxd.js`: Import from Letterboxd: the screen.

## src/ui/movie-page/

- `awards.js`: Cast awards: asks Wikidata (straight from this browser) which major acting awards the cast won for a movie, and keeps the answer on this device so a movie opened again shows...
- `cast-awards.js`: One "Key cast" row on the movie page, with any major acting award the person won for this role underneath (NOD-448; the awards come from Wikidata, see ui/movie-page/awards.js).
- `look.js`: Reads a movie's poster colours in the browser (logic/look.js turns them into a palette).
- `sheet-events.js`: The movie page's own small behaviours, kept apart from events.js: links a genre, the director or a cast name opens Search showing their movies remove asks once more before a...
- `sheet-friends.js`: A movie's friends (the movie page, ui/movie-page/sheet.js): the "Recommended by" line at the top, and the one Friends section further down.
- `sheet-later.js`: The movie page's two bottom rows (More like this, More from this director) are put INTO the page that's already showing, a moment after it opens (NOD-517).
- `sheet.js`: The movie sheet: opens over any tab when you tap a poster.
- `triggers.js`: The Triggers view: opens inside a movie's sheet.

## src/ui/series/

- `series-events.js`: The Series page's own clicks and typing (NOD-432).
- `series-party.js`: The WATCHED SERIES moment (NOD-449): watch the last movie of a series and a big gold star pops up with the series' name, your goofy new badge ("Reviewer of Ogre Layers"),...
- `series-pieces.js`: The franchise tracker's small pieces that sit on OTHER screens (NOD-432): finishShelf Home's "Finish the series" row seriesStrip the "Part 3 of 8 in Wizarding World" strip on a...

## src/ui/settings/

- `my-profile.js`: Saving your display name and picture (NOD-461).
- `panel-focus.js`: Keyboard focus for the panels that open over the page: Settings, What we store, the taste starter and Customize.
- `prefs.js`: Settings kept on THIS device only: sound, motion, the theme (the look you picked), the tab MovieMarkey opens on, poster previews, the billboard, keyboard shortcuts, how you...
- `privacy.js`: "What we store": a plain list of everything MovieMarkey saves, and what it doesn't.
- `profile-edit.js`: Customize your Taste page: a short line, a few paragraphs about you, your favourite four, an accent colour and which sections friends see.
- `public-profile.js`: Settings → Privacy → "Public profile link" (NOD-443), website only.
- `push.js`: Phone pop-ups on THIS device (NOD-467): the switch at the bottom of the bell.
- `settings-events.js`: Taps and changes inside the settings sidebar (ui/settings/settings.js).
- `settings.js`: The settings panel, in sections: Appearance, Browsing and Sound (kept on this device), Your picks and Privacy (saved to your account), Watch on TV, Your data, Account.
- `theme-picker.js`: The theme picker at the top of Settings: one card per look (logic/themes.js), each a tiny drawing of the site in that look.
- `two-step.js`: Settings → Account → "Two-step sign-in (2FA)", website only (NOD-459).

## src/ui/share-card/

- `share-card-draw.js`: Paints the share card onto a canvas (NOD-435).
- `share-card-events.js`: The Share card page's taps (the page is ui/views/share-card.js): the shape, time, name, switches and glow, painting the picture after every change, and Save / Copy / Share.
- `share-card-frame.js`: The share card's frame (ui/share-card/share-card-draw.js paints the rest inside it): the night-sky background, the marquee header with MovieMarkey's name, and the footer.
- `share-card-paint.js`: The share card's paint box: its fonts and colours, small canvas tools, Markey and one poster.

## src/ui/sign-in/

- `signin-events.js`: The email box on the sign-in screen (ui/sign-in/signin-options.js) and the 2FA code step.
- `signin-options.js`: The sign-in choices under the card (NOD-351, NOD-459): Continue with Google, or email + password.
- `signin.js`: The screen you see when you're not signed in.

## src/ui/views/

- `achievements.js`: Badges.
- `diary.js`: The Diary (#diary, opened from Library): every time you watched a movie, month by month, newest first, with rewatches as their own lines.
- `friend-profile.js`: One friend's page: match, Watch together, You vs them, their taste, and their movies with reviews through the privacy gate.
- `friends.js`: Friends tab, laid out like a social app (NOD-461): you your picture, name, friend count, Edit profile, your friend link and QR code invited card opened someone's friend link?
- `home.js`: Home tab, laid out like a streaming site: the billboard Markey's top 5 picks, big, one at a time, each with Mark it / More info / Not interested.
- `library.js`: Library tab: your Watched and Marked (want to watch) lists, laid out like Home and Search: the bar "Library", Watched / Marked, Sort, and the "Pick for tonight" button the...
- `list.js`: One custom list (#list/<id>), NOD-393.
- `marathon.js`: The marathon planner (#marathon, NOD-431): pick a series, a director or your Marked list, set a start time and how long the breaks are, and get the whole schedule.
- `person.js`: An actor's or director's page (NOD-433): #person/christopher-nolan Opens when you tap a name: on a movie, on Home's billboard, in Search, on Taste.
- `profile.js`: "Taste" tab: your taste profile, your way.
- `recap.js`: "Your year at the movies": the recap card at the top of the Stats page (it sat on Taste until NOD-476).
- `search-add.js`: Search's "Not in the list yet?" box, under the results (views/search.js): add a movie that isn't in MovieMarkey.
- `search.js`: Search tab, laid out like Home (the same rows, cards and spotlight, from ui/shelves.js): search bar the box, then a sideways row of genres to tap, then Filters and Sort recent...
- `series.js`: The Series page (#series): every movie series MovieMarkey knows, with your progress.
- `share-card.js`: The Share card page (#share, opened from the Taste tab and the Stats page): a picture of your taste you can save or send.
- `stats.js`: The Stats page (#stats, opened from the Taste tab): your watching as real charts.
- `tiles.js`: Tile shelves (NOD-464): a tidy row of big, tappable tiles that say what a feature is.

## Features spread over many files

A test file named after one of these checks it (STANDARDS Tests 4).

- `a11y`: Accessibility: MovieMarkey works by keyboard and screen reader, with strong colour contrast (STANDARDS 6). In `src/ui/settings/panel-focus.js`, `src/styles/base.css`.
- `blank-canvas`: "Blank canvas?": skip Home's quick start for good, after a confirm. In `src/ui/taste-actions.js`, `src/ui/views/home.js`.
- `empty-states`: One look for empty spots and pages that can't show, and the first-moment toasts. In `src/ui/dom.js`, `src/logic/first-moments.js`.
- `for-you`: For You: the picks made for you from your ratings and your friends' (never AI). In `src/logic/for-you/recommend.js`, `src/logic/for-you/recommend-facts.js`.
- `install`: Add to Home Screen: MovieMarkey installs on a phone like an app. In `src/share.js`, `site/manifest.webmanifest`, `site/sw.js`.
- `more-like-this`: The "More like this" row inside a movie's page. In `src/logic/for-you/rows.js`, `src/ui/movie-page/sheet-later.js`.
- `movie-page`: A movie's page, the sheet that opens when you tap a poster. In `src/ui/movie-page/sheet.js`, `src/ui/movie-page/sheet-events.js`, `src/styles/sheet.css`.
- `onboarding`: A brand new person's first picks, from the quick start. In `src/data/quick-start.js`, `src/logic/for-you/recommend.js`.
- `one-red`: One red button per screen: red means the main thing to do there. In `src/styles/components.css`.
- `phone`: Phones: Back closes a movie, nothing is wider than the screen, and only a pinch zooms. In `src/ui/closing.js`, `src/ui/app/chrome.js`.
