-- Limits that last (NOD-487, B+ standard Security 7).
--
-- The server functions' "slow down" (src/v2/rate.js) counted in the function's own memory.
-- A restart, or a second copy of the function on a busy day, handed everyone a fresh
-- allowance. Now the count lives here, in one small table that only the server functions
-- can touch.
--
-- What it keeps: a scrambled key (SHA-256 of today's secret salt plus something like
-- "movies:<account id>" or "tv-start:<internet address>", so the id or address itself is
-- never saved), when the current window started, and how many asks came in it. A row is
-- erased an hour after its window started (the next time anyone is counted). Nothing about which movies or what was asked.
--
-- Why a salt: there are only about 4 billion internet addresses, so a plain SHA-256 of one
-- can be turned back by trying them all. With a random salt nobody outside the database
-- knows, it can't. The salt changes every day (UTC) and old ones are erased, so yesterday's
-- keys can't be turned back even by someone who later reads the database.
--
-- If you do this: save the key as it comes, or drop the salt
-- Then this happens: the table becomes a list of who used the site and from which internet
-- address (an unsalted address hash can be reversed by trying every address).
--
-- If you do this: save the key as it comes, without the sha256
-- Then this happens: the table becomes a list of who used the site and from which internet
-- address, which the privacy policy doesn't promise.
--
-- If you do this: grant take_turn to authenticated
-- Then this happens: anyone signed in can use up someone else's allowance by asking in their name.

create table public.fn_rate (
  key text primary key,            -- hex SHA-256, never the raw id or address
  started timestamptz not null default now(),
  n integer not null default 0
);
create index fn_rate_started on public.fn_rate (started);

-- Today's secret salt (one row a day). The private schema isn't reachable from the website.
create table private.rate_salt (
  day date primary key,
  salt text not null default gen_random_uuid()::text
);
revoke all on private.rate_salt from public, anon, authenticated;
revoke all on public.fn_rate from anon, authenticated;
alter table public.fn_rate enable row level security; -- no rules: the website gets nothing
create policy two_step on public.fn_rate as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));

-- Counts one ask for k and says whether it is still within cap for the window of secs seconds.
-- A window that has ended starts again at 1. Server functions only.
create function public.take_turn(k text, cap integer, secs integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  pepper text;
  h text;
  fresh timestamptz := now() - make_interval(secs => greatest(secs, 1));
  used integer;
begin
  insert into private.rate_salt (day) values (today) on conflict (day) do nothing;
  select s.salt into pepper from private.rate_salt s where s.day = today;
  h := encode(sha256(convert_to(pepper || ':' || coalesce(k, ''), 'UTF8')), 'hex');
  insert into public.fn_rate as r (key, started, n) values (h, now(), 1)
    on conflict (key) do update set
      n = case when r.started < fresh then 1 else r.n + 1 end,
      started = case when r.started < fresh then now() else r.started end
    returning r.n into used;
  -- Tidy on every ask (the started index makes it cheap): no window is longer than an hour,
  -- so a row older than that is no use to anyone and goes.
  delete from public.fn_rate where started < now() - interval '1 hour';
  delete from private.rate_salt where day < today - 1;
  return used <= cap;
end;
$$;
revoke all on function public.take_turn(text, integer, integer) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.take_turn(text, integer, integer) to service_role;
  end if;
end $$;
