# Moving MovieMarkey to its own website (v2)

v1 runs as a Claude artifact. v2 runs on its own website, so people can sign in with
Google or Microsoft. It costs nothing: see "The free plan" in `docs/v2-setup.md`.

## What changes and what doesn't

| Part | Files | v2 |
| --- | --- | --- |
| Logic: taste, privacy gate, For You, limits, data checks | `src/logic/` | **No change** |
| Screens | `src/ui/` | **No change**, except removing Claude-only wording |
| Saving | `src/store/adapters/` | **Add** `supabase.js` (a third adapter) |
| Picking where to save | `src/store/connect.js` | Pick the new adapter |
| AI requests | `src/ai/claude.js` | Off in v2 (free). Removed Dec 14 2026 (below) |
| AI prompts and answer checks | `src/ai/prompts.js` | Removed Dec 14 2026 (below) |

If you do this: change `src/logic/` while moving
Then this happens: two things change at once, and when something breaks you can't tell which one did it. Move first, improve after.

## The adapter contract

Every adapter returns an object with exactly these functions. `store/store.js` checks every
piece of data that comes back, so an adapter only moves data and never needs its own checks.
`tests/store.test.js` has a fake adapter you can copy as a starting point.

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
| `watchMySent(myId, cb)` / `watchReplies(cb)` | v2 only, movie notes: movies I sent, and replies under sent movies I'm on |
| `sendReply(myId, { recId, text, at })` / `deleteReply(myId, replyId)` | v2 only, movie notes: add a reply under a sent movie, or delete my own |
| `findMovies(query)` / `addFromTmdb(tmdbId)` | "Find it on TMDB": the movies server function adds a movie for everyone (nobody can type one in, migration 0035) |
| `getDetails(movieId)` | Reads overview, cast and tags (the server writes them) |
| `names(ids)` | Returns `{ id: { name, avatarUrl } }`. Names are never saved |
| `deleteAllMine(myId)` | Erases my record, reviews and sent recommendations ("Delete my data") |

Errors are thrown as `{ code }`: `"invalid_argument"` (not allowed), `"quota_exceeded"`,
`"unavailable"` (try again). The store retries `"unavailable"` once.

## Database for v2 (Supabase example)

Supabase gives you a Postgres database plus Google and Microsoft (Azure) sign-in, on a free plan.
Row Level Security (RLS) does the job v1's database rules do: **you write only your own rows**.

```sql
create table people (
  id uuid primary key references auth.users on delete cascade,
  doc jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table reviews (
  person_id uuid references people on delete cascade,
  movie_id text not null check (movie_id ~ '^[a-z0-9][a-z0-9:_-]{0,119}$'),
  text text not null check (length(text) between 1 and 4000),
  at bigint not null,
  primary key (person_id, movie_id)
);
create table recs (
  id uuid primary key default gen_random_uuid(),
  from_id uuid references people on delete cascade,
  to_id uuid references people on delete cascade,
  movie_id text not null,
  note text not null default '' check (length(note) <= 280),
  at bigint not null
);
create table movies (id text primary key, doc jsonb not null, added_by uuid references people);
create table details (movie_id text primary key, doc jsonb not null);

alter table people enable row level security;
alter table reviews enable row level security;
alter table recs enable row level security;
alter table movies enable row level security;
alter table details enable row level security;

-- Signed-in people read everything; each person writes only their own rows.
create policy "read" on people for select to authenticated using (true);
create policy "write own" on people for all to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "read" on reviews for select to authenticated using (true);
create policy "write own" on reviews for all to authenticated using (person_id = auth.uid()) with check (person_id = auth.uid());
-- Recommendations: only the sender and the receiver can read one.
create policy "read mine" on recs for select to authenticated using (from_id = auth.uid() or to_id = auth.uid());
create policy "send as me" on recs for insert to authenticated with check (from_id = auth.uid());
create policy "read" on movies for select to authenticated using (true);
create policy "add" on movies for insert to authenticated with check (added_by = auth.uid());
create policy "read" on details for select to authenticated using (true);
create policy "add once" on details for insert to authenticated with check (true);
```

**v2 can fix two v1 weak spots:**

1. **The privacy gate becomes a real lock.** In v1 it only hides reviews on the page. In v2,
   replace the reviews read policy with one that only returns a review when the reader has
   watched that movie too:

   ```sql
   drop policy "read" on reviews;
   create policy "read if watched too" on reviews for select to authenticated using (
     person_id = auth.uid()
     or (select doc->'entries'->movie_id->>'s' from people where id = auth.uid()) = 'watched'
   );
   ```

2. **Friends stop being Editors.** In v1, friends must be Editors to save, and Editors can also
   change the page. In v2 everyone is just a signed-in user, so they can't. Add a
   `friendships` table if you want friends-only instead of everyone-on-the-site.

## AI in v2: off, to stay free

On our own site AI costs money per request, so v2 launches with Markey's AI off. Overviews,
cast and posters come free from TMDB, and For You never used AI. The AI buttons hide
themselves when no AI is available. On Dec 14 2026 the AI code was removed altogether
(NOD-528). The files named below are in git history: the last commit that has them is `50dd4b9`.

If you ever turn it on, never put an AI API key in the page: anyone can read the page's code. Instead:

1. Make one server function (for example a Supabase Edge Function) that holds the key.
2. It checks the person is signed in, checks the limits from `src/logic/limits.js` **on the
   server** (in v1 the limits are counted in the person's own record, so a determined person
   could reset them), then calls the AI API.
3. In `src/ai/claude.js`, change `askJson()` to call that function. Prompts and answer checks
   in `src/ai/prompts.js` stay as they are.

## Moving people's data

1. Each person opens **What we store** and taps **Copy my data** (v1). That's their record
   and reviews as JSON.
2. v2 gets an "Import from v1" screen that takes that JSON, runs it through
   `validatePerson()` and `validateReview()`, and saves it under their new account.
3. Movies people added and saved details can be copied over once by the owner.

## What's built already

- `supabase/migrations/0001_init.sql`: every table and rule, including the privacy gate as a
  database rule and friend requests. Tested in a real Postgres (`tests/sql.test.js`).
- `src/store/adapters/supabase.js`: the third adapter, tested with the v1 store.
- `src/v2/markey-server.js` + `supabase/functions/markey`: AI on the server with server-side limits (removed Dec 14 2026).
- `src/v2/tmdb.js` + `supabase/functions/movies`: posters and details from TMDB.

Setup steps that need your accounts: `docs/v2-setup.md`.

## Checklist

- [x] Tables and policies written and tested (needs a Supabase project to run on)
- [x] Google sign-in turned on (Microsoft later; no Apple: it costs about $99 a year)
- [x] `src/store/adapters/supabase.js` written and tested with a fake client
- [x] Server function for AI, with limits checked on the server (built and tested, but off: it needs a paid key)
- [x] Privacy policy and Terms pages (`site/`)
- [x] GitHub Pages serving the built site (free)
- [x] Import from v1 (removed Dec 12: only Titus used the old site)
- [x] `npm test` green
- [ ] Tell friends the new address (after the "Before friends join" list in `docs/v2-setup.md`)

## How v2 differs from v1, in the code

- **One build.** There used to be two (`npm run build` made v1, `build:v2` the website). The v1
  page and its Claude database code were removed in Dec 2026 (NOD-519); `npm run build` makes the website.
- **Friends** live in the `friendships` table. `adapters/supabase.js` translates them to and from
  v1's `friends` lists, so the Friends screens didn't change.
- **Who can see my profile** is copied from your settings to `profiles.profile_visibility`, which
  is what the database checks.
- **Posters and details** come from TMDB, filled ahead of time by `catalog-fill`. Movies people
  add get their poster the first time someone scrolls past them (`movies` function).
- **Delete my account** deletes the sign-in account itself; the database removes the rest.
