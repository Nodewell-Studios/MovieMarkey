-- A movie entry with no status is refused (follow-up to 0029, NOD-488).
--
-- In 0029, entry_ok answered "don't know" (SQL null) instead of "no" for an entry with no
-- `s`, and patch_me only refuses a definite "no". So { "x-2000": {} } was saved, and then
-- quietly dropped by the page (validateEntries). Now every check answers yes or no.
--
-- If you do this: write a check in entry_ok that can come out null (a missing field)
-- Then this happens: patch_me lets that entry through. Wrap it in coalesce(..., false).
create or replace function private.entry_ok(id text, e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    id ~ '^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,119}$'
    and lower(id) not in ('__proto__', 'constructor', 'prototype', 'hasownproperty', 'tostring', 'valueof')
    and jsonb_typeof(e) = 'object'
    and coalesce(e ->> 's', '') in ('watched', 'want')
    and coalesce(jsonb_typeof(e -> 'r'), 'null') in ('number', 'null')
    and (jsonb_typeof(e -> 'r') is distinct from 'number'
         or ((e ->> 'r')::numeric between 0.5 and 5 and ((e ->> 'r')::numeric * 2) % 1 = 0))
    and coalesce(jsonb_typeof(e -> 'at'), 'number') = 'number'
    and (jsonb_typeof(e -> 'at') is distinct from 'number' or (e ->> 'at')::numeric >= 0)
    and coalesce(jsonb_typeof(e -> 'l'), 'boolean') = 'boolean',
  false);
$$;
