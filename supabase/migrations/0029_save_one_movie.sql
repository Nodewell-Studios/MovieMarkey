-- Save one movie at a time (NOD-488, cold review H6 and H7).
--
-- Before: every tap sent your WHOLE record (people.doc): about 480 KB for a 5,000-movie
--         library. And it was the copy in that tab's memory, so two devices wiped each
--         other's marks: mark A on the laptop, mark B on a phone that was offline, the
--         phone reconnects and sends its old copy, and A is gone.
-- Now:    the page sends only what changed (src/store/changes.js), and patch_me lays it on
--         top of what's saved:
--           entries: { movieId: entry, or null to take it off }
--           diary:   { movieId: rewatches, or null }
--           set:     { field: new value }   any other field of the record, whole
--         One mark is well under 1 KB.
--
-- It runs as you (security invoker), so every rule on people still applies: only your own
-- row (the "edit own" policy), 2FA (the two_step policy), the 1 MB size limit (0023), the
-- diary's shape check (0010) and the private-settings trigger (0027).
--
-- If you do this: make it security definer
-- Then this happens: it skips the database rules above, and only this file's own checks
-- stand between a page and everyone's records.
--
-- If you do this: change what a movie entry may hold in src/logic/validate.js
-- (validateEntries)
-- Then this happens: the page sends something patch_me refuses, and every save fails.
-- Change entry_ok here too, in a new migration.

-- One movie entry: { s: "watched" | "want", r: stars or null, at: time, l?: true }.
-- Same rules as validateEntries in src/logic/validate.js, but refusing instead of dropping.
create function private.entry_ok(id text, e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select id ~ '^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,119}$'
    and lower(id) not in ('__proto__', 'constructor', 'prototype', 'hasownproperty', 'tostring', 'valueof')
    and jsonb_typeof(e) = 'object'
    and e ->> 's' in ('watched', 'want')
    and coalesce(jsonb_typeof(e -> 'r'), 'null') in ('number', 'null')
    and (jsonb_typeof(e -> 'r') is distinct from 'number'
         or ((e ->> 'r')::numeric between 0.5 and 5 and ((e ->> 'r')::numeric * 2) % 1 = 0))
    and coalesce(jsonb_typeof(e -> 'at'), 'number') = 'number'
    and (jsonb_typeof(e -> 'at') is distinct from 'number' or (e ->> 'at')::numeric >= 0)
    and coalesce(jsonb_typeof(e -> 'l'), 'boolean') = 'boolean';
$$;

-- A patch's entries or diary part, laid on top of the saved one: null takes a movie off,
-- anything else replaces it. Done in one go (not movie by movie), so a 5,000-movie import
-- copies the record once, not 5,000 times.
create function private.lay_on(saved jsonb, patch jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select (case when jsonb_typeof(saved) = 'object' then saved else '{}'::jsonb end
          - coalesce((select array_agg(k) from jsonb_object_keys(patch) as k), '{}'::text[]))
      || coalesce((select jsonb_object_agg(k, v) from jsonb_each(patch) as p(k, v) where jsonb_typeof(v) <> 'null'), '{}'::jsonb);
$$;

create function public.patch_me(p jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  me uuid := auth.uid();
  d jsonb;
begin
  if me is null or not private.two_step_ok() then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object'
     or coalesce(jsonb_typeof(p -> 'set'), 'object') <> 'object'
     or coalesce(jsonb_typeof(p -> 'entries'), 'object') <> 'object'
     or coalesce(jsonb_typeof(p -> 'diary'), 'object') <> 'object' then
    raise exception 'patch_me: a patch is { set, entries, diary }, each an object' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_each(coalesce(p -> 'entries', '{}')) as x(k, v)
             where jsonb_typeof(v) <> 'null' and not private.entry_ok(k, v)) then
    raise exception 'patch_me: a movie entry is not the right shape' using errcode = '23514';
  end if;

  -- "for update": a second save from another device waits for this one, then lays its
  -- own changes on top of the result (instead of both starting from the same old copy).
  select doc into d from public.people where id = me for update;
  if not found then
    raise exception 'patch_me: no record to save to' using errcode = '42501';
  end if;
  if jsonb_typeof(d) is distinct from 'object' then d := '{}'::jsonb; end if;

  -- Other fields, whole. entries, diary and friends never come this way.
  d := d || (coalesce(p -> 'set', '{}'::jsonb) - array['entries', 'diary', 'friends']);
  if p ? 'entries' then d := jsonb_set(d, '{entries}', private.lay_on(d -> 'entries', p -> 'entries')); end if;
  if p ? 'diary' then d := jsonb_set(d, '{diary}', private.lay_on(d -> 'diary', p -> 'diary')); end if;

  update public.people set doc = d, updated_at = now() where id = me;
end;
$$;

revoke all on function public.patch_me(jsonb) from public, anon;
grant execute on function public.patch_me(jsonb) to authenticated;
revoke all on function private.entry_ok(text, jsonb), private.lay_on(jsonb, jsonb) from public, anon;
grant execute on function private.entry_ok(text, jsonb), private.lay_on(jsonb, jsonb) to authenticated;
