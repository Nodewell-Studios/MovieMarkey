-- Nobody signed in can write to the shared movie list directly any more (NOD-501, cold review H1).
--
-- Before: anyone signed in could insert into movies (0001), and every user downloads the
--         whole table. A free Google account could add hundreds of made-up movies that
--         everyone sees, and each new row made every open tab read the table again.
-- Now:    only the movies server function adds movies (supabase/functions/movies, "tmdbId"),
--         and only ones it finds on TMDB, within a daily budget. The website's "Find it on
--         TMDB" goes through it.
--
-- Apply AFTER the website that adds movies through the server function is live: an older
-- page that still inserts directly would get "permission denied" when adding a movie.
--
-- If you do this: grant insert on movies to authenticated again
-- Then this happens: the hole is back; anyone can fill everyone's movie list with junk.
drop policy if exists "add" on public.movies;
revoke insert on public.movies from authenticated;
