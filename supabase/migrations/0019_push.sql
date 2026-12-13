-- Phone pop-ups (NOD-467): when a friend sends you a movie, asks to be friends, says yes to
-- your request, or invites you to a movie night or a challenge, your phone or computer can
-- show a pop-up even when MovieMarkey is closed. Standard web push: free, no app store.
--
-- What's stored, per device you turned pop-ups on for:
--   endpoint   the address your browser's push service (Google, Apple or Mozilla) gave
--              this device. It holds no name, no movies, nothing about you.
--   p256dh,    the device's public lock, so only that device can read a pop-up's words
--   auth
-- Turning pop-ups off on a device, "Delete my data" and deleting your account remove it.
--
-- Who can do what:
--   add, read, delete   you, your own devices only
--   change              nobody (turning off and on again makes a new row)
--   send                only the `push` server function, which checks the thing really
--                       happened (supabase/functions/push)
--
-- If you do this: give authenticated a select rule without person_id = auth.uid()
-- Then this happens: anyone signed in could send pop-ups to anyone's phone.
create table public.push_subs (
  endpoint text primary key check (endpoint ~ '^https://' and char_length(endpoint) <= 800),
  person_id uuid not null default auth.uid() references public.people on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_=-]{20,200}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_=-]{8,100}$'),
  created_at timestamptz not null default now()
);
create index push_subs_person_idx on public.push_subs (person_id);

-- At most 10 devices each, so a broken page in a loop can't fill the free database.
create function private.push_subs_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.push_subs where person_id = new.person_id) >= 10 then
    raise exception 'push_limit' using errcode = 'P0001', hint = 'At most 10 devices';
  end if;
  new.created_at := now();
  return new;
end;
$$;
revoke all on function private.push_subs_limit() from public, anon, authenticated;
create trigger push_subs_limit before insert on public.push_subs
  for each row execute function private.push_subs_limit();

-- What the server function has already sent, so the same news never pops up twice.
-- Nobody on the website can read or write it; the function uses the service key.
--   key  like "request:<from>:<to>" or "sent:<rec id>"
create table public.push_sent (
  key text primary key check (char_length(key) <= 200),
  at timestamptz not null default now()
);

-- ---- who may touch which columns ------------------------------------------------
revoke all on public.push_subs, public.push_sent from anon, authenticated;
grant select, delete on public.push_subs to authenticated;
grant insert (endpoint, person_id, p256dh, auth) on public.push_subs to authenticated;

alter table public.push_subs enable row level security;
alter table public.push_sent enable row level security; -- no rules: the website gets nothing

create policy "read my own" on public.push_subs for select to authenticated
  using (person_id = (select auth.uid()));
create policy "add my own" on public.push_subs for insert to authenticated
  with check (person_id = (select auth.uid()));
create policy "delete my own" on public.push_subs for delete to authenticated
  using (person_id = (select auth.uid()));

-- Two-step sign-in (0015) holds here too.
create policy two_step on public.push_subs as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));
-- push_sent has no rules for the website at all; the two_step rule is added anyway so
-- every table with rules has it (tests/two-step-sql.test.js checks this).
create policy two_step on public.push_sent as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));
