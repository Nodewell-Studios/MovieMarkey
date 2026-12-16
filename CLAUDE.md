# MovieMarkey: rules for Claude

Titus's movie website (https://moviemarkey.com, GitHub Pages) plus a Roku TV app. Start with README.md for the code map and docs/how-it-works.md. The quality bar every change must meet is STANDARDS.md.

## Working with Titus
- He is learning to code. Plain words; teach with "if you do X, Y happens".
- Keep scope tight: one thing, finished. Extra ideas go in a Suggestions list, not in the code.
- Look: OG Netflix style. Keep his own word choices when fixing his wording.

## Project rules
- Free to run only: GitHub Pages, Supabase free, TMDB free. No paid services, no ads.
- AI is off on the website; For You never uses AI.
- Only movie-related data about people. The privacy policy and "What we store" must match what is stored.
- Friends can read all of each other's reviews (watched or not). Blocked people and non-friends can't.
- Never put secrets or passwords in the repo.

## How changes ship
- Work on a branch and open a pull request. Never push to main. Titus merges (or asks for a specific merge).
- A pull request that changes what a screen shows has a line `Visible change: <what people will see>` in its description, or the "Visible change check" fails.
- A pull request that changes a server function, its src code or a migration's rules also changes `docs/security.md`, or says `Security doc: no change because <reason>` in its description, or the "Security doc check" fails.
- Locally run only the test files for what you changed (`npm run build` first when running one file by hand). GitHub runs the whole suite on the PR and every check must pass.
- At most 2 screenshots per piece of work.
- If an edit fails twice, stop and say so.
- Database change: a new numbered file in `supabase/migrations`, tests pass, apply through the Supabase connector only with Titus's yes.
- Server function change: `npm run functions:shared`, then deploy through the connector only with Titus's yes.
- New CSS uses the theme variables (see `src/styles/themes.css`), and new class names must be unique (a past bug: `.locked`, `.hero`).
- Roku app: the tests run Roku's code checker; Titus checks screens on his TV.
- Issues live in Linear (team Nodewell, project MovieMarkey). Check for an existing issue first.
