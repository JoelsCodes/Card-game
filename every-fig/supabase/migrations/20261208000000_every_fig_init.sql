-- Every Fig: initial schema
-- Everything is private by default. A user can share the whole tree or a single
-- branch; shared items show up in the feed. Photos live in a private bucket,
-- one folder per user, with a quota hook that is unlimited until a limit is set.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.entry_kind as enum ('note', 'photo', 'journal');

-- 'private' = only the owner. 'shared' = visible in the feed to everyone.
-- (Room to add e.g. 'followers' later without a schema rewrite.)
create type public.visibility as enum ('private', 'shared');

-- Where a branch came from: onboarding "choices that make you", the onboarding
-- "something new you're trying", or a path added later with the + button.
create type public.branch_origin as enum ('choice', 'trying', 'path');

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id              uuid primary key references auth.users (id) on delete cascade,
  display_name    text not null check (char_length(btrim(display_name)) between 1 and 60),
  tree_visibility public.visibility not null default 'private',
  tree_shared_at  timestamptz,
  onboarded_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Branches (paths). Branches never wither: there is no decay state at all.
-- ---------------------------------------------------------------------------
create table public.branches (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  title          text not null check (char_length(btrim(title)) between 1 and 80),
  origin         public.branch_origin not null default 'path',
  -- Random seed so the branch's shape (side jitter, curl) is stable on every device.
  layout_seed    integer not null default floor(random() * 2147483647)::integer,
  visibility     public.visibility not null default 'private',
  shared_at      timestamptz,
  entry_count    integer not null default 0,     -- maintained by trigger
  last_grown_at  timestamptz not null default now(), -- maintained by trigger
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index branches_user_created_idx on public.branches (user_id, created_at);
create index branches_shared_idx on public.branches (shared_at desc) where visibility = 'shared';

-- ---------------------------------------------------------------------------
-- Entries. Each entry is one segment of its branch. The segment's look is
-- picked once at creation and stored, so the tree is identical everywhere.
-- ---------------------------------------------------------------------------
create table public.entries (
  id              uuid primary key default gen_random_uuid(),
  branch_id       uuid not null references public.branches (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  kind            public.entry_kind not null,
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  body            text check (body is null or char_length(body) <= 20000),
  photo_path      text,  -- storage path in bucket 'entry-photos': {user_id}/{entry_id}.jpg
  -- Segment look: which of the segment images, its length scale and its bend.
  segment_variant smallint not null default (floor(random() * 6) + 1)::smallint
                  check (segment_variant between 1 and 12),
  segment_scale   real not null default (0.85 + random() * 0.30)::real
                  check (segment_scale between 0.85 and 1.15),
  segment_angle   real not null default (random() * 8 - 4)::real   -- degrees
                  check (segment_angle between -8 and 8),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint photo_entries_have_photo check (kind <> 'photo' or photo_path is not null)
);
create index entries_branch_created_idx on public.entries (branch_id, created_at);
create index entries_user_idx on public.entries (user_id);

-- ---------------------------------------------------------------------------
-- Follows
-- ---------------------------------------------------------------------------
create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id);

-- ---------------------------------------------------------------------------
-- Photo quota (no limits yet: no row = unlimited). To limit later, insert a
-- row per user or change default_photo_limits; the storage policy checks it.
-- ---------------------------------------------------------------------------
create table public.photo_limits (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  max_photos integer,   -- null = unlimited
  max_bytes  bigint,    -- null = unlimited
  updated_at timestamptz not null default now()
);

create table public.default_photo_limits (
  id         boolean primary key default true check (id),  -- single row
  max_photos integer,
  max_bytes  bigint
);
insert into public.default_photo_limits (id) values (true);

create or replace view public.photo_usage
with (security_invoker = on) as
select
  (storage.foldername(o.name))[1]::uuid               as user_id,
  count(*)::integer                                    as photo_count,
  coalesce(sum((o.metadata ->> 'size')::bigint), 0)    as total_bytes
from storage.objects o
where o.bucket_id = 'entry-photos'
group by 1;

create or replace function public.photo_quota_ok(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, storage
as $$
  with lim as (
    select coalesce(pl.max_photos, d.max_photos) as max_photos,
           coalesce(pl.max_bytes,  d.max_bytes)  as max_bytes
    from public.default_photo_limits d
    left join public.photo_limits pl on pl.user_id = uid
  ),
  use as (
    select count(*)::integer as n,
           coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
    from storage.objects o
    where o.bucket_id = 'entry-photos'
      and (storage.foldername(o.name))[1] = uid::text
  )
  select (lim.max_photos is null or use.n < lim.max_photos)
     and (lim.max_bytes  is null or use.bytes < lim.max_bytes)
  from lim, use;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger branches_touch before update on public.branches
  for each row execute function public.touch_updated_at();
create trigger entries_touch before update on public.entries
  for each row execute function public.touch_updated_at();

-- Keep branches.entry_count / last_grown_at in step with entries.
create or replace function public.entries_count_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.branches
       set entry_count = entry_count + 1, last_grown_at = new.created_at
     where id = new.branch_id;
  elsif tg_op = 'DELETE' then
    update public.branches
       set entry_count = greatest(entry_count - 1, 0)
     where id = old.branch_id;
  end if;
  return null;
end $$;

create trigger entries_count_sync after insert or delete on public.entries
  for each row execute function public.entries_count_sync();

-- Stamp shared_at when something becomes shared.
create or replace function public.stamp_shared_at()
returns trigger language plpgsql as $$
begin
  if tg_table_name = 'profiles' then
    if new.tree_visibility = 'shared' and (old is null or old.tree_visibility <> 'shared') then
      new.tree_shared_at := now();
    elsif new.tree_visibility = 'private' then
      new.tree_shared_at := null;
    end if;
  else
    if new.visibility = 'shared' and (old is null or old.visibility <> 'shared') then
      new.shared_at := now();
    elsif new.visibility = 'private' then
      new.shared_at := null;
    end if;
  end if;
  return new;
end $$;

create trigger profiles_shared_at before insert or update of tree_visibility on public.profiles
  for each row execute function public.stamp_shared_at();
create trigger branches_shared_at before insert or update of visibility on public.branches
  for each row execute function public.stamp_shared_at();

-- An entry must go on one of the user's own branches.
create or replace function public.entries_owner_check()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.branches b where b.id = new.branch_id and b.user_id = new.user_id) then
    raise exception 'entry branch does not belong to user';
  end if;
  return new;
end $$;

create trigger entries_owner_check before insert or update of branch_id, user_id on public.entries
  for each row execute function public.entries_owner_check();

-- ---------------------------------------------------------------------------
-- Visibility helpers (used by RLS)
-- ---------------------------------------------------------------------------
create or replace function public.tree_is_shared(owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = owner and p.tree_visibility = 'shared');
$$;

create or replace function public.branch_is_visible(bid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.branches b
    join public.profiles p on p.id = b.user_id
    where b.id = bid
      and (b.user_id = auth.uid() or b.visibility = 'shared' or p.tree_visibility = 'shared')
  );
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles             enable row level security;
alter table public.branches             enable row level security;
alter table public.entries              enable row level security;
alter table public.follows              enable row level security;
alter table public.photo_limits         enable row level security;
alter table public.default_photo_limits enable row level security;

-- Profiles: your own; or anyone who shares a tree or at least one branch.
create policy profiles_select on public.profiles for select using (
  id = auth.uid()
  or tree_visibility = 'shared'
  or exists (select 1 from public.branches b where b.user_id = profiles.id and b.visibility = 'shared')
);
create policy profiles_insert on public.profiles for insert with check (id = auth.uid());
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Branches
create policy branches_select on public.branches for select using (
  user_id = auth.uid() or visibility = 'shared' or public.tree_is_shared(user_id)
);
create policy branches_insert on public.branches for insert with check (user_id = auth.uid());
create policy branches_update on public.branches for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy branches_delete on public.branches for delete using (user_id = auth.uid());

-- Entries
create policy entries_select on public.entries for select using (
  user_id = auth.uid() or public.branch_is_visible(branch_id)
);
create policy entries_insert on public.entries for insert with check (user_id = auth.uid());
create policy entries_update on public.entries for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy entries_delete on public.entries for delete using (user_id = auth.uid());

-- Follows: you see follows you are part of; you manage only your own.
create policy follows_select on public.follows for select using (
  follower_id = auth.uid() or followee_id = auth.uid()
);
create policy follows_insert on public.follows for insert with check (follower_id = auth.uid());
create policy follows_delete on public.follows for delete using (follower_id = auth.uid());

-- Limits: readable by the user, writable only by the service role.
create policy photo_limits_select on public.photo_limits for select using (user_id = auth.uid());
create policy default_photo_limits_select on public.default_photo_limits for select using (true);

-- ---------------------------------------------------------------------------
-- Feed: shared trees and shared branches, newest growth first.
-- security_invoker so the RLS above still applies.
-- ---------------------------------------------------------------------------
create or replace view public.feed_items
with (security_invoker = on) as
select
  'tree'::text            as item_kind,
  p.id                    as owner_id,
  null::uuid              as branch_id,
  p.display_name          as owner_name,
  null::text              as branch_title,
  p.tree_shared_at        as shared_at,
  coalesce((select max(b.last_grown_at) from public.branches b where b.user_id = p.id), p.tree_shared_at) as last_grown_at,
  (select count(*) from public.branches b where b.user_id = p.id)::integer           as branch_count,
  (select coalesce(sum(b.entry_count), 0) from public.branches b where b.user_id = p.id)::integer as entry_count
from public.profiles p
where p.tree_visibility = 'shared'
union all
select
  'branch'::text,
  b.user_id,
  b.id,
  p.display_name,
  b.title,
  b.shared_at,
  b.last_grown_at,
  1,
  b.entry_count
from public.branches b
join public.profiles p on p.id = b.user_id
where b.visibility = 'shared';

-- ---------------------------------------------------------------------------
-- Onboarding in one transaction: profile + starting branches + their first entry.
-- ---------------------------------------------------------------------------
create or replace function public.complete_onboarding(p_name text, p_choices text[], p_trying text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  choice text;
  bid uuid;
  t timestamptz := now();
  i integer := 0;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  insert into public.profiles (id, display_name, onboarded_at)
  values (uid, btrim(p_name), t)
  on conflict (id) do update set display_name = excluded.display_name, onboarded_at = t;

  foreach choice in array coalesce(p_choices, '{}') loop
    if char_length(btrim(choice)) > 0 then
      i := i + 1;
      insert into public.branches (user_id, title, origin, created_at)
      values (uid, btrim(choice), 'choice', t + make_interval(secs => i * 0.001))
      returning id into bid;
      insert into public.entries (branch_id, user_id, kind, name, created_at)
      values (bid, uid, 'note', btrim(choice), t + make_interval(secs => i * 0.001));
    end if;
  end loop;

  if char_length(btrim(coalesce(p_trying, ''))) > 0 then
    i := i + 1;
    insert into public.branches (user_id, title, origin, created_at)
    values (uid, btrim(p_trying), 'trying', t + make_interval(secs => i * 0.001))
    returning id into bid;
    insert into public.entries (branch_id, user_id, kind, name, created_at)
    values (bid, uid, 'note', btrim(p_trying), t + make_interval(secs => i * 0.001));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Storage: private bucket for entry photos, one folder per user.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('entry-photos', 'entry-photos', false, 10 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/heic', 'image/webp'])
on conflict (id) do nothing;

create policy entry_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'entry-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.photo_quota_ok(auth.uid())
);

create policy entry_photos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'entry-photos' and (storage.foldername(name))[1] = auth.uid()::text
);

-- Owner always; others only if the photo's entry is on a visible (shared) branch.
create policy entry_photos_select on storage.objects for select to authenticated using (
  bucket_id = 'entry-photos'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (
      select 1 from public.entries e
      where e.photo_path = storage.objects.name
        and public.branch_is_visible(e.branch_id)
    )
  )
);
