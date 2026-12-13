-- Phone pop-ups (NOD-467): where the push server function keeps its own key pair.
-- The function makes the pair the first time it runs and saves it here, so nobody has to
-- copy a secret key by hand. Only the server function (service key) can read it: the
-- website gets no access at all, signed in or not.
--
-- If you do this: delete the row in this table after people have turned pop-ups on
-- Then this happens: the function makes a new pair, and every device that turned pop-ups
-- on stops getting them until it's turned off and on again.
create table public.push_keys (
  id smallint primary key default 1 check (id = 1), -- one pair, ever
  keys jsonb not null,
  created_at timestamptz not null default now()
);

revoke all on public.push_keys from anon, authenticated;
alter table public.push_keys enable row level security; -- no rules: the website gets nothing
create policy two_step on public.push_keys as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));
