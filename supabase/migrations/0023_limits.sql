-- Limits from the hack test (NOD-470): three ways one person could fill the free database
-- or use up a free allowance, and one promise the database didn't keep.
--
-- 1. ROOM FOR 5,000 MOVIES. The site (and the Letterboxd import) lets a record hold 5,000
--    movies, but the database refused any record over 256 KB, and 3,000 watched movies is
--    already 287 KB. Someone with a big library had every save refused.
--    Now: a record may be up to 1 MB (5,000 movies is about 480 KB).
--
-- 2. ROW LIMITS. A signed-in person could add rows without end to the tables below, with a
--    loop in the browser console. Each now has a most-per-person, far above normal use.
--
-- 3. A DAILY BUDGET for the `movies` server function's outside lookups. DoesTheDogDie gives
--    5,000 free lookups a month; one person asking for triggers in a loop could spend them
--    all. The count is for the whole site per day and holds nothing about who asked.
--
-- If you do this: raise MAX_ENTRIES in src/logic/letterboxd.js past 5,000
-- Then this happens: big libraries stop saving again. Raise the 1 MB here too, in a new migration.
--
-- If you do this: add a table people can insert into and forget a row_limit trigger
-- Then this happens: that table is the new way to fill the database.

-- ---- 1. room for 5,000 movies ------------------------------------------------
alter table public.people drop constraint people_doc_check;
alter table public.people add constraint people_doc_check check (pg_column_size(doc) < 1048576);

-- ---- 2. row limits -------------------------------------------------------------
-- One trigger for every table: create trigger ... execute function private.row_limit('<owner column>', '<most>').
-- It runs AFTER the insert and counts the new row too, so saving over a row you already have
-- (an upsert, like editing a review) is never refused: that isn't an insert at all.
-- Rows with no owner (movies the server function saved) aren't counted.
create function private.row_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  have bigint;
begin
  if owner is null then return new; end if;
  -- One at a time per person and table, so two inserts sent together can't both slip under.
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || owner::text, 0));
  execute format('select count(*) from %I.%I where %I = $1', tg_table_schema, tg_table_name, tg_argv[0])
    into have using owner;
  if have > tg_argv[1]::bigint then
    raise exception 'row_limit' using errcode = 'P0001', hint = format('At most %s in %s', tg_argv[1], tg_table_name);
  end if;
  return new;
end;
$$;
revoke all on function private.row_limit() from public, anon, authenticated;

create trigger row_limit after insert on public.movies
  for each row execute function private.row_limit('added_by', '500');
create trigger row_limit after insert on public.reviews
  for each row execute function private.row_limit('person_id', '5000');
create trigger row_limit after insert on public.recs
  for each row execute function private.row_limit('from_id', '2000');
create trigger row_limit after insert on public.friendships
  for each row execute function private.row_limit('requester', '1000');
create trigger row_limit after insert on public.reactions
  for each row execute function private.row_limit('from_id', '5000');
create trigger row_limit after insert on public.movie_nights
  for each row execute function private.row_limit('host_id', '200');
create trigger row_limit after insert on public.movie_night_comments
  for each row execute function private.row_limit('person_id', '5000');
create trigger row_limit after insert on public.blocks
  for each row execute function private.row_limit('blocker', '1000');

-- ---- 3. the daily budget -------------------------------------------------------
-- One row per day and kind: how many outside lookups the whole site has made. No person in it.
create table public.fn_budget (
  day date not null,
  kind text not null check (kind in ('triggers', 'add')),
  n integer not null default 0,
  primary key (day, kind)
);
revoke all on public.fn_budget from anon, authenticated;
alter table public.fn_budget enable row level security; -- no rules: the website gets nothing
create policy two_step on public.fn_budget as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));

-- Counts one lookup and says whether today's budget still had room. Server functions only.
create function public.spend_budget(k text, cap integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  used integer;
begin
  insert into public.fn_budget as b (day, kind, n) values (today, k, 1)
    on conflict (day, kind) do update set n = b.n + 1
    returning b.n into used;
  delete from public.fn_budget where day < today - 60;
  return used <= cap;
end;
$$;
revoke all on function public.spend_budget(text, integer) from public, anon, authenticated;
-- service_role is Supabase's name for the server functions' key (the tests' database has no such role).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.spend_budget(text, integer) to service_role;
  end if;
end $$;
