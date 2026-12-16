-- Row Level Security on the two tables in the private schema (NOD-532, STANDARDS Security 2).
--
-- private.blocked_words (0032) and private.rate_salt (0031) were already out of reach: the
-- private schema isn't served to the website, and nobody but the owner has any rights on them.
-- But the rule is "every table", and a rule with exceptions is a rule people stop checking. So
-- both get Row Level Security and one rule that says no to everyone who signs in or doesn't.
--
-- The database functions that read them (private.words_bad, public.take_turn) are SECURITY
-- DEFINER: they run as the tables' owner, and Row Level Security doesn't apply to the owner.
-- So the word filter and the slow-downs work exactly as before.
--
-- If you do this: grant select on one of these tables to authenticated "to debug something"
-- Then this happens: still nothing is readable, because the rule below says no. Both locks
-- would have to be opened on purpose.

alter table private.blocked_words enable row level security;
create policy "server only" on private.blocked_words for all to public using (false) with check (false);

alter table private.rate_salt enable row level security;
create policy "server only" on private.rate_salt for all to public using (false) with check (false);
