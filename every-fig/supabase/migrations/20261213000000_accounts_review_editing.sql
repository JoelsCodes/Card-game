-- Every Fig: what is needed before release.
-- - Terms of use: a user must accept them before sharing anything (stored on the profile).
-- - Moderators review reported posts: keep it, remove it, or remove it and ban the owner from sharing.
-- - Editing: rename a path, edit an entry's name and text, delete an entry or a whole path.
-- (Account deletion is the delete-account Edge Function: it removes the user's photos and auth user,
-- and everything else goes with the profile through on-delete-cascade.)

-- ---------------------------------------------------------------------------
-- Terms of use
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column terms_accepted_at timestamptz,
  add column terms_version text;

-- Accepting is the user's own act; done through this function so the time is the server's.
create or replace function public.accept_terms(p_version text)
returns void language sql security definer set search_path = public as $$
  update public.profiles set terms_accepted_at = now(), terms_version = p_version where id = auth.uid();
$$;

-- ---------------------------------------------------------------------------
-- Moderators and bans (both managed by the service role, e.g. in the dashboard)
-- ---------------------------------------------------------------------------
create table public.moderators (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);

create table public.banned_users (
  user_id   uuid primary key references public.profiles (id) on delete cascade,
  banned_by uuid references public.profiles (id) on delete set null,
  reason    text,
  banned_at timestamptz not null default now()
);

alter table public.moderators   enable row level security;
alter table public.banned_users enable row level security;
revoke all on public.moderators, public.banned_users from anon, authenticated;

create or replace function public.is_moderator()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.moderators where user_id = auth.uid());
$$;

-- Whether you may share: terms accepted and not banned.
create or replace function public.can_share()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and terms_accepted_at is not null)
     and not exists (select 1 from public.banned_users where user_id = auth.uid());
$$;

create or replace function public.posts_gate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- service role / migrations
  -- Dropping a photo (also what deleting that photo's entry does) is always allowed.
  if tg_op = 'UPDATE' and new.photo_entry_id is null then return new; end if;
  if exists (select 1 from public.banned_users where user_id = auth.uid()) then
    raise exception 'sharing is turned off for this account';
  end if;
  if not exists (select 1 from public.profiles where id = auth.uid() and terms_accepted_at is not null) then
    raise exception 'accept the terms of use before sharing';
  end if;
  return new;
end $$;

-- Named to run before posts_prepare (triggers fire in name order).
create trigger posts_gate before insert or update of photo_entry_id on public.posts
  for each row execute function public.posts_gate();

-- Existing sharers have not accepted the terms yet: their posts keep showing, but they must accept
-- before changing them. Nothing to backfill.

-- ---------------------------------------------------------------------------
-- Reports: a moderator's review resolves them; only open reports count toward hiding.
-- ---------------------------------------------------------------------------
alter table public.reports
  add column resolved_at timestamptz,
  add column resolved_by uuid references public.profiles (id) on delete set null;
alter table public.posts add column reviewed_at timestamptz;

create or replace function public.reports_count()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  select count(*) into n from public.reports where post_id = new.post_id and resolved_at is null;
  update public.posts
     set report_count = n,
         hidden = hidden or n >= public.report_hide_threshold()
   where id = new.post_id;
  return null;
end $$;

-- The review queue: posts with open reports, or hidden. Hidden first, then the most reported.
create or replace function public.mod_queue()
returns table (
  post_id uuid, kind public.post_kind, owner_id uuid, owner_name text, content jsonb, hidden boolean,
  open_reports integer, reasons text[], notes text[], first_reported_at timestamptz, owner_banned boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'moderators only'; end if;
  return query
    select p.id, p.kind, p.user_id, pr.display_name, coalesce(p.content, p.pending_content), p.hidden,
           count(r.id)::integer,
           array_remove(array_agg(distinct r.reason::text), null),
           array_remove(array_agg(r.note order by r.created_at), null),
           min(r.created_at),
           exists (select 1 from public.banned_users b where b.user_id = p.user_id)
    from public.posts p
    join public.profiles pr on pr.id = p.user_id
    left join public.reports r on r.post_id = p.id and r.resolved_at is null
    group by p.id, pr.display_name
    having count(r.id) > 0 or p.hidden
    order by p.hidden desc, count(r.id) desc, min(r.created_at);
end $$;

-- keep: the post is fine (unhide, close its reports). remove: delete the post.
-- ban: delete all the owner's posts and stop them sharing again.
create or replace function public.mod_resolve(p_post uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  owner uuid;
begin
  if not public.is_moderator() then raise exception 'moderators only'; end if;
  select user_id into owner from public.posts where id = p_post;
  if owner is null then raise exception 'that post no longer exists'; end if;
  if p_action = 'keep' then
    update public.reports set resolved_at = now(), resolved_by = auth.uid()
     where post_id = p_post and resolved_at is null;
    update public.posts set hidden = false, report_count = 0, reviewed_at = now() where id = p_post;
  elsif p_action = 'remove' then
    delete from public.posts where id = p_post;
  elsif p_action = 'ban' then
    if owner = auth.uid() then raise exception 'you cannot ban yourself'; end if;
    insert into public.banned_users (user_id, banned_by, reason) values (owner, auth.uid(), p_reason)
      on conflict (user_id) do nothing;
    delete from public.posts where user_id = owner;
  else
    raise exception 'unknown action %', p_action;
  end if;
end $$;

-- Moderators can see the photo of a post they review.
create or replace function public.photo_in_review(p_path text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_moderator() and exists (
    select 1 from public.posts p
    where p.content ->> 'photoPath' = p_path or p.pending_content ->> 'photoPath' = p_path
  );
$$;

drop policy entry_photos_select on storage.objects;
create policy entry_photos_select on storage.objects for select to authenticated using (
  bucket_id = 'entry-photos'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.photo_is_shared(name)
    or public.photo_in_review(name)
  )
);

revoke execute on function public.mod_queue() from public, anon;
revoke execute on function public.mod_resolve(uuid, text, text) from public, anon;
revoke execute on function public.accept_terms(text) from public, anon;
grant execute on function public.mod_queue(), public.mod_resolve(uuid, text, text), public.accept_terms(text),
  public.is_moderator(), public.can_share() to authenticated;

-- ---------------------------------------------------------------------------
-- Editing your tree
-- ---------------------------------------------------------------------------
-- A path keeps at least one entry (delete the path instead). Sub-paths that forked off a deleted
-- entry move to the entry before it (or after it), so they stay where they were along the path.
create or replace function public.entries_before_delete()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  other uuid;
begin
  -- Deleting the whole path or the whole account takes its entries with it.
  if not exists (select 1 from public.branches where id = old.branch_id)
     or not exists (select 1 from public.profiles where id = old.user_id) then
    return old;
  end if;
  select id into other from public.entries
   where branch_id = old.branch_id and id <> old.id
   order by (created_at <= old.created_at) desc, abs(extract(epoch from created_at - old.created_at))
   limit 1;
  if other is null then
    raise exception 'a path keeps at least one entry: delete the path instead';
  end if;
  update public.branches set fork_entry_id = other where fork_entry_id = old.id;
  return old;
end $$;

create trigger entries_before_delete before delete on public.entries
  for each row execute function public.entries_before_delete();

-- Delete a path and every sub-path growing from it. Returns the photo paths that were on them,
-- for the app to remove from storage (storage objects are deleted through the Storage API).
create or replace function public.delete_branch(p_branch uuid)
returns text[] language plpgsql security invoker set search_path = public as $$
declare
  ids uuid[];
  photos text[];
begin
  with recursive tree as (
    select id from public.branches where id = p_branch and user_id = auth.uid()
    union all
    select b.id from public.branches b join tree t on b.parent_branch_id = t.id
  )
  select array_agg(id) into ids from tree;
  if ids is null then raise exception 'that path could not be found'; end if;
  select coalesce(array_agg(photo_path), '{}') into photos
    from public.entries where branch_id = any (ids) and photo_path is not null;
  delete from public.branches where id = any (ids);
  return photos;
end $$;

revoke execute on function public.delete_branch(uuid) from public, anon;
grant execute on function public.delete_branch(uuid) to authenticated;
