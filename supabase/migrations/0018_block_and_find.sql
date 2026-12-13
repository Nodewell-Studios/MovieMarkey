-- Snapchat-easy friends (NOD-465): find people by name, and block people.
--
-- 1. profiles.findable: "Let people find me by name". OFF unless you turn it on.
--    Strangers can only search through public.find_people(), which answers with the
--    name and picture of people who turned it on, and nothing else.
-- 2. blocks: who you've blocked. Only you can see your own list; the person you blocked
--    is never told. Once you block someone, the database itself makes sure they:
--      - can't see your taste, ratings or reviews (can_see_person says no)
--      - can't send you a friend request (the request rule says no)
--      - can't find you by name (find_people skips you)
--      - can't read your name or picture (the profiles rule skips you)
--    and any friendship or request between you is deleted, with your reactions.

alter table public.profiles add column findable boolean not null default false;
grant update (findable) on public.profiles to authenticated;

create table public.blocks (
  blocker uuid not null references public.profiles on delete cascade,
  blocked uuid not null references public.profiles on delete cascade,
  at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);
create index blocks_blocked_idx on public.blocks (blocked);

revoke all on public.blocks from anon, authenticated;
grant select, delete on public.blocks to authenticated;
grant insert (blocker, blocked) on public.blocks to authenticated;
alter table public.blocks enable row level security;

create policy "see my own" on public.blocks for select to authenticated
  using (blocker = (select auth.uid()));
create policy "block someone" on public.blocks for insert to authenticated
  with check (blocker = (select auth.uid()));
create policy "unblock" on public.blocks for delete to authenticated
  using (blocker = (select auth.uid()));
-- Two-step sign-in (0015): every table needs this, or a half-signed-in session could use it.
create policy two_step on public.blocks as restrictive for all to authenticated
  using ((select private.two_step_ok())) with check ((select private.two_step_ok()));

-- Did either of these two block the other?
-- security definer: the blocked person can't read the blocks table, but the rules must.
create function private.blocked_either(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks
    where (blocker = a and blocked = b) or (blocker = b and blocked = a)
  );
$$;
-- Did owner block viewer? (Only this way round: you still see the names on your own list.)
create function private.has_blocked(owner uuid, viewer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks where blocker = owner and blocked = viewer);
$$;
revoke all on function private.blocked_either(uuid, uuid), private.has_blocked(uuid, uuid) from public, anon;
grant execute on function private.blocked_either(uuid, uuid), private.has_blocked(uuid, uuid) to authenticated;

-- Same as 0001, plus "not blocked". Reviews, lists and everything else that asks
-- can_see_person follow along by themselves.
--
-- If you do this: leave out the block check here
-- Then this happens: someone you blocked still reads your whole record if your taste
-- profile is set to "Everyone on MovieMarkey".
create or replace function private.can_see_person(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select viewer = owner
      or (not private.blocked_either(viewer, owner) and (
            private.is_friend(viewer, owner)
         or exists (select 1 from public.profiles where id = owner and profile_visibility = 'everyone')));
$$;

drop policy "send request" on public.friendships;
create policy "send request" on public.friendships for insert to authenticated
  with check (requester = (select auth.uid()) and status = 'pending'
    and not private.blocked_either(requester, addressee));

drop policy "read names" on public.profiles;
create policy "read names" on public.profiles for select to authenticated
  using (not private.has_blocked(id, (select auth.uid())));

-- Blocking ends everything between the two of you.
create function private.after_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships
    where (requester = new.blocker and addressee = new.blocked) or (requester = new.blocked and addressee = new.blocker);
  delete from public.reactions
    where (from_id = new.blocker and to_id = new.blocked) or (from_id = new.blocked and to_id = new.blocker);
  return null;
end $$;
revoke all on function private.after_block() from public, anon, authenticated;
create trigger after_block after insert on public.blocks for each row execute function private.after_block();

-- Find people by name: only people who turned "Let people find me by name" on, never you,
-- never anyone you blocked or who blocked you. At least 3 letters, at most 10 answers,
-- and only id, name and picture come back.
--
-- If you do this: let it answer with fewer than 3 letters, or with no limit
-- Then this happens: typing "a" lists half the site, which is the "anyone can browse
-- everyone" problem the switch is there to stop.
create function public.find_people(q text) returns table (id uuid, display_name text, avatar_url text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.display_name, p.avatar_url
  from public.profiles p
  where length(btrim(coalesce(q, ''))) >= 3
    and p.findable
    and p.id <> auth.uid()
    and auth.uid() is not null
    and p.display_name ilike '%' || replace(replace(replace(btrim(q), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    and not private.blocked_either(auth.uid(), p.id)
  order by (lower(p.display_name) like lower(btrim(q)) || '%') desc, p.display_name
  limit 10;
$$;
revoke all on function public.find_people(text) from public, anon;
grant execute on function public.find_people(text) to authenticated;
