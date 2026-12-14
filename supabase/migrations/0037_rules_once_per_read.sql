-- 0037: privacy rules worked out once per read, not once per row.
--
-- Before: reading `people`, `reviews`, `lists`, `list_movies`, movie nights or sent-movie
-- replies asked "may I see this row?" for every row in the table, and each ask was its own
-- little query (is_friend, in_night, on_rec, list_owner...). With 3 members that's nothing.
-- With 10,000 members, opening the site checks 10,000 people one by one.
--
-- After: each read first makes one short list ("me and my friends", "nights I'm in",
-- "sent movies I'm on", "lists I may see") and then keeps only the rows on that list.
-- Postgres builds the list once and checks each row against it in memory.
--
-- The rules say exactly the same thing as before. Nobody can see more:
--   * people, reviews: you, plus accepted friends, minus anyone blocked either way
--     (that is private.can_see_person, word for word).
--   * lists, list_movies: you and accepted friends. Blocking already deletes the
--     friendship (private.after_block), so leaving blocked people out changes nothing.
--   * movie nights, invites, comments: the host and the invited (private.in_night).
--   * replies under a sent movie: the two people on it (private.on_rec).
--
-- If you do this: write a rule as `private.is_friend(me, owner_id)` on a big table
-- Then this happens: Postgres runs that check once per row, so the read gets slower with
-- every new member, even if you have 3 friends.

-- Me, plus accepted friends who haven't blocked me and whom I haven't blocked.
create function private.my_people() returns setof uuid
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as id),
  friends as (
    select f.addressee as id from public.friendships f, me
      where f.requester = me.id and f.status = 'accepted'
    union
    select f.requester from public.friendships f, me
      where f.addressee = me.id and f.status = 'accepted'
  )
  select id from me where id is not null
  union
  select fr.id from friends fr, me
    where not exists (
      select 1 from public.blocks b
      where (b.blocker = me.id and b.blocked = fr.id) or (b.blocker = fr.id and b.blocked = me.id)
    );
$$;

-- Movie nights I host or was invited to.
create function private.my_nights() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.movie_nights where host_id = auth.uid()
  union
  select night_id from public.movie_night_invites where person_id = auth.uid();
$$;

-- Sent movies I sent or got.
create function private.my_recs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select id from public.recs where from_id = auth.uid()
  union
  select id from public.recs where to_id = auth.uid();
$$;

-- Lists that are mine or an accepted friend's.
create function private.my_lists() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select l.id from public.lists l where l.owner_id in (select private.my_people());
$$;

revoke all on function private.my_people(), private.my_nights(), private.my_recs(), private.my_lists()
  from public, anon, authenticated;
grant execute on function private.my_people(), private.my_nights(), private.my_recs(), private.my_lists()
  to authenticated;

-- The same rules, rewritten to use the lists above.
drop policy "friends read" on public.people;
create policy "friends read" on public.people for select to authenticated
  using (id in (select private.my_people()));

drop policy "read if friend" on public.reviews;
create policy "read if friend" on public.reviews for select to authenticated
  using (person_id in (select private.my_people()));

drop policy "mine and friends' read" on public.lists;
create policy "mine and friends' read" on public.lists for select to authenticated
  using (owner_id in (select private.my_people()));

drop policy "mine and friends' read" on public.list_movies;
create policy "mine and friends' read" on public.list_movies for select to authenticated
  using (list_id in (select private.my_lists()));

drop policy "host and invited read" on public.movie_nights;
-- "host_id = me" stays first: a night you just planned isn't on the list yet (the list is
-- made before the new row exists), and the site reads it straight back after saving.
create policy "host and invited read" on public.movie_nights for select to authenticated
  using (host_id = (select auth.uid()) or id in (select private.my_nights()));

drop policy "host and invited read" on public.movie_night_invites;
create policy "host and invited read" on public.movie_night_invites for select to authenticated
  using (night_id in (select private.my_nights()));

drop policy "host and invited read" on public.movie_night_comments;
create policy "host and invited read" on public.movie_night_comments for select to authenticated
  using (night_id in (select private.my_nights()));

drop policy "the two people on it" on public.rec_replies;
create policy "the two people on it" on public.rec_replies for select to authenticated
  using (rec_id in (select private.my_recs()));

-- lists_owner (owner_id) does nothing that lists_owner_name (owner_id, lower(name)) can't:
-- an index on two columns also works for its first column alone. One less copy to keep.
drop index if exists public.lists_owner;
