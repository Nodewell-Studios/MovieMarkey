-- 0028: stop live updates leaking deletions (NOD-486, cold review H3).
--
-- Supabase's live updates (the supabase_realtime publication) check the database rules
-- for new and changed rows, but NOT for deleted ones: the row is already gone, so every
-- listener gets the deleted row's key. On these tables the key says who did what:
--   friendships (requester, addressee)          who unfriended or blocked whom
--   reviews (person_id, movie_id)               whose review on which movie went
--   reactions (from_id, to_id, movie_id, ...)   who took back a reaction to whom
--   movie_night_invites (night_id, person_id)   who left which movie night
--   list_movies (list_id, movie_id)             what came off someone's list
--   challenges, challenge_members               old feature, nothing listens any more
-- So they come out of live updates. The page re-reads them when the tab comes back into
-- view and every 60 seconds (QUIET_TABLES in src/store/adapters/supabase.js).
--
-- Tables that stay live have a random id as their key (people, recs, rec_replies,
-- movie_nights, movie_night_comments, lists) or are public (movies), so a deletion
-- there gives nothing away.
--
-- If you do this: add one of these tables back to supabase_realtime
-- Then this happens: anyone signed in can watch other people's unfriends and deletions.
--
-- Only touches the publication, nothing else. Safe to run twice: a table that's
-- already out (or doesn't exist) is skipped.
do $$
declare t text;
begin
  foreach t in array array['friendships', 'reviews', 'reactions', 'movie_night_invites',
                           'list_movies', 'challenges', 'challenge_members'] loop
    if exists (select 1 from pg_publication_tables
               where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;
