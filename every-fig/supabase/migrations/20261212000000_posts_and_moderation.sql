-- Every Fig: sharing is posts, checked before anyone sees them.
--
-- - A post is a user's whole tree or one of their branches. There are no standalone photo or
--   text posts.
-- - A post shows only names: the owner's name, the branch name and entry titles (for a tree,
--   its branch names). Journal text, notes and captions (entries.body) are never shared.
-- - A post may include one photo, and only one already attached to an entry on that branch (for
--   a tree post, on that tree). The app picks the newest such photo by default.
-- - What a post shows is a snapshot (post_snapshot). Every change (a new entry, a rename, a new
--   photo) makes a new snapshot that waits in pending_content until automatic moderation
--   (supabase/functions/moderate) passes it; the feed only ever shows the last passed snapshot
--   (content). Nothing is shown before its first check passes.
-- - Every post can be reported; enough reports hide it until someone reviews it. Anyone can
--   block another user: neither then sees the other's posts.
-- - Others can no longer read anyone's branches, entries, limbs or photos directly: only
--   through the feed, and only what the post's snapshot holds.

-- ---------------------------------------------------------------------------
-- Lock down direct reads to the owner.
-- ---------------------------------------------------------------------------
drop view if exists public.feed_items;

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select using (id = auth.uid());

drop policy branches_select on public.branches;
create policy branches_select on public.branches for select using (user_id = auth.uid());

drop policy entries_select on public.entries;
create policy entries_select on public.entries for select using (user_id = auth.uid());

drop policy limbs_select on public.limbs;
create policy limbs_select on public.limbs for select using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Posts
-- ---------------------------------------------------------------------------
create type public.post_kind as enum ('tree', 'branch');
create type public.post_check as enum ('pending', 'approved', 'rejected');
create type public.report_reason as enum ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'other');

create table public.posts (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind            public.post_kind not null,
  branch_id       uuid references public.branches (id) on delete cascade,
  -- The one photo, from an entry on that branch (or tree). Null = no photo.
  photo_entry_id  uuid references public.entries (id) on delete set null,
  -- What the feed shows: the last snapshot that passed moderation (null until one has).
  content         jsonb,
  -- The newest snapshot, waiting for moderation (null when content is current).
  pending_content jsonb,
  check_status    public.post_check not null default 'pending',
  checked_at      timestamptz,
  approved_at     timestamptz,
  -- Hidden after reports, until a moderator reviews it (service role only).
  hidden          boolean not null default false,
  report_count    integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint post_branch_matches_kind check ((kind = 'branch') = (branch_id is not null))
);
create unique index posts_one_tree_idx on public.posts (user_id) where kind = 'tree';
create unique index posts_one_branch_idx on public.posts (branch_id) where kind = 'branch';
create index posts_pending_idx on public.posts (updated_at) where check_status = 'pending';
create index posts_feed_idx on public.posts (approved_at desc) where content is not null and not hidden;

create trigger posts_touch before update on public.posts
  for each row execute function public.touch_updated_at();

-- The snapshot a post would show now: names only, plus the chosen photo's path.
create or replace function public.post_snapshot(p_user uuid, p_kind public.post_kind, p_branch uuid, p_photo uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when p_kind = 'branch' then
    jsonb_build_object(
      'kind', 'branch',
      'ownerName', pr.display_name,
      'title', b.title,
      'entryCount', (select count(*) from public.entries e where e.branch_id = b.id),
      'entries', coalesce((
        select jsonb_agg(jsonb_build_object('name', e.name, 'createdAt', e.created_at) order by e.created_at, e.id)
        from public.entries e where e.branch_id = b.id), '[]'::jsonb),
      'photoPath', (select e.photo_path from public.entries e
                    where e.id = p_photo and e.branch_id = b.id and e.photo_path is not null))
  else
    jsonb_build_object(
      'kind', 'tree',
      'ownerName', pr.display_name,
      'branchCount', (select count(*) from public.branches x where x.user_id = p_user),
      'entryCount', (select count(*) from public.entries x where x.user_id = p_user),
      'photoPath', (select e.photo_path from public.entries e
                    where e.id = p_photo and e.user_id = p_user and e.photo_path is not null),
      -- Enough to draw the tree (placement and segment looks) and its branch names; no entry text.
      'tree', jsonb_build_object(
        'limbs', coalesce((select jsonb_agg(jsonb_build_object(
            'id', l.id, 'userId', l.user_id, 'ordinal', l.ordinal, 'side', l.side, 'angle', l.angle,
            'seed', l.seed, 'createdAt', l.created_at) order by l.ordinal)
          from public.limbs l where l.user_id = p_user), '[]'::jsonb),
        'branches', coalesce((select jsonb_agg(jsonb_build_object(
            'id', x.id, 'userId', x.user_id, 'title', x.title, 'origin', x.origin,
            'parentBranchId', x.parent_branch_id, 'forkEntryId', x.fork_entry_id, 'limbId', x.limb_id,
            'attachT', x.attach_t, 'side', x.side, 'angle', x.angle, 'layoutSeed', x.layout_seed,
            'visibility', 'private', 'entryCount', x.entry_count, 'lastGrownAt', x.last_grown_at,
            'createdAt', x.created_at) order by x.created_at, x.id)
          from public.branches x where x.user_id = p_user), '[]'::jsonb),
        'segments', coalesce((select jsonb_agg(jsonb_build_object(
            'id', e.id, 'branchId', e.branch_id, 'kind', 'note', 'segmentVariant', e.segment_variant,
            'segmentScale', e.segment_scale, 'segmentAngle', e.segment_angle, 'createdAt', e.created_at)
            order by e.created_at, e.id)
          from public.entries e where e.user_id = p_user), '[]'::jsonb)))
  end
  from public.profiles pr
  left join public.branches b on b.id = p_branch and b.user_id = p_user
  where pr.id = p_user;
$$;

-- On insert or photo change: validate the photo, take a fresh snapshot, and queue it for a check.
create or replace function public.posts_prepare()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := coalesce(new.user_id, auth.uid());
    if new.user_id is distinct from auth.uid() and auth.uid() is not null then
      raise exception 'you can only share your own tree and branches';
    end if;
    if new.kind = 'branch' and not exists (select 1 from public.branches b where b.id = new.branch_id and b.user_id = new.user_id) then
      raise exception 'you can only share your own branches';
    end if;
  end if;
  if new.photo_entry_id is not null and not exists (
    select 1 from public.entries e
    where e.id = new.photo_entry_id and e.user_id = new.user_id and e.photo_path is not null
      and (new.kind = 'tree' or e.branch_id = new.branch_id)
  ) then
    raise exception 'a post''s photo must be one already on that branch';
  end if;
  new.pending_content := public.post_snapshot(new.user_id, new.kind, new.branch_id, new.photo_entry_id);
  if new.pending_content is not distinct from new.content then
    new.pending_content := null;
    new.check_status := 'approved';
  else
    new.check_status := 'pending';
  end if;
  return new;
end $$;

create trigger posts_prepare before insert or update of photo_entry_id on public.posts
  for each row execute function public.posts_prepare();

-- When the tree or branch behind a post changes, its snapshot is taken again and re-checked.
-- (The feed keeps showing the last passed snapshot meanwhile.)
create or replace function public.posts_refresh(p_user uuid, p_branch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.posts;
  snap jsonb;
begin
  for p in select * from public.posts
           where user_id = p_user and (kind = 'tree' or p_branch is null or branch_id = p_branch) loop
    snap := public.post_snapshot(p.user_id, p.kind, p.branch_id, p.photo_entry_id);
    if snap is null then continue; end if;
    if snap is not distinct from p.content then
      update public.posts set pending_content = null, check_status = 'approved' where id = p.id;
    elsif snap is distinct from p.pending_content then
      update public.posts set pending_content = snap, check_status = 'pending' where id = p.id;
    end if;
  end loop;
end $$;

create or replace function public.posts_refresh_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  r := coalesce(new, old);
  if tg_table_name = 'entries' then
    perform public.posts_refresh(r.user_id, r.branch_id);
  elsif tg_table_name = 'branches' then
    perform public.posts_refresh(r.user_id, r.id);
  elsif tg_table_name = 'limbs' then
    perform public.posts_refresh(r.user_id, null);
  elsif tg_table_name = 'profiles' then
    perform public.posts_refresh(r.id, null);
  end if;
  return null;
end $$;

create trigger entries_posts_refresh after insert or delete or update of name, photo_path on public.entries
  for each row execute function public.posts_refresh_trigger();
create trigger branches_posts_refresh after insert or delete or update of title on public.branches
  for each row execute function public.posts_refresh_trigger();
create trigger limbs_posts_refresh after insert or delete on public.limbs
  for each row execute function public.posts_refresh_trigger();
create trigger profiles_posts_refresh after update of display_name on public.profiles
  for each row execute function public.posts_refresh_trigger();

-- Keep the old visibility flags in step (the app reads sharing from posts).
create or replace function public.posts_sync_visibility()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.posts := coalesce(new, old);
  v public.visibility := case when tg_op = 'DELETE' then 'private' else 'shared' end;
begin
  if r.kind = 'tree' then
    update public.profiles set tree_visibility = v where id = r.user_id and tree_visibility <> v;
  else
    update public.branches set visibility = v where id = r.branch_id and visibility <> v;
  end if;
  return null;
end $$;

create trigger posts_sync_visibility after insert or delete on public.posts
  for each row execute function public.posts_sync_visibility();

-- Moderation applies its verdict (service role only). It only lands if the snapshot it checked
-- is still the one waiting, so a change made during the check is checked again.
create or replace function public.moderation_apply(p_post uuid, p_checked jsonb, p_ok boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_ok then
    update public.posts
       set content = pending_content, pending_content = null, check_status = 'approved',
           checked_at = now(), approved_at = now()
     where id = p_post and pending_content is not distinct from p_checked and pending_content is not null;
  else
    update public.posts
       set check_status = 'rejected', checked_at = now()
     where id = p_post and pending_content is not distinct from p_checked;
  end if;
  return found;
end $$;

-- ---------------------------------------------------------------------------
-- Blocks and reports
-- ---------------------------------------------------------------------------
create table public.blocks (
  blocker_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on public.blocks (blocked_id);

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts (id) on delete cascade,
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reason      public.report_reason not null,
  note        text check (note is null or char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  unique (post_id, reporter_id)
);

-- Neither of two users sees the other's posts once either has blocked the other.
create or replace function public.blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks
                 where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

-- A post the viewer may see in the feed.
create or replace function public.post_is_visible(p_post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts p
    where p.id = p_post and p.content is not null and not p.hidden
      and (p.user_id = auth.uid() or not public.blocked_between(auth.uid(), p.user_id))
  );
$$;

-- Reports: on someone else's visible post. Enough of them hide it until it is reviewed.
create or replace function public.reports_count()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.posts
     set report_count = report_count + 1,
         hidden = hidden or report_count + 1 >= public.report_hide_threshold()
   where id = new.post_id;
  return null;
end $$;

create or replace function public.report_hide_threshold()
returns integer language sql immutable as $$ select 3 $$;

create trigger reports_count after insert on public.reports
  for each row execute function public.reports_count();

-- ---------------------------------------------------------------------------
-- The feed: approved, unhidden posts, newest growth first; never from someone you blocked or
-- who blocked you, and never one you reported.
-- ---------------------------------------------------------------------------
create or replace function public.feed_posts(p_before timestamptz default null, p_limit integer default 20)
returns table (id uuid, kind public.post_kind, owner_id uuid, content jsonb, approved_at timestamptz, mine boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.kind, p.user_id, p.content, p.approved_at, p.user_id = auth.uid()
  from public.posts p
  where auth.uid() is not null
    and p.content is not null and not p.hidden
    and (p_before is null or p.approved_at < p_before)
    and (p.user_id = auth.uid() or not public.blocked_between(auth.uid(), p.user_id))
    and not exists (select 1 from public.reports r where r.post_id = p.id and r.reporter_id = auth.uid())
  order by p.approved_at desc, p.id
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- The people you blocked, by the name they share under.
create or replace function public.my_blocks()
returns table (user_id uuid, display_name text, blocked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.blocked_id, pr.display_name, b.created_at
  from public.blocks b join public.profiles pr on pr.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

-- Photos: the owner, or anyone the feed shows a post with that photo to.
create or replace function public.photo_is_shared(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.posts p
    where p.content ->> 'photoPath' = p_path and public.post_is_visible(p.id)
  );
$$;

drop policy entry_photos_select on storage.objects;
create policy entry_photos_select on storage.objects for select to authenticated using (
  bucket_id = 'entry-photos'
  and ((storage.foldername(name))[1] = auth.uid()::text or public.photo_is_shared(name))
);

-- ---------------------------------------------------------------------------
-- Row level security and privileges
-- ---------------------------------------------------------------------------
alter table public.posts   enable row level security;
alter table public.blocks  enable row level security;
alter table public.reports enable row level security;

-- Your own posts (with their check status); others' only through feed_posts().
create policy posts_select on public.posts for select using (user_id = auth.uid());
create policy posts_insert on public.posts for insert with check (user_id = auth.uid());
create policy posts_update on public.posts for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy posts_delete on public.posts for delete using (user_id = auth.uid());
-- Users choose only what to share and which photo; snapshots and verdicts are the server's.
revoke all on public.posts from anon, authenticated;
grant select, delete on public.posts to authenticated;
grant insert (kind, branch_id, photo_entry_id) on public.posts to authenticated;
grant update (photo_entry_id) on public.posts to authenticated;

create policy blocks_select on public.blocks for select using (blocker_id = auth.uid());
create policy blocks_insert on public.blocks for insert with check (blocker_id = auth.uid());
create policy blocks_delete on public.blocks for delete using (blocker_id = auth.uid());
revoke all on public.blocks from anon, authenticated;
grant select, delete on public.blocks to authenticated;
grant insert (blocked_id) on public.blocks to authenticated;

create policy reports_select on public.reports for select using (reporter_id = auth.uid());
create policy reports_insert on public.reports for insert with check (
  reporter_id = auth.uid()
  and public.post_is_visible(post_id)
  and not exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid())
);
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;
grant insert (post_id, reason, note) on public.reports to authenticated;

revoke execute on function public.moderation_apply(uuid, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.posts_refresh(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.post_snapshot(uuid, public.post_kind, uuid, uuid) from public, anon, authenticated;
grant execute on function public.moderation_apply(uuid, jsonb, boolean) to service_role;

-- Existing shares become posts, waiting for their first check (no photo until the owner picks one).
insert into public.posts (user_id, kind)
  select id, 'tree' from public.profiles where tree_visibility = 'shared';
insert into public.posts (user_id, kind, branch_id)
  select user_id, 'branch', id from public.branches where visibility = 'shared';
