-- The last small holes from the hack test (NOD-470, findings 8, 9, 10, 12, and two speed
-- indexes from finding 15). None of them showed anyone's private data; they are loose ends.
--
--  8. BLOCK IS COMPLETE. Blocking someone ended the friendship and the reactions, but the
--     blocked person stayed in your movie nights (and could still write in the chat) and
--     the movies you sent each other stayed. Now a block removes those too, and in someone
--     else's movie night the two of you no longer see each other's chat lines.
--  9. NO MADE-UP WORDS ON A PUBLIC PAGE. The favourite four saved a title as plain text,
--     so someone could save any words as a "title" and they showed on their public page.
--     Now a favourite only shows if it is a real movie and the title is that movie's title.
-- 10. 2FA EVERYWHERE. find_people and my_original_number answered before the 2FA code
--     was typed. Now they wait for it, like every table does.
-- 12. REAL PUSH SERVICES ONLY. A pop-up device address could be any https website, so the
--     server could be made to send a (locked) message to a website of someone's choosing.
--     Now only Google, Apple, Mozilla and Microsoft push addresses are accepted.
--
-- If you do this: add a browser whose pop-ups go through another company's push service
-- Then this happens: turning pop-ups on fails on that browser until its address is added
-- to push_subs_real_service below AND to PUSH_HOST in src/v2/push-server.js.

-- ---- 8. block ---------------------------------------------------------------
create or replace function private.after_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships
    where (requester = new.blocker and addressee = new.blocked) or (requester = new.blocked and addressee = new.blocker);
  delete from public.reactions
    where (from_id = new.blocker and to_id = new.blocked) or (from_id = new.blocked and to_id = new.blocker);
  -- Movies the two of you sent each other.
  delete from public.recs
    where (from_id = new.blocker and to_id = new.blocked) or (from_id = new.blocked and to_id = new.blocker);
  -- A night one of you hosts: the other is taken off the guest list, with what they wrote.
  delete from public.movie_night_comments c using public.movie_nights n
    where n.id = c.night_id
      and ((n.host_id = new.blocker and c.person_id = new.blocked) or (n.host_id = new.blocked and c.person_id = new.blocker));
  delete from public.movie_night_invites i using public.movie_nights n
    where n.id = i.night_id
      and ((n.host_id = new.blocker and i.person_id = new.blocked) or (n.host_id = new.blocked and i.person_id = new.blocker));
  -- Old challenges (the feature is gone, the rows are kept): same idea.
  delete from public.challenge_members m using public.challenges c
    where c.id = m.challenge_id
      and ((c.host_id = new.blocker and m.person_id = new.blocked) or (c.host_id = new.blocked and m.person_id = new.blocker));
  return null;
end $$;

-- Both guests at a third person's night: neither sees what the other wrote there.
-- "restrictive" means this is checked on top of the normal rule, never instead of it.
create policy "not from someone blocked" on public.movie_night_comments as restrictive for select to authenticated
  using (not private.blocked_either(person_id, (select auth.uid())));

-- ---- 9. favourite four on the public page -----------------------------------
-- Every movie's id is made from its title and year (makeMovieId in src/logic/catalog.js):
-- "Spider-Man: Into the Spider-Verse", 2018 -> "spider-man-into-the-spider-verse-2018".
-- This is the same recipe in SQL, so the database can tell whether a saved title really
-- belongs to its id. tests/migrations-sql.test.js checks the two recipes agree.
--
-- If you do this: change makeMovieId without changing this
-- Then this happens: favourites quietly vanish from public pages (the test fails first).
create function private.movie_slug(title text, year numeric) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(lower(regexp_replace(normalize(title, NFKD), '[̀-ͯ]', '', 'g')), '[^a-z0-9]+', '-', 'g'), '-'), 80)
    || case when year is null or year = 0 then '' else '-' || year::text end;
$$;
revoke all on function private.movie_slug(text, numeric) from public, anon, authenticated;

-- Same answer as 0014, but a favourite only comes back when it is a real movie:
--   a built-in movie (it has a row in posters, which only the server writes) whose saved
--   title matches its id, or a movie someone added (its title is read from the movies table).
create or replace function public.public_profile(handle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'handle', p.handle,
    'name', left(split_part(btrim(pr.display_name), ' ', 1), 30),
    'favs', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', f ->> 'id',
          'title', coalesce(left(mv.doc ->> 'title', 200), f ->> 'title'),
          'year', f -> 'year',
          'poster', po.path) order by n)
      from jsonb_array_elements(p.favs) with ordinality as x(f, n)
      left join public.posters po on po.movie_id = f ->> 'id'
      left join public.movies mv on mv.id = f ->> 'id'
      where mv.id is not null
         or (po.movie_id is not null
             -- the id only holds the first 80 letters of a title, so a longer "title"
             -- could carry extra words after them: nothing much longer than that passes
             and char_length(f ->> 'title') <= 100
             and private.movie_slug(f ->> 'title', case when jsonb_typeof(f -> 'year') = 'number' then (f ->> 'year')::numeric end) = f ->> 'id')
    ), '[]'::jsonb),
    'genres', to_jsonb(p.genres),
    'badges', to_jsonb(p.badges),
    'accent', p.accent,
    'watched', p.watched
  )
  from public.public_profiles p
  join public.profiles pr on pr.id = p.owner_id
  where p.handle = lower(btrim(public_profile.handle));
$$;

-- ---- 10. 2FA on the last two lookups ------------------------------------------
create or replace function public.find_people(q text) returns table (id uuid, display_name text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where length(btrim(coalesce(q, ''))) >= 3
    and p.findable
    and p.id <> auth.uid()
    and auth.uid() is not null
    and private.two_step_ok()
    and p.display_name ilike '%' || replace(replace(replace(btrim(q), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    and not private.blocked_either(auth.uid(), p.id)
  order by (lower(p.display_name) like lower(btrim(q)) || '%') desc, p.display_name
  limit 10;
$$;

create or replace function public.my_original_number() returns integer
language sql stable security definer set search_path = '' as $$
  select place::integer from (
    select id, row_number() over (order by created_at, id) as place from public.profiles
  ) ranked
  where id = auth.uid() and place <= 100 and private.two_step_ok();
$$;

-- ---- 12. pop-up addresses -----------------------------------------------------
-- Chrome, Edge on Android, Brave, Opera, Samsung: fcm.googleapis.com. Safari: *.push.apple.com.
-- Firefox: updates.push.services.mozilla.com. Edge on Windows: *.notify.windows.com.
-- Anything already saved that isn't one of these is removed (none on Dec 13, 2026).
delete from public.push_subs
  where endpoint !~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/';
alter table public.push_subs add constraint push_subs_real_service
  check (endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/');

-- ---- 15 (the small part). two missing indexes ---------------------------------
-- Deleting a person looks up their rows in these tables; without an index that reads
-- the whole table each time.
create index movie_night_comments_person on public.movie_night_comments (person_id);
create index tv_links_user on public.tv_links (user_id);
