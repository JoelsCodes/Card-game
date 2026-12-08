-- Every Fig: main limbs, and each path's stored placement.
--
-- The trunk grows a main limb on its own about every 8-10 paths (the app decides when, see
-- src/tree/placement.ts). Limbs are structure only: no entries, no title. Every own path sprouts
-- from a limb (or the trunk, before there are limbs); a sub-path forks off its parent path.
-- Placement is chosen once when a path is created and stored, so the tree is drawn the same way
-- every time and a time lapse replays it exactly.

create table public.limbs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  ordinal    int not null check (ordinal >= 0),
  side       smallint not null check (side in (-1, 1)),
  angle      real not null check (angle between 0 and 90),
  seed       int not null default floor(random() * 2147483647)::int,
  created_at timestamptz not null default now(),
  unique (user_id, ordinal)
);

alter table public.branches
  add column limb_id  uuid null references public.limbs (id) on delete set null,
  add column attach_t real null check (attach_t between 0 and 1),
  add column side     smallint null check (side in (-1, 1)),
  add column angle    real null check (angle between -90 and 135);

create index branches_limb_idx on public.branches (limb_id);

-- Validate placement and fill in what the client left out (e.g. paths made by complete_onboarding).
create or replace function public.branches_place()
returns trigger language plpgsql as $$
declare
  limb_side smallint;
begin
  if new.parent_branch_id is not null then
    -- A sub-path forks off its parent: no limb, the parent's side, an offset angle.
    new.limb_id := null;
    new.attach_t := null;
    if new.side is null then
      select coalesce(b.side, 1) into new.side from public.branches b where b.id = new.parent_branch_id;
    end if;
    if new.angle is null then
      new.angle := (case when random() < 0.25 then -1 else 1 end) * (26 + random() * 26);
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.parent_branch_id is not null then
    -- Its parent path was deleted: it becomes a path of its own off the trunk.
    new.angle := 18 + random() * 52;
  end if;
  if new.limb_id is not null then
    select l.side into limb_side from public.limbs l where l.id = new.limb_id and l.user_id = new.user_id;
    if not found then
      raise exception 'a path can only grow from your own limbs';
    end if;
    new.side := coalesce(new.side, limb_side);
    new.attach_t := coalesce(new.attach_t, 0.3 + random() * 0.7);
  else
    new.attach_t := coalesce(new.attach_t, random());
    if new.side is null then
      -- The lighter side of the trunk, so the young tree stays balanced.
      select case when count(*) filter (where b.side = -1) <= count(*) filter (where b.side = 1) then -1 else 1 end
        into new.side
        from public.branches b
        where b.user_id = new.user_id and b.parent_branch_id is null and b.limb_id is null and b.id <> new.id;
    end if;
  end if;
  new.angle := coalesce(new.angle, 18 + random() * 52);
  return new;
end $$;

-- Runs after branches_fork_check (alphabetical), which has already validated the parent.
create trigger branches_place before insert or update of parent_branch_id, limb_id, user_id on public.branches
  for each row execute function public.branches_place();

-- Placement is set once: it cannot be changed afterwards (the time lapse depends on it).
create or replace function public.branches_placement_frozen()
returns trigger language plpgsql as $$
begin
  if (new.attach_t, new.side, new.angle) is distinct from (old.attach_t, old.side, old.angle)
     and new.parent_branch_id is not distinct from old.parent_branch_id
     and new.limb_id is not distinct from old.limb_id then
    raise exception 'a path''s placement is set when it is created';
  end if;
  return new;
end $$;

create trigger branches_placement_frozen before update of attach_t, side, angle on public.branches
  for each row execute function public.branches_placement_frozen();

alter table public.limbs enable row level security;
-- Visible with the tree, or with any shared path that sprouts from it.
create policy limbs_select on public.limbs for select using (
  user_id = auth.uid()
  or public.tree_is_shared(user_id)
  or exists (select 1 from public.branches b where b.limb_id = limbs.id and b.visibility = 'shared')
);
create policy limbs_insert on public.limbs for insert with check (user_id = auth.uid());
create policy limbs_delete on public.limbs for delete using (user_id = auth.uid());
-- No updates: a limb's shape is fixed once grown.

grant select, insert, delete on public.limbs to authenticated;
