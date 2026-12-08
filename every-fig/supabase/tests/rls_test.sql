-- RLS and behaviour checks. Every check raises an exception on failure.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Two users: Ana and Ben.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u, false);
  execute 'set role authenticated';
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'FAILED: %', what; end if;
  raise notice 'ok   %', what;
end $$;
set client_min_messages = notice;

-- Ana onboards.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.complete_onboarding('Ana', array['Poet', ' Editor ', ''], 'Learning shorthand');
select pg_temp.check((select count(*) from branches) = 3, 'onboarding: 2 choices + 1 trying = 3 branches (blank skipped)');
select pg_temp.check((select count(*) from entries) = 3, 'onboarding: each branch starts with one entry');
select pg_temp.check((select entry_count from branches where title = 'Editor') = 1, 'entry_count trigger + titles trimmed');
select pg_temp.check((select origin from branches where title = 'Learning shorthand') = 'trying', 'trying branch is marked');
select pg_temp.check((select bool_and(segment_variant between 1 and 6 and segment_scale between 0.85 and 1.15) from entries), 'segment look picked in range');

-- An entry needs a name; a photo entry needs a photo.
do $$ begin
  begin
    insert into entries (branch_id, user_id, kind, name) select id, auth.uid(), 'note', '   ' from branches limit 1;
    raise exception 'FAILED: blank name accepted';
  exception when check_violation then raise notice 'ok   entries must have a name';
  end;
  begin
    insert into entries (branch_id, user_id, kind, name) select id, auth.uid(), 'photo', 'Pic' from branches limit 1;
    raise exception 'FAILED: photo without photo_path accepted';
  exception when check_violation then raise notice 'ok   photo entries need a photo';
  end;
end $$;

-- Ben onboards and cannot see Ana's private tree.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.complete_onboarding('Ben', array['Chef'], 'Running');
select pg_temp.check((select count(*) from branches) = 2, 'Ben sees only his own branches');
select pg_temp.check((select count(*) from profiles) = 1, 'Ben cannot see Ana''s private profile');
select pg_temp.check((select count(*) from feed_items) = 0, 'feed is empty while everything is private');

-- Ben cannot write to Ana's branch.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ declare ana_branch uuid; begin
  reset role;
  select id into ana_branch from branches where title = 'Poet';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  set role authenticated;
  begin
    insert into entries (branch_id, user_id, kind, name) values (ana_branch, auth.uid(), 'note', 'sneaky');
    raise exception 'FAILED: Ben wrote to Ana''s branch';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   cannot add to someone else''s branch (%)', sqlerrm;
  end;
end $$;

-- Ana shares one branch.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update branches set visibility = 'shared' where title = 'Poet';
select pg_temp.check((select shared_at is not null from branches where title = 'Poet'), 'shared_at stamped');

reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from branches where user_id <> auth.uid()) = 1, 'Ben sees exactly Ana''s shared branch');
select pg_temp.check((select count(*) from entries where user_id <> auth.uid()) = 1, 'Ben sees that branch''s entries only');
select pg_temp.check((select display_name from profiles where id <> auth.uid()) = 'Ana', 'Ana''s name is visible next to her shared branch');
select pg_temp.check((select count(*) from feed_items where item_kind = 'branch') = 1, 'shared branch is in the feed');
update branches set title = 'hacked' where title = 'Poet';
select pg_temp.check((select title from branches where user_id <> auth.uid()) = 'Poet', 'Ben cannot edit Ana''s shared branch');

-- Ana shares her whole tree.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update profiles set tree_visibility = 'shared';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from branches where user_id <> auth.uid()) = 3, 'shared tree shows all of Ana''s branches');
select pg_temp.check((select count(*) from feed_items where item_kind = 'tree') = 1, 'shared tree is in the feed');

-- Follows.
insert into follows (follower_id, followee_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from follows) = 1, 'Ben follows Ana');
do $$ begin
  begin
    insert into follows (follower_id, followee_id) values ('00000000-0000-0000-0000-00000000000a', auth.uid());
    raise exception 'FAILED: followed on someone else''s behalf';
  exception when insufficient_privilege then raise notice 'ok   cannot create a follow for someone else';
  end;
end $$;

-- Photo storage: own folder only; quota is unlimited until set.
insert into storage.objects (bucket_id, name, metadata) values ('entry-photos', auth.uid() || '/p1.jpg', '{"size": 1000}');
select pg_temp.check(true, 'upload to own folder allowed');
do $$ begin
  begin
    insert into storage.objects (bucket_id, name, metadata) values ('entry-photos', '00000000-0000-0000-0000-00000000000a/x.jpg', '{"size": 1}');
    raise exception 'FAILED: uploaded into someone else''s folder';
  exception when insufficient_privilege then raise notice 'ok   cannot upload into another user''s folder';
  end;
end $$;
reset role;
insert into photo_limits (user_id, max_photos) values ('00000000-0000-0000-0000-00000000000b', 1);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  begin
    insert into storage.objects (bucket_id, name, metadata) values ('entry-photos', auth.uid() || '/p2.jpg', '{"size": 1000}');
    raise exception 'FAILED: quota not enforced';
  exception when insufficient_privilege then raise notice 'ok   photo quota is enforced once a limit is set';
  end;
end $$;
select pg_temp.check((select count(*) from storage.objects) = 1, 'Ben sees his own photo only');

-- Ana's photo on her shared tree is visible to Ben; a private one would not be.
reset role;
insert into storage.objects (bucket_id, name, metadata) values ('entry-photos', '00000000-0000-0000-0000-00000000000a/e1.jpg', '{"size": 5}');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into entries (branch_id, user_id, kind, name, photo_path)
  select id, auth.uid(), 'photo', 'Reading night', '00000000-0000-0000-0000-00000000000a/e1.jpg' from branches where title = 'Poet';
update profiles set tree_visibility = 'private';
update branches set visibility = 'private';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from storage.objects where name like '00000000-0000-0000-0000-00000000000a/%') = 0, 'private photo hidden from others');
reset role;
update branches set visibility = 'shared' where title = 'Poet';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from storage.objects where name like '00000000-0000-0000-0000-00000000000a/%') = 1, 'photo on a shared branch is visible');
select pg_temp.check((select count(*) from profiles where id <> auth.uid()) = 1, 'Ana visible again via shared branch');
select pg_temp.check((select count(*) from feed_items) = 1, 'feed lists only what is shared now');
-- Forks: a path can grow out of another of your own paths.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into branches (user_id, title, origin, parent_branch_id)
  select auth.uid(), 'Poetry readings', 'path', id from branches where title = 'Poet';
select pg_temp.check(
  (select f.fork_entry_id = (select e.id from entries e where e.branch_id = p.id order by e.created_at desc, e.id desc limit 1)
     from branches f join branches p on p.id = f.parent_branch_id where f.title = 'Poetry readings'),
  'a fork defaults to the parent path''s latest entry');
do $$ begin
  begin
    update branches set parent_branch_id = (select id from branches where title = 'Poetry readings') where title = 'Poet';
    raise exception 'FAILED: fork loop allowed';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   a path cannot grow from its own fork';
  end;
  begin
    update branches set fork_entry_id = (select e.id from entries e join branches b on b.id = e.branch_id where b.title <> 'Poet' limit 1)
      where title = 'Poetry readings';
    raise exception 'FAILED: fork entry from another path allowed';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   the fork entry must be on the parent path';
  end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  begin
    insert into branches (user_id, title, origin, parent_branch_id)
      values (auth.uid(), 'Borrowed', 'path', (select id from branches where title = 'Poet'));
    raise exception 'FAILED: forked from someone else''s path';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   you cannot grow a path from someone else''s path (even a shared one)';
  end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from branches where title = 'Poet';
select pg_temp.check(
  (select parent_branch_id is null and fork_entry_id is null from branches where title = 'Poetry readings'),
  'when a parent path is deleted, its forks grow from the trunk');
-- Limbs and stored placement.
select pg_temp.check(
  (select count(*) = 2 and count(distinct side) = 2 and bool_and(angle between 54 and 66) from limbs where ordinal < 2),
  'onboarding splits the trunk into two main limbs, one each way');
select pg_temp.check(
  (select bool_and(side in (-1, 1) and angle between 18 and 76 and attach_t between 0.22 and 1 and limb_id is not null)
     from branches where parent_branch_id is null and title <> 'Poetry readings'),
  'paths made by onboarding grow from those limbs, with a stored side, angle and attach point');
select pg_temp.check(
  (select count(distinct limb_id) = 2 from branches where parent_branch_id is null and title <> 'Poetry readings'),
  'onboarding paths are spread over both main limbs');
insert into limbs (user_id, ordinal, side, angle) values (auth.uid(), 2, 1, 40);
insert into branches (user_id, title, origin, limb_id, attach_t, angle)
  select auth.uid(), 'Pottery', 'path', id, 0.5, 35 from limbs where ordinal = 2;
select pg_temp.check((select side from branches where title = 'Pottery') = 1, 'a path on a limb grows toward the limb''s side');
insert into branches (user_id, title, origin, parent_branch_id, limb_id)
  select auth.uid(), 'Raku', 'path', b.id, b.limb_id from branches b where b.title = 'Pottery';
select pg_temp.check(
  (select limb_id is null and attach_t is null and side = 1 and angle is not null from branches where title = 'Raku'),
  'a sub-path forks off its parent: no limb of its own, the parent''s side');
do $$ begin
  begin
    update branches set angle = 10 where title = 'Pottery';
    raise exception 'FAILED: placement changed';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   a path''s placement is fixed once created';
  end;
end $$;
select set_config('t.ana_limb', (select id::text from limbs where ordinal = 0), false);
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from limbs where user_id <> auth.uid()) = 0, 'someone else''s limbs are hidden while their tree is private');
do $$ begin
  begin
    insert into limbs (user_id, ordinal, side, angle) values ('00000000-0000-0000-0000-00000000000a', 5, 1, 40);
    raise exception 'FAILED: limb for another user';
  exception when insufficient_privilege then raise notice 'ok   you cannot grow limbs on someone else''s tree';
  end;
  begin
    insert into branches (user_id, title, origin, limb_id)
      values (auth.uid(), 'Squatter', 'path', current_setting('t.ana_limb')::uuid);
    raise exception 'FAILED: path on someone else''s limb';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   a path can only grow from your own limbs';
  end;
end $$;
reset role;
update profiles set tree_visibility = 'shared' where id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from limbs where user_id <> auth.uid()) = 3, 'limbs show with a shared tree');
\warn all RLS checks passed
