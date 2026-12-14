-- Security fixes from the hack test (NOD-470). Two holes a stranger with an account could use:
--
-- 1. LIST EVERYONE. The "read names" rule on profiles let any signed-in person download
--    every member's name, picture and join date in one request. The "Let people find me by
--    name" switch only hid you from the search box, not from this.
--    Now: the profiles table shows you your own row and nothing else. Names and pictures
--    of other people come from public.profile_cards(ids), which only answers for ids you
--    already hold (a friend, a request, a friend link, someone in your movie night).
--    Account ids are long random codes nobody can guess, so there is no way left to list people.
--
-- 2. TRACKING PICTURE. profiles.avatar_url took ANY https address. Someone could set theirs
--    to a picture on their own server and send you a friend request: your browser loaded
--    it, and their server learned your IP address and when you were online.
--    Now: a picture is a drawn one (https://moviemarkey.com/av/<name>) or a Google sign-in
--    photo (lh3.googleusercontent.com). Anything else is refused.
--
-- If you do this: put "for select using (true)" back on profiles
-- Then this happens: hole 1 is open again. tests/migrations-sql.test.js fails ("a stranger can't list members").
--
-- If you do this: add a sign-in service whose photos live on another website
-- Then this happens: those people just get their initial until you add that website to
-- private.avatar_ok below AND to PHOTO_HOSTS in src/logic/profile-look.js.

-- ---- 2. pictures ------------------------------------------------------------
create function private.avatar_ok(url text) returns boolean
language sql immutable set search_path = '' as $$
  select url is null or (
    length(url) <= 500 and (
      url ~ '^https://moviemarkey\.com/av/[a-z0-9-]+$'
      or url ~ '^https://lh[0-9]\.googleusercontent\.com/[A-Za-z0-9_=/.-]+$'
    )
  );
$$;

-- Anything already saved that wouldn't pass goes back to the initial (none on Dec 13, 2026).
update public.profiles set avatar_url = null where not private.avatar_ok(avatar_url);
alter table public.profiles add constraint profiles_avatar_safe check (private.avatar_ok(avatar_url));

-- New sign-ups: a photo from somewhere else is dropped, not refused, so signing up never fails.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare photo text := new.raw_user_meta_data ->> 'avatar_url';
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 60),
    case when photo is not null and private.avatar_ok(photo) then photo end
  );
  insert into public.people (id) values (new.id);
  return new;
end;
$$;

-- ---- 1. names ---------------------------------------------------------------
drop policy "read names" on public.profiles;
create policy "read my own" on public.profiles for select to authenticated
  using (id = (select auth.uid()));

-- Name and picture for the ids you ask about (up to 200 at a time), and nothing else.
-- Never anyone who blocked you (same as the old rule), and never before your 2FA code.
-- security definer: it reads profiles for you, but only for the exact ids you hand it.
create function public.profile_cards(ids uuid[]) returns table (id uuid, display_name text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where auth.uid() is not null
    and private.two_step_ok()
    and coalesce(cardinality(ids), 0) between 1 and 200
    and p.id = any (ids)
    and not private.has_blocked(p.id, auth.uid());
$$;
revoke all on function public.profile_cards(uuid[]) from public, anon;
grant execute on function public.profile_cards(uuid[]) to authenticated;
