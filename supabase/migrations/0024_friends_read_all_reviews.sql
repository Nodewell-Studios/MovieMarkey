-- Friends read all of each other's reviews (NOD-479, Titus, Dec 13).
--
-- Before: a review was readable only by friends who'd marked that movie Watched too.
-- Now:    a friend can read every review you write, watched or not.
--
-- Who can read a review now:
--   you                 your own, always
--   a friend            all of them (can_see_person says no if either of you blocked the other)
--   anyone else         unchanged: only if your taste profile is open to everyone AND they've
--                       watched that movie too. Nobody else, and never someone blocked.
--
-- If you do this: drop the can_see_person check
-- Then this happens: someone you blocked, or a stranger, could read your reviews.
--
-- If you do this: drop the is_friend part
-- Then this happens: back to the old rule, friends only read reviews of movies they've watched.

drop policy "read if watched too" on public.reviews;
create policy "read if friend" on public.reviews for select to authenticated using (
  person_id = (select auth.uid())
  or (private.can_see_person((select auth.uid()), person_id)
      and (private.is_friend((select auth.uid()), person_id)
           or private.has_watched((select auth.uid()), movie_id)))
);

-- Reactions: a friend can react to any review they can now read. Still friends only
-- (is_friend), still only on a review that exists. Same as 0012 without has_watched.
create or replace function private.can_react(reactor uuid, owner uuid, movie text, what text) returns boolean
language sql stable security definer set search_path = '' as $$
  select reactor <> owner
    and private.is_friend(reactor, owner)
    and case what
      when 'mark' then coalesce(
        (select doc -> 'entries' -> movie ->> 's' from public.people where id = owner) in ('watched', 'want'),
        false)
      when 'review' then
        exists (select 1 from public.reviews r where r.person_id = owner and r.movie_id = movie)
      else false
    end;
$$;
