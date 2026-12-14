-- Close the stranger read hole (NOD-484, cold review H1).
--
-- Before: if your taste profile was set to "Everyone on MovieMarkey", anyone who signed up
--         could read your whole record (`select id, doc from people`), which also listed
--         every open profile. They could read your reviews too, once they'd "watched" the
--         movie. But that check read the stranger's OWN record, which they can write
--         anything into, so marking all 9,789 movies took one request.
-- Now:    only you and your friends read your record and your reviews. Never someone
--         blocked, never a stranger, whatever they write into their own record.
--
-- Who can read what now:
--   you            your own record and reviews, always
--   a friend       your whole record and every review (0025), unless either of you blocked the other
--   anyone else    nothing from these tables. Your public profile link (0014) is still the way
--                  to show your taste to strangers: it shows only the safe parts.
--
-- The "Everyone" taste setting (profiles.profile_visibility) is left in place. The database
-- just no longer gives strangers anything for it. What it should mean is Titus's call.
--
-- If you do this: put the profile_visibility = 'everyone' branch back in can_see_person
-- Then this happens: any stranger can read the whole record of anyone set to Everyone,
-- and list all of them with one request.
--
-- If you do this: put has_watched back in the reviews rule for non-friends
-- Then this happens: a stranger writes "watched" into their own record and reads reviews.

create or replace function private.can_see_person(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select viewer = owner
      or (not private.blocked_either(viewer, owner) and private.is_friend(viewer, owner));
$$;

drop policy "read if friend" on public.reviews;
create policy "read if friend" on public.reviews for select to authenticated using (
  person_id = (select auth.uid())
  or private.can_see_person((select auth.uid()), person_id)
);
