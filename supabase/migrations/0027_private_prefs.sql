-- Keep private settings away from friends (NOD-485, cold review H2).
--
-- Before: your whole record (people.doc) went to every friend, private parts included:
--         whose friend requests you ignored, your Not interested list, your exclude lists
--         and age-rating limit, your taste starter, your Markey usage and picks, and which
--         sent movies you dismissed.
-- Now:    those parts live in private_prefs, one row per person that only its owner can
--         read or change. Friends still get your taste (movies, ratings, diary, taste page,
--         badges) from people.doc, and nothing else.
--
-- Which parts move (the website's list is src/logic/private-prefs.js, keep them the same):
--   top level:     ignored, hidden, starter, ai, picks, seen
--   in settings:   exclude, maxRating, hideUnrated, excludeInSearch
-- Staying in people.doc: settings.profileVisibility and settings.findable (both copied to
-- profiles anyway), and settings.bellOff (the push server function reads it there).
--
-- If you do this: drop the keep_prefs_private trigger
-- Then this happens: a page that's still running the old code writes your private settings
-- back into your record, and friends get them again.
--
-- If you do this: add private_prefs to the supabase_realtime publication
-- Then this happens: deletes of it are sent to everyone signed in (see 0028). Not needed:
-- every save also touches your people row, and reading that re-reads this table.

create table public.private_prefs (
  owner_id uuid primary key references public.people on delete cascade,
  doc jsonb not null default '{}'::jsonb
    check (jsonb_typeof(doc) = 'object' and pg_column_size(doc) < 262144),
  updated_at timestamptz not null default now()
);

revoke all on public.private_prefs from anon, authenticated;
grant select, delete on public.private_prefs to authenticated;
-- update includes owner_id because the website saves with upsert (insert ... on conflict do
-- update), which sets every column it sends. The rules below still only allow your own id.
grant insert (owner_id, doc, updated_at), update (owner_id, doc, updated_at) on public.private_prefs to authenticated;

alter table public.private_prefs enable row level security;
-- Only the owner. No friend, stranger or "can_see_person" branch, on purpose.
create policy "owner reads" on public.private_prefs for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "owner adds" on public.private_prefs for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "owner changes" on public.private_prefs for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "owner deletes" on public.private_prefs for delete to authenticated
  using (owner_id = (select auth.uid()));
create policy two_step on public.private_prefs as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));

-- The private part of a record.
create function private.pick_private(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(d) is distinct from 'object' then '{}'::jsonb else
         coalesce((select jsonb_object_agg(key, value) from jsonb_each(d)
                   where key in ('ignored', 'hidden', 'starter', 'ai', 'picks', 'seen')), '{}'::jsonb)
      || case when jsonb_typeof(d -> 'settings') = 'object' then
           coalesce((select jsonb_build_object('settings', jsonb_object_agg(key, value)) from jsonb_each(d -> 'settings')
                     where key in ('exclude', 'maxRating', 'hideUnrated', 'excludeInSearch') having count(*) > 0), '{}'::jsonb)
         else '{}'::jsonb end
  end;
$$;

-- A record with the private part taken out.
create function private.strip_private(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(d) is distinct from 'object' then d
    when jsonb_typeof(d -> 'settings') = 'object' then
      (d - array['ignored', 'hidden', 'starter', 'ai', 'picks', 'seen'])
        || jsonb_build_object('settings', (d -> 'settings') - array['exclude', 'maxRating', 'hideUnrated', 'excludeInSearch'])
    else d - array['ignored', 'hidden', 'starter', 'ai', 'picks', 'seen']
  end;
$$;
revoke all on function private.pick_private(jsonb), private.strip_private(jsonb) from public, anon, authenticated;

-- Move what's there now.
insert into public.private_prefs (owner_id, doc)
  select id, private.pick_private(doc) from public.people
  where private.pick_private(doc) <> '{}'::jsonb
  on conflict (owner_id) do nothing;
update public.people set doc = private.strip_private(doc) where doc <> private.strip_private(doc);

-- From now on the database itself keeps them out of people.doc, whatever a page sends.
-- It only strips, never copies: an old page that never read private_prefs would send
-- empty defaults, and copying those would wipe your real settings.
create function private.keep_prefs_private() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.doc := private.strip_private(new.doc);
  return new;
end;
$$;
revoke all on function private.keep_prefs_private() from public, anon, authenticated;
create trigger keep_prefs_private before insert or update of doc on public.people
  for each row execute function private.keep_prefs_private();
