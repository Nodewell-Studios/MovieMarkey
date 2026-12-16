-- Privacy clean-up (NOD-533, the Dec 16 privacy audit). Two things:
--
-- 1. Markey's AI leftovers go. The AI is off on the website, but private_prefs still held
--    `ai` (how many times you asked on one day) and `picks` (the picks it gave you), and the
--    empty markey_usage table still existed. Storing what nothing uses is still storing it.
-- 2. The four getting-started notes (welcomed, friendTipDone, blankCanvas, toured) move from
--    people.doc, which friends download, to private_prefs, which only you can read. No screen
--    showed them to friends, but they're nobody's business but yours. joinedAt stays in
--    people.doc: Friends logic needs it.
--
-- The website's list of private fields is src/logic/private-prefs.js. Keep them the same.
--
-- If you do this: strip the notes from people.doc without copying them first
-- Then this happens: everyone gets the welcome card and Markey's tutorial again.
--
-- If you do this: drop the notes_stay_done trigger
-- Then this happens: a page still running the old code saves its private half (which has no
-- notes) over the new one, the notes vanish, and that person is welcomed all over again.

-- ---- which fields are private -------------------------------------------------
-- pick_private: the private part of a record. ai and picks are no longer in it.
create or replace function private.pick_private(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(d) is distinct from 'object' then '{}'::jsonb else
         coalesce((select jsonb_object_agg(key, value) from jsonb_each(d)
                   where key in ('ignored', 'hidden', 'starter', 'seen', 'welcomed', 'friendTipDone', 'blankCanvas', 'toured')), '{}'::jsonb)
      || case when jsonb_typeof(d -> 'settings') = 'object' then
           coalesce((select jsonb_build_object('settings', jsonb_object_agg(key, value)) from jsonb_each(d -> 'settings')
                     where key in ('exclude', 'maxRating', 'hideUnrated', 'excludeInSearch') having count(*) > 0), '{}'::jsonb)
         else '{}'::jsonb end
  end;
$$;

-- strip_private: a record with the private part taken out. It still takes out ai and picks
-- too, so an old page that sends them can't put them back in the record friends read.
create or replace function private.strip_private(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when jsonb_typeof(d) is distinct from 'object' then d
    when jsonb_typeof(d -> 'settings') = 'object' then
      (d - array['ignored', 'hidden', 'starter', 'seen', 'welcomed', 'friendTipDone', 'blankCanvas', 'toured', 'ai', 'picks'])
        || jsonb_build_object('settings', (d -> 'settings') - array['exclude', 'maxRating', 'hideUnrated', 'excludeInSearch'])
    else d - array['ignored', 'hidden', 'starter', 'seen', 'welcomed', 'friendTipDone', 'blankCanvas', 'toured', 'ai', 'picks']
  end;
$$;

-- done_notes: the getting-started notes in a record that are yes. They only ever go from
-- no to yes (nothing on the site turns one back), so a yes is always safe to keep.
create function private.done_notes(d jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(d) is distinct from 'object' then '{}'::jsonb else
    coalesce((select jsonb_object_agg(key, value) from jsonb_each(d)
              where key in ('welcomed', 'friendTipDone', 'blankCanvas', 'toured') and value = 'true'::jsonb), '{}'::jsonb)
  end;
$$;
revoke all on function private.done_notes(jsonb) from public, anon, authenticated;

-- ---- old pages that are still open ---------------------------------------------
-- An old page sends the notes inside people.doc. Before taking them out (0027's trigger),
-- copy any yes into your private settings, so finishing the tutorial on an old page still counts.
create or replace function private.keep_prefs_private() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  notes jsonb := private.done_notes(new.doc);
begin
  if notes <> '{}'::jsonb then
    insert into public.private_prefs as p (owner_id, doc) values (new.id, notes)
      on conflict (owner_id) do update set doc = p.doc || excluded.doc
      where not p.doc @> excluded.doc;
  end if;
  new.doc := private.strip_private(new.doc);
  return new;
end;
$$;
revoke all on function private.keep_prefs_private() from public, anon, authenticated;

-- An old page also saves its whole private half, which has no notes. A yes already saved stays.
create function private.notes_stay_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.doc := new.doc || private.done_notes(old.doc);
  return new;
end;
$$;
revoke all on function private.notes_stay_done() from public, anon, authenticated;
create trigger notes_stay_done before update of doc on public.private_prefs
  for each row execute function private.notes_stay_done();

-- ---- move what's there now -------------------------------------------------------
-- Copy first (only yes notes: a no is the same as not having it), then take out.
insert into public.private_prefs as p (owner_id, doc)
  select id, private.done_notes(doc) from public.people
  where private.done_notes(doc) <> '{}'::jsonb
  on conflict (owner_id) do update set doc = p.doc || excluded.doc;
update public.private_prefs set doc = doc - array['ai', 'picks'] where doc ?| array['ai', 'picks'];
update public.people set doc = private.strip_private(doc) where doc <> private.strip_private(doc);

-- ---- the AI's usage table --------------------------------------------------------
-- Empty since the AI was switched off. Its rules and grants go with it.
drop table public.markey_usage;
