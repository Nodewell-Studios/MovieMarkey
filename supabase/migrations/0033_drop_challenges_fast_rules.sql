-- 0033: finish removing Challenges, and make the lists / movie night rules faster (NOD-493).
--
-- 1. Challenges were removed from the site in December 2026. Their two tables are dropped now.
--    If you apply this: the one old challenge row (and who was in it) is deleted for good.
--    Nothing on the site reads it any more. Dropping the tables also drops their rules, their
--    row-limit and word-filter triggers and their index, so nothing else is needed for them.
-- 2. The rules on lists, list_movies and the movie night tables wrote auth.uid(), which Postgres
--    re-runs for EVERY row it checks. Written as (select auth.uid()), it runs once per query.
--    Same answer, less work (Supabase performance advisor: "Auth RLS Initialization Plan").
--    If you only change the wording: who can see or do what stays exactly the same.
-- Unused-index notes: the other "never used" indexes are left alone. The site is small, so they
-- have not been needed yet, and each one backs a rule or a delete that will need it as it grows.

-- The block clean-up (0024) also cleared old challenges. It has to stop doing that BEFORE the
-- tables go, or every Block would fail with "relation does not exist". Same function as 0024
-- minus the challenge lines (create or replace keeps the trigger and its permissions).
create or replace function private.after_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships
    where (requester = new.blocker and addressee = new.blocked) or (requester = new.blocked and addressee = new.blocker);
  delete from public.reactions
    where (from_id = new.blocker and to_id = new.blocked) or (from_id = new.blocked and to_id = new.blocker);
  delete from public.recs
    where (from_id = new.blocker and to_id = new.blocked) or (from_id = new.blocked and to_id = new.blocker);
  delete from public.movie_night_comments c using public.movie_nights n
    where n.id = c.night_id
      and ((n.host_id = new.blocker and c.person_id = new.blocked) or (n.host_id = new.blocked and c.person_id = new.blocker));
  delete from public.movie_night_invites i using public.movie_nights n
    where n.id = i.night_id
      and ((n.host_id = new.blocker and i.person_id = new.blocked) or (n.host_id = new.blocked and i.person_id = new.blocker));
  return null;
end $$;

drop table if exists public.challenge_members;
drop table if exists public.challenges;
drop function if exists private.challenge_host(uuid);
drop function if exists private.in_challenge(uuid, uuid);
drop function if exists private.challenges_hosted(uuid);

-- lists
alter policy "mine and friends' read" on public.lists
  using (owner_id = (select auth.uid()) or private.is_friend((select auth.uid()), owner_id));
alter policy "make my own" on public.lists with check (owner_id = (select auth.uid()));
alter policy "rename my own" on public.lists
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy "delete my own" on public.lists using (owner_id = (select auth.uid()));

-- list_movies
alter policy "mine and friends' read" on public.list_movies
  using (private.list_owner(list_id) = (select auth.uid())
         or private.is_friend((select auth.uid()), private.list_owner(list_id)));
alter policy "add to my own" on public.list_movies with check (private.list_owner(list_id) = (select auth.uid()));
alter policy "take off my own" on public.list_movies using (private.list_owner(list_id) = (select auth.uid()));

-- movie nights
alter policy "host and invited read" on public.movie_nights
  using (host_id = (select auth.uid()) or private.in_night(id, (select auth.uid())));
alter policy "plan my own" on public.movie_nights
  with check (host_id = (select auth.uid()) and starts_at > (now() - interval '1 day') and starts_at < (now() + interval '1 year'));
alter policy "host cancels" on public.movie_nights using (host_id = (select auth.uid()));

alter policy "host and invited read" on public.movie_night_invites using (private.in_night(night_id, (select auth.uid())));
alter policy "host invites friends" on public.movie_night_invites
  with check (private.night_host(night_id) = (select auth.uid())
              and private.is_friend((select auth.uid()), person_id) and reply = 'invited');
alter policy "answer my own" on public.movie_night_invites
  using (person_id = (select auth.uid())) with check (person_id = (select auth.uid()));
alter policy "leave" on public.movie_night_invites using (person_id = (select auth.uid()));

alter policy "host and invited read" on public.movie_night_comments using (private.in_night(night_id, (select auth.uid())));
alter policy "say something" on public.movie_night_comments
  with check (person_id = (select auth.uid()) and private.in_night(night_id, (select auth.uid())));
alter policy "delete my own" on public.movie_night_comments using (person_id = (select auth.uid()));
