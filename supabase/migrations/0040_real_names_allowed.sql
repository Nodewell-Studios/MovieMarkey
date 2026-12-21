-- Real titles and real people get through the word check (NOD-561, Dec 18 audit H2).
--
-- The block list (0032) refused things from our own catalog: "Carrie Coon was robbed" in a
-- review, a list called "Kick-Ass", the display name "Keiko Takeshita". Now a title or name
-- from the catalog that holds a blocked word is let through, but only written out in FULL:
-- "Carrie Coon" is fine, "coon" on its own is still refused.
--
-- The page has the same list (src/data/allowed-phrases.js) and the same step 6 in
-- src/logic/words.js. tests/logic/words.test.js checks the two lists match, and
-- tests/database/words-sql.test.js checks both give the same answer on the same words.
--
-- If you do this: add a one-word title that IS a blocked word ('porno', 'milf', 'xxx')
-- Then this happens: that word gets through everywhere. They're left off on purpose.
--
-- Nothing new is stored about anyone: the only new table is the list of titles and names.

create table private.allowed_phrases (
  words text primary key check (words ~ '^[a-z]+( [a-z]+)*$')
);
-- Like the word list (0038): out of the website's reach, Row Level Security on, one rule
-- that says no to everyone. private.words_bad reads it as its owner.
revoke all on private.allowed_phrases from public, anon, authenticated;
alter table private.allowed_phrases enable row level security;
create policy "server only" on private.allowed_phrases for all to public using (false) with check (false);

-- The words after steps 1 to 3 of the check (look-alikes undone, split, spaced letters glued).
insert into private.allowed_phrases (words) values
  ('acab all cops are bastards'), -- A.C.A.B. - All Cops Are Bastards
  ('bad ass'), -- Bad Ass
  ('beverly bonner'), -- Beverly Bonner
  ('carrie coon'), -- Carrie Coon
  ('daiki yamashita'), -- Daiki Yamashita
  ('dick van dyke'), -- Dick Van Dyke
  ('geoffrey cocks'), -- Geoffrey Cocks
  ('hiroyuki kinoshita'), -- Hiroyuki Kinoshita
  ('hiroyuki seshita'), -- Hiroyuki Seshita
  ('hiroyuki yamashita'), -- Hiroyuki Yamashita
  ('jeon gook hwan'), -- Jeon Gook-hwan
  ('keiko takeshita'), -- Keiko Takeshita
  ('kick ass'), -- Kick-Ass
  ('kike maillo'), -- Kike Maíllo
  ('my old ass'), -- My Old Ass
  ('nightbitch'), -- Nightbitch
  ('shane van dyke'), -- Shane van Dyke
  ('shima iwashita'), -- Shima Iwashita
  ('the parisian bitch'), -- The Parisian Bitch
  ('tracey bonner'), -- Tracey Bonner
  ('van dyke'), -- W.S. Van Dyke
  ('witching bitching'), -- Witching & Bitching
  ('xxx return of xander cage'), -- xXx: Return of Xander Cage
  ('xxx state of the union'), -- xXx: State of the Union
  ('yoshitsugu matsuoka'), -- Yoshitsugu Matsuoka
  ('zack and miri make porno'), -- Zack and Miri Make a Porno
  ('zero fucks given'); -- Zero Fucks Given

-- The check again: the same as 0032, plus step 6. Words that are part of an allowed phrase,
-- written out in full and in order, are skipped before the list is looked at.
create or replace function private.words_bad(t text, strict boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  s text;
  tok text;
  run text := '';
  toks text[] := '{}';
  keep boolean[];
  p text[];
  n int;
  i int;
  j int;
begin
  if t is null or t = '' then return false; end if;
  s := translate(lower(t), '0134578@$!|+àáâãäåèéêëìíîïòóôõöùúûüñçýÿ', 'oieastbasiltaaaaaaeeeeiiiiooooouuuuncyy');
  foreach tok in array regexp_split_to_array(s, '[^a-z]+') loop
    continue when tok = '';
    if length(tok) = 1 then run := run || tok; continue; end if;
    if length(run) >= 3 then toks := toks || run; end if;
    run := '';
    toks := toks || tok;
  end loop;
  if length(run) >= 3 then toks := toks || run; end if;
  n := coalesce(array_length(toks, 1), 0);
  if n = 0 then return false; end if;
  -- step 6: skip the words of an allowed title or name
  keep := array_fill(true, array[n]);
  for p in
    select string_to_array(a.words, ' ') from private.allowed_phrases a where split_part(a.words, ' ', 1) = any(toks)
  loop
    for i in 1 .. n - array_length(p, 1) + 1 loop
      if toks[i : i + array_length(p, 1) - 1] = p then
        for j in i .. i + array_length(p, 1) - 1 loop keep[j] := false; end loop;
      end if;
    end loop;
  end loop;
  return exists (
    select 1
    from unnest(toks, keep) as w(t, kept)
    cross join lateral (values
      (w.t, true),
      (regexp_replace(w.t, '(.)\1+', '\1', 'g'), false),
      (regexp_replace(w.t, '((.)\2)\2+', '\1', 'g'), true)
    ) as c(v, can_inside)
    join private.blocked_words b on (strict or b.level = 'always')
    where w.kept and case b.how
      when 'exact' then c.v = b.word
      when 'word' then c.v in (b.word, b.word || 's', b.word || 'ing')
      else c.can_inside and strpos(c.v, b.word) > 0
    end
  );
end;
$$;
