-- The block list (NOD-497): no vulgar names, no slurs or sexual words in reviews.
--
-- Titus: "make sure people can't have vulgar names ... a block list of things you can say".
-- No AI, just a word list. The page checks first (src/logic/words.js) so it can say "try
-- other words" kindly; the database checks again here so nobody can skip the page.
--
-- Two levels (the list itself is in src/data/blocked-words.js, copied into the table below):
--   always  slurs, hate words and sexual words. Blocked in everything others read.
--   names   swearing and crude words. Blocked only in names and titles: display name, list
--           names, your link name (public_profiles.handle), your Taste tagline, challenge
--           names. Reviews and chat may swear ("True enthusiasts mark shit down").
--
-- Only NEW or CHANGED words are checked. Nothing already saved is deleted or changed.
-- If you do this: check every row on every save (a plain CHECK rule)
-- Then this happens: someone whose old review has a word that's blocked now can't edit
--   anything else on that row, and this migration would fail on the first old row.
--
-- A refusal has its own code, MM001, so the page can say "try other words" instead of
-- "sign out and back in" (src/store/adapters/supabase.js).
--
-- Nothing new is stored about anyone: the only new table is the word list.

create table private.blocked_words (
  word text not null check (word ~ '^[a-z]+$'),
  level text not null check (level in ('always', 'names')),
  how text not null check (how in ('exact', 'word', 'inside')),
  primary key (word, how)
);
-- Nobody reads the list through the web API (private isn't exposed), and nobody but this
-- migration writes it. private.words_bad reads it as its owner.
revoke all on private.blocked_words from public, anon, authenticated;

insert into private.blocked_words (word, level, how) values
  -- always, exact
  ('spic', 'always', 'exact'), ('spics', 'always', 'exact'), ('spick', 'always', 'exact'), ('spicks', 'always', 'exact'), ('coon', 'always', 'exact'), ('coons', 'always', 'exact'), ('paki', 'always', 'exact'), ('pakis', 'always', 'exact'), ('fag', 'always', 'exact'), ('fags', 'always', 'exact'), ('wop', 'always', 'exact'), ('wops', 'always', 'exact'), ('dago', 'always', 'exact'), ('dagos', 'always', 'exact'), ('jap', 'always', 'exact'), ('japs', 'always', 'exact'),
  -- always, word
  ('nigger', 'always', 'word'), ('nigga', 'always', 'word'), ('nigguh', 'always', 'word'), ('niggaz', 'always', 'word'), ('faggot', 'always', 'word'), ('faggit', 'always', 'word'), ('dyke', 'always', 'word'), ('tranny', 'always', 'word'), ('trannie', 'always', 'word'), ('shemale', 'always', 'word'), ('chink', 'always', 'word'), ('gook', 'always', 'word'), ('kike', 'always', 'word'), ('kyke', 'always', 'word'), ('wetback', 'always', 'word'), ('beaner', 'always', 'word'), ('raghead', 'always', 'word'), ('towelhead', 'always', 'word'), ('jigaboo', 'always', 'word'), ('porchmonkey', 'always', 'word'), ('zipperhead', 'always', 'word'), ('retard', 'always', 'word'), ('retarded', 'always', 'word'), ('cunt', 'always', 'word'), ('twat', 'always', 'word'), ('whore', 'always', 'word'), ('slut', 'always', 'word'), ('slutty', 'always', 'word'), ('cocksucker', 'always', 'word'), ('porn', 'always', 'word'), ('porno', 'always', 'word'), ('pornhub', 'always', 'word'), ('pornstar', 'always', 'word'), ('blowjob', 'always', 'word'), ('handjob', 'always', 'word'), ('rimjob', 'always', 'word'), ('footjob', 'always', 'word'), ('cumshot', 'always', 'word'), ('cumslut', 'always', 'word'), ('creampie', 'always', 'word'), ('dildo', 'always', 'word'), ('jizz', 'always', 'word'), ('pussy', 'always', 'word'), ('pussies', 'always', 'word'), ('bukkake', 'always', 'word'), ('gangbang', 'always', 'word'), ('milf', 'always', 'word'), ('dilf', 'always', 'word'), ('hentai', 'always', 'word'), ('onlyfans', 'always', 'word'), ('deepthroat', 'always', 'word'), ('titfuck', 'always', 'word'), ('skullfuck', 'always', 'word'),
  -- always, inside
  ('nigger', 'always', 'inside'), ('faggot', 'always', 'inside'),
  -- names, exact
  ('ass', 'names', 'exact'), ('arse', 'names', 'exact'), ('cum', 'names', 'exact'), ('kys', 'names', 'exact'), ('mf', 'names', 'exact'), ('xxx', 'names', 'exact'), ('kkk', 'names', 'exact'), ('tits', 'names', 'exact'), ('boob', 'names', 'exact'), ('boobs', 'names', 'exact'),
  -- names, word
  ('fuck', 'names', 'word'), ('fuk', 'names', 'word'), ('fck', 'names', 'word'), ('fuq', 'names', 'word'), ('fucker', 'names', 'word'), ('motherfucker', 'names', 'word'), ('shit', 'names', 'word'), ('shite', 'names', 'word'), ('shitty', 'names', 'word'), ('bullshit', 'names', 'word'), ('asshole', 'names', 'word'), ('arsehole', 'names', 'word'), ('asshat', 'names', 'word'), ('dumbass', 'names', 'word'), ('bitch', 'names', 'word'), ('bitches', 'names', 'word'), ('bitchy', 'names', 'word'), ('bastard', 'names', 'word'), ('dicks', 'names', 'word'), ('dickhead', 'names', 'word'), ('cock', 'names', 'word'), ('prick', 'names', 'word'), ('piss', 'names', 'word'), ('pissed', 'names', 'word'), ('wank', 'names', 'word'), ('wanker', 'names', 'word'), ('bollocks', 'names', 'word'), ('douche', 'names', 'word'), ('douchebag', 'names', 'word'), ('nude', 'names', 'word'), ('nudes', 'names', 'word'), ('titties', 'names', 'word'), ('penis', 'names', 'word'), ('vagina', 'names', 'word'), ('boner', 'names', 'word'), ('horny', 'names', 'word'), ('orgasm', 'names', 'word'), ('butthole', 'names', 'word'), ('nsfw', 'names', 'word'), ('rape', 'names', 'word'), ('rapist', 'names', 'word'), ('pedo', 'names', 'word'), ('pedophile', 'names', 'word'), ('paedo', 'names', 'word'), ('paedophile', 'names', 'word'), ('molest', 'names', 'word'), ('molester', 'names', 'word'), ('heil', 'names', 'word'),
  -- names, inside
  ('fuck', 'names', 'inside'), ('shit', 'names', 'inside'), ('bitch', 'names', 'inside'), ('asshole', 'names', 'inside'), ('dickhead', 'names', 'inside'), ('cocksucker', 'names', 'inside'), ('wanker', 'names', 'inside');

-- ---- the check ----------------------------------------------------------------
-- The same steps as src/logic/words.js (tests/words-sql.test.js compares them):
--   1. lower case; look-alikes turned back (0→o 1→i 3→e 4→a 5→s 7→t 8→b @→a $→s !→i |→l +→t, é→e ...)
--   2. split into words at anything that isn't a-z
--   3. spaced-out letters glued back ("f u c k")
--   4. each word as it is, with doubled letters made single, and with long runs cut to two
--   5. whole words only ("class" and "Scunthorpe" are fine); "inside" words match anywhere
-- strict = true for names and titles (both levels), false for reviews and chat (always only).
create function private.words_bad(t text, strict boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  s text;
  tok text;
  run text := '';
  toks text[] := '{}';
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
  return exists (
    select 1
    from unnest(toks) as w(t)
    cross join lateral (values
      (w.t, true),
      (regexp_replace(w.t, '(.)\1+', '\1', 'g'), false),
      (regexp_replace(w.t, '((.)\2)\2+', '\1', 'g'), true)
    ) as c(v, can_inside)
    join private.blocked_words b on (strict or b.level = 'always')
    where case b.how
      when 'exact' then c.v = b.word
      when 'word' then c.v in (b.word, b.word || 's', b.word || 'ing')
      else c.can_inside and strpos(c.v, b.word) > 0
    end
  );
end;
$$;

-- One trigger function for a plain text column: tg_argv[0] = the column, tg_argv[1] = strict.
create function private.words_check() returns trigger
language plpgsql set search_path = '' as $$
declare
  v text := to_jsonb(new) ->> tg_argv[0];
begin
  if tg_op = 'UPDATE' and v is not distinct from (to_jsonb(old) ->> tg_argv[0]) then return new; end if;
  if private.words_bad(v, tg_argv[1]::boolean) then
    raise exception using errcode = 'MM001', message = 'blocked words';
  end if;
  return new;
end;
$$;

create trigger words before insert or update on public.lists
  for each row execute function private.words_check('name', 'true');
create trigger words before insert or update on public.public_profiles
  for each row execute function private.words_check('handle', 'true');
create trigger words before insert or update on public.challenges
  for each row execute function private.words_check('name', 'true');
create trigger words before insert or update on public.reviews
  for each row execute function private.words_check('text', 'false');
create trigger words before insert or update on public.recs
  for each row execute function private.words_check('note', 'false');
create trigger words before insert or update on public.rec_replies
  for each row execute function private.words_check('text', 'false');
create trigger words before insert or update on public.movie_nights
  for each row execute function private.words_check('note', 'false');
create trigger words before insert or update on public.movie_night_comments
  for each row execute function private.words_check('text', 'false');

-- Display names. A new sign-up whose Google name has a blocked word gets an empty name
-- (they pick one later) instead of a failed sign-up. A changed name is refused.
create function private.words_check_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.display_name is not distinct from old.display_name then return new; end if;
  if private.words_bad(new.display_name, true) then
    if tg_op = 'INSERT' then new.display_name := ''; return new; end if;
    raise exception using errcode = 'MM001', message = 'blocked words';
  end if;
  return new;
end;
$$;
create trigger words before insert or update on public.profiles
  for each row execute function private.words_check_name();

-- Your Taste page: the tagline is a title (strict), the bio is like a review.
-- They live inside people.doc, so only those two pieces are looked at, and only when they change.
create function private.words_check_profile() returns trigger
language plpgsql set search_path = '' as $$
declare
  np jsonb := new.doc -> 'profile';
  op jsonb := case when tg_op = 'UPDATE' then old.doc -> 'profile' end;
begin
  if jsonb_typeof(np) is distinct from 'object' then return new; end if;
  if jsonb_typeof(op) is distinct from 'object' then op := '{}'; end if;
  if ((np ->> 'tagline') is distinct from (op ->> 'tagline') and private.words_bad(np ->> 'tagline', true))
    or ((np ->> 'bio') is distinct from (op ->> 'bio') and private.words_bad(np ->> 'bio', false)) then
    raise exception using errcode = 'MM001', message = 'blocked words';
  end if;
  return new;
end;
$$;
create trigger words before insert or update on public.people
  for each row execute function private.words_check_profile();

-- Movies people add by hand: everyone signed in can see them, so their title, director and
-- cast get the "always" check. Movies from TMDB (added by the server, no added_by) aren't
-- checked: real titles stay as they are.
create function private.words_check_movie() returns trigger
language plpgsql set search_path = '' as $$
begin
  if private.words_bad(concat_ws(' ', new.doc ->> 'title', new.doc ->> 'director', new.doc ->> 'cast'), false) then
    raise exception using errcode = 'MM001', message = 'blocked words';
  end if;
  return new;
end;
$$;
create trigger words before insert on public.movies
  for each row when (new.added_by is not null) execute function private.words_check_movie();
