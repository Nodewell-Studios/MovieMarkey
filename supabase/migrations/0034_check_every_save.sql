-- Every save to your record is checked, not just the ones through patch_me (NOD-501, cold review M1).
--
-- Before: patch_me (0029) refused a movie entry with the wrong shape, but the page could
--         still overwrite its whole record straight away (grant update (doc), 0001), and
--         that way nothing looked at the entries.
-- Now:    a check runs on EVERY save to people (patch_me's and the direct one): each movie
--         entry that is new or changed must pass private.entry_ok (0030). Entries that
--         didn't change aren't looked at again, so a 5,000-movie record still saves fast,
--         and an old odd entry already saved never blocks a new save.
--
-- If you do this: drop this trigger
-- Then this happens: a page (or anyone with the web API) can save entries patch_me
-- would refuse, by skipping patch_me.
create function private.entries_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  ne jsonb := new.doc -> 'entries';
  oe jsonb := case when tg_op = 'UPDATE' then old.doc -> 'entries' end;
begin
  if ne is null or jsonb_typeof(ne) = 'null' then return new; end if;
  if jsonb_typeof(ne) <> 'object' then
    raise exception 'entries must be an object' using errcode = '23514';
  end if;
  if jsonb_typeof(oe) is distinct from 'object' then oe := '{}'::jsonb; end if;
  if exists (select 1 from jsonb_each(ne) as n(k, v)
             where (oe -> n.k) is distinct from n.v and not private.entry_ok(n.k, n.v)) then
    raise exception 'a movie entry is not the right shape' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger entries_check before insert or update of doc on public.people
  for each row execute function private.entries_check();
