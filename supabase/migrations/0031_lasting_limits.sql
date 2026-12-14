-- Limits that last (NOD-487, B+ standard Security 7).
--
-- The server functions' "slow down" (src/v2/rate.js) counted in the function's own memory.
-- A restart, or a second copy of the function on a busy day, handed everyone a fresh
-- allowance. Now the count lives here, in one small table that only the server functions
-- can touch.
--
-- What it keeps: a scrambled key (SHA-256 of something like "movies:<account id>" or
-- "tv-start:<internet address>", so the id or address itself is never saved), when the
-- current window started, and how many asks came in it. A row is erased within a day of
-- its window starting. Nothing about which movies or what was asked.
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
revoke all on public.fn_rate from anon, authenticated;
alter table public.fn_rate enable row level security; -- no rules: the website gets nothing
create policy two_step on public.fn_rate as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));

-- Counts one ask for k and says whether it is still within cap for the window of secs seconds.
-- A window that has ended starts again at 1. Server functions only.
create function public.take_turn(k text, cap integer, secs integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  h text := encode(sha256(convert_to(coalesce(k, ''), 'UTF8')), 'hex');
  fresh timestamptz := now() - make_interval(secs => greatest(secs, 1));
  used integer;
begin
  insert into public.fn_rate as r (key, started, n) values (h, now(), 1)
    on conflict (key) do update set
      n = case when r.started < fresh then 1 else r.n + 1 end,
      started = case when r.started < fresh then now() else r.started end
    returning r.n into used;
  -- Tidy now and then (about 1 ask in 50), so this stays a tiny table.
  if random() < 0.02 then
    delete from public.fn_rate where started < now() - interval '1 day';
  end if;
  return used <= cap;
end;
$$;
revoke all on function public.take_turn(text, integer, integer) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.take_turn(text, integer, integer) to service_role;
  end if;
end $$;
