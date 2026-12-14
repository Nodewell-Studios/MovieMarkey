-- 0036: keep "Certified Original" fast as MovieMarkey grows (database speed check-up, Dec 14 2026).
--
-- my_original_number() tells you your place among the first 100 members. It used to line up
-- EVERY member, oldest first, and then look for you. The site asks once per visit, so the work
-- grows with every new member: measured on 50,000 test members it took 16.5 ms and had to sort
-- on disk. Now it reads only the first 100 members straight from an index, already in order
-- (0.1 ms on the same 50,000). Same answer, same order (join time, then id to break a tie).
--
-- If you apply this: nothing changes for anyone; the badge numbers stay exactly the same.
-- If you skip the index but keep the new rule: still correct, just no faster.

create index if not exists profiles_created_at_id_idx on public.profiles (created_at, id);

create or replace function public.my_original_number() returns integer
language sql stable security definer set search_path = '' as $$
  select place::integer from (
    select id, row_number() over (order by created_at, id) as place
    from (select id, created_at from public.profiles order by created_at, id limit 100) first_100
  ) ranked
  where id = auth.uid() and private.two_step_ok();
$$;
