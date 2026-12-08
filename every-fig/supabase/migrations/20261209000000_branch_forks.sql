-- Every Fig: paths that grow out of other paths (forks).
-- A branch grows from the trunk (parent_branch_id null) or from another of the same user's
-- branches, at one of that branch's entries (fork_entry_id; defaults to its latest entry).

alter table public.branches
  add column parent_branch_id uuid null references public.branches (id) on delete set null,
  add column fork_entry_id uuid null references public.entries (id) on delete set null;

create index branches_parent_idx on public.branches (parent_branch_id);

create or replace function public.branches_fork_check()
returns trigger language plpgsql as $$
declare
  cur uuid;
  hops int := 0;
begin
  if new.parent_branch_id is null then
    -- Grows from the trunk (also what happens when the parent path is deleted).
    new.fork_entry_id := null;
    return new;
  end if;
  if new.parent_branch_id = new.id then
    raise exception 'a path cannot grow from itself';
  end if;
  if not exists (select 1 from public.branches b where b.id = new.parent_branch_id and b.user_id = new.user_id) then
    raise exception 'a path can only grow from your own paths';
  end if;
  -- No loops: this branch must not be an ancestor of its new parent.
  cur := new.parent_branch_id;
  while cur is not null loop
    if cur = new.id then
      raise exception 'a path cannot grow from its own fork';
    end if;
    hops := hops + 1;
    if hops > 10000 then
      raise exception 'path ancestry too deep';
    end if;
    select b.parent_branch_id into cur from public.branches b where b.id = cur;
  end loop;
  if new.fork_entry_id is not null then
    if not exists (select 1 from public.entries e where e.id = new.fork_entry_id and e.branch_id = new.parent_branch_id) then
      raise exception 'the fork entry must be on the parent path';
    end if;
  elsif tg_op = 'INSERT' then
    -- Default: where the parent path is now (its latest entry).
    select e.id into new.fork_entry_id from public.entries e
      where e.branch_id = new.parent_branch_id
      order by e.created_at desc, e.id desc limit 1;
  end if;
  return new;
end $$;

create trigger branches_fork_check before insert or update of parent_branch_id, fork_entry_id, user_id on public.branches
  for each row execute function public.branches_fork_check();
