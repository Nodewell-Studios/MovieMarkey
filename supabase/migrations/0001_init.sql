-- MovieMarkey v2 database (Supabase / Postgres). NOT used by v1.
-- Goes live through the Supabase connector, one file at a time. Never run `supabase db push`
-- against the live database: its own list of what ran uses other names (README, "Database").
--
-- The rule everywhere: you can only change your own rows (Row Level Security).
-- Unlike v1, privacy here is enforced by the database, not just the page:
--   - a friend's movies are readable only by accepted friends (or everyone, if they chose that)
--   - a review is readable only by friends who've watched that movie too

-- Display name and photo, copied from the sign-in provider. Everyone signed in can
-- read these, so friend requests can show who's who.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null default '' check (length(display_name) <= 60),
  avatar_url text check (avatar_url is null or avatar_url ~ '^https://'),
  profile_visibility text not null default 'friends' check (profile_visibility in ('friends', 'everyone')),
  created_at timestamptz not null default now()
);

-- Same shape as v1's people/<id> record (validated by src/logic/validate.js).
create table public.people (
  id uuid primary key references public.profiles on delete cascade,
  doc jsonb not null default '{}'::jsonb check (pg_column_size(doc) < 262144),
  updated_at timestamptz not null default now()
);

create table public.friendships (
  requester uuid not null references public.profiles on delete cascade,
  addressee uuid not null references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

create table public.reviews (
  person_id uuid not null references public.people on delete cascade,
  movie_id text not null check (movie_id ~ '^[a-z0-9][a-z0-9:_-]{0,119}$'),
  text text not null check (length(text) between 1 and 4000),
  at bigint not null,
  primary key (person_id, movie_id)
);

create table public.recs (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.people on delete cascade,
  to_id uuid not null references public.people on delete cascade,
  movie_id text not null check (movie_id ~ '^[a-z0-9][a-z0-9:_-]{0,119}$'),
  note text not null default '' check (length(note) <= 280),
  at bigint not null
);

create table public.movies (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9:_-]{0,119}$'),
  doc jsonb not null check (pg_column_size(doc) < 16384),
  added_by uuid references public.profiles on delete set null
);

create table public.details (
  movie_id text primary key check (movie_id ~ '^[a-z0-9][a-z0-9:_-]{0,119}$'),
  doc jsonb not null check (pg_column_size(doc) < 16384),
  created_at timestamptz not null default now()
);

-- Markey usage, counted on the SERVER so nobody can reset their own limit.
-- Only the markey function (service role) writes here.
create table public.markey_usage (
  user_id uuid primary key references auth.users on delete cascade,
  day date not null default current_date,
  used int not null default 0,
  picks_day date,
  summary_at timestamptz
);

-- ---- helpers --------------------------------------------------------------
-- These live in a "private" schema. Supabase's web API only exposes "public", so nobody
-- can call them directly to ask "is X friends with Y?" or "has X watched this?".
-- The rules below still use them.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

create function private.can_see_person(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select viewer = owner
      or private.is_friend(viewer, owner)
      or exists (select 1 from public.profiles where id = owner and profile_visibility = 'everyone');
$$;

create function private.has_watched(viewer uuid, movie text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select doc -> 'entries' -> movie ->> 's' from public.people where id = viewer) = 'watched', false);
$$;

-- New sign-ups get a profile and an empty record.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 60),
    case when new.raw_user_meta_data ->> 'avatar_url' like 'https://%' then new.raw_user_meta_data ->> 'avatar_url' end
  );
  insert into public.people (id) values (new.id);
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_friend(uuid, uuid), private.can_see_person(uuid, uuid),
  private.has_watched(uuid, text) to authenticated;

-- ---- who may touch which columns ------------------------------------------
-- Supabase gives every role full access to new tables by default and relies on the rules
-- below. We take that away and give back only what the site uses, down to the column.
-- Example: accepting a friend request may change "status" and nothing else.
revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.people, public.friendships, public.reviews,
  public.recs, public.movies, public.details, public.markey_usage to authenticated;
grant update (display_name, avatar_url, profile_visibility) on public.profiles to authenticated;
grant update (doc, updated_at) on public.people to authenticated;
grant insert (requester, addressee), update (status), delete on public.friendships to authenticated;
grant insert, update, delete on public.reviews to authenticated;
grant insert (from_id, to_id, movie_id, note, at), delete on public.recs to authenticated;
grant insert (id, doc, added_by) on public.movies to authenticated;

-- ---- row level security ---------------------------------------------------
alter table public.profiles enable row level security;
alter table public.people enable row level security;
alter table public.friendships enable row level security;
alter table public.reviews enable row level security;
alter table public.recs enable row level security;
alter table public.movies enable row level security;
alter table public.details enable row level security;
alter table public.markey_usage enable row level security;

create policy "read names" on public.profiles for select to authenticated using (true);
create policy "edit own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "friends read" on public.people for select to authenticated using (private.can_see_person(auth.uid(), id));
create policy "edit own" on public.people for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "see mine" on public.friendships for select to authenticated
  using (requester = auth.uid() or addressee = auth.uid());
create policy "send request" on public.friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');
create policy "accept request" on public.friendships for update to authenticated
  using (addressee = auth.uid()) with check (addressee = auth.uid() and status = 'accepted');
create policy "remove" on public.friendships for delete to authenticated
  using (requester = auth.uid() or addressee = auth.uid());

-- The privacy gate as a database rule.
create policy "read if watched too" on public.reviews for select to authenticated using (
  person_id = auth.uid()
  or (private.can_see_person(auth.uid(), person_id) and private.has_watched(auth.uid(), movie_id))
);
create policy "write own" on public.reviews for all to authenticated
  using (person_id = auth.uid()) with check (person_id = auth.uid());

create policy "sender or receiver" on public.recs for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid());
create policy "send to a friend" on public.recs for insert to authenticated
  with check (from_id = auth.uid() and private.is_friend(from_id, to_id));
create policy "sender deletes" on public.recs for delete to authenticated using (from_id = auth.uid());

create policy "read" on public.movies for select to authenticated using (true);
create policy "add" on public.movies for insert to authenticated with check (added_by = auth.uid());

create policy "read" on public.details for select to authenticated using (true);
-- No insert policy: details are written by the movies function (service role) only.

create policy "read own usage" on public.markey_usage for select to authenticated using (user_id = auth.uid());

-- Live updates for the tables the app watches.
alter publication supabase_realtime add table public.people, public.reviews, public.recs, public.movies, public.friendships;
