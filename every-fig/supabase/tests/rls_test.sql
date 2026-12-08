-- RLS and behaviour checks. Every check raises an exception on failure.
\set ON_ERROR_STOP on
set client_min_messages = warning;

-- Two users: Ana and Ben.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
-- Moderation (supabase/functions/moderate) runs as the service role; here it is simulated.
create or replace function pg_temp.moderate(ok boolean) returns void language plpgsql as $$
declare p record;
begin
  for p in select id, pending_content from public.posts where check_status = 'pending' loop
    perform public.moderation_apply(p.id, p.pending_content, ok);
  end loop;
end $$;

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
select pg_temp.check((select count(*) from feed_posts()) = 0, 'feed is empty while nothing is shared');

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

-- Ana shares one branch: a post, which waits for its check before anyone sees it.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update entries set body = 'my secret journal' where name = 'Poet';
insert into posts (kind, branch_id) select 'branch', id from branches where title = 'Poet';
select pg_temp.check((select check_status = 'pending' and content is null and pending_content ->> 'title' = 'Poet' from posts),
  'a new post waits for its check');
select pg_temp.check((select visibility = 'shared' from branches where title = 'Poet'), 'the branch is marked shared');
select pg_temp.check(position('secret' in (select pending_content::text from posts)) = 0, 'journal text and notes are never in a post');
do $$ begin
  begin
    update posts set content = pending_content;
    raise exception 'FAILED: owner approved her own post';
  exception when insufficient_privilege then raise notice 'ok   only moderation can pass a post';
  end;
  begin
    perform public.moderation_apply((select id from posts limit 1), null, true);
    raise exception 'FAILED: user ran moderation';
  exception when insufficient_privilege then raise notice 'ok   users cannot run the moderation verdict';
  end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from feed_posts()) = 0, 'an unchecked post is not in the feed');
reset role;
select pg_temp.moderate(true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from feed_posts()) = 1, 'once it passes, it is in the feed');
select pg_temp.check((select content ->> 'title' = 'Poet' and content ->> 'ownerName' = 'Ana'
                        and content -> 'entries' -> 0 ->> 'name' = 'Poet' from feed_posts()),
  'the post shows the branch name, entry titles and owner');
select pg_temp.check(position('secret' in (select content::text from feed_posts())) = 0, 'no journal text in the feed');
select pg_temp.check((select count(*) from branches where user_id <> auth.uid()) = 0, 'Ben cannot read Ana''s branches directly');
select pg_temp.check((select count(*) from entries where user_id <> auth.uid()) = 0, 'nor her entries (journal text stays private)');
select pg_temp.check((select count(*) from profiles where id <> auth.uid()) = 0, 'nor her profile');
select pg_temp.check((select count(*) from posts where user_id <> auth.uid()) = 0, 'nor her posts table rows');
do $$ declare ana_branch uuid; begin
  reset role;
  select id into ana_branch from branches where title = 'Editor';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  set role authenticated;
  begin
    insert into posts (kind, branch_id) values ('branch', ana_branch);
    raise exception 'FAILED: Ben posted Ana''s branch';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   you can only share your own branches';
  end;
end $$;

-- Ana shares her whole tree.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into posts (kind) values ('tree');
reset role;
select pg_temp.moderate(true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select jsonb_array_length(content -> 'tree' -> 'branches') = 3 and (content ->> 'branchCount')::int = 3
                        from feed_posts() where kind = 'tree'),
  'a tree post carries the tree (to draw it) and its branch names');
select pg_temp.check(position('secret' in (select content::text from feed_posts() where kind = 'tree')) = 0, 'and no entry text');

-- A change is checked again; the feed keeps the last passed version meanwhile.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into entries (branch_id, user_id, kind, name, body)
  select id, auth.uid(), 'journal', 'First reading', 'nervous, private thoughts' from branches where title = 'Poet';
select pg_temp.check((select bool_and(check_status = 'pending') from posts), 'a new entry sends the posts back for a check');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select jsonb_array_length(content -> 'entries') = 1 from feed_posts() where kind = 'branch'),
  'until it passes, the feed shows the version that passed');
reset role;
select pg_temp.moderate(true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select content -> 'entries' -> 1 ->> 'name' = 'First reading' from feed_posts() where kind = 'branch'),
  'then the new entry title shows');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update branches set title = 'Something nasty' where title = 'Poet';
reset role;
select pg_temp.moderate(false);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select check_status = 'rejected' from posts where kind = 'branch'), 'a change that fails the check is held back');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select content ->> 'title' = 'Poet' from feed_posts() where kind = 'branch'), 'and never reaches the feed');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update branches set title = 'Poet' where title = 'Something nasty';
select pg_temp.check((select bool_and(check_status = 'approved') from posts), 'changing it back to what passed needs no new check');

-- Follows.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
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

-- A post's photo: only one already on that branch, and only seen once the post passes.
reset role;
insert into storage.objects (bucket_id, name, metadata) values ('entry-photos', '00000000-0000-0000-0000-00000000000a/e1.jpg', '{"size": 5}');
insert into storage.objects (bucket_id, name, metadata) values ('entry-photos', '00000000-0000-0000-0000-00000000000a/e2.jpg', '{"size": 5}');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into entries (branch_id, user_id, kind, name, photo_path)
  select id, auth.uid(), 'photo', 'Reading night', '00000000-0000-0000-0000-00000000000a/e1.jpg' from branches where title = 'Poet';
insert into entries (branch_id, user_id, kind, name, photo_path)
  select id, auth.uid(), 'photo', 'Desk', '00000000-0000-0000-0000-00000000000a/e2.jpg' from branches where title = 'Editor';
do $$ begin
  begin
    update posts set photo_entry_id = (select id from entries where name = 'Desk') where kind = 'branch';
    raise exception 'FAILED: photo from another branch';
  exception when raise_exception then
    if sqlerrm like 'FAILED%' then raise; end if;
    raise notice 'ok   a branch post''s photo must be on that branch';
  end;
end $$;
update posts set photo_entry_id = (select id from entries where name = 'Reading night') where kind = 'branch';
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select count(*) from storage.objects where name like '00000000-0000-0000-0000-00000000000a/%') = 0, 'a photo is hidden until its post passes');
reset role;
select pg_temp.moderate(true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.check((select array_agg(name) from storage.objects where name like '00000000-0000-0000-0000-00000000000a/%')
                       = array['00000000-0000-0000-0000-00000000000a/e1.jpg'], 'then that one photo shows, and no other');
select pg_temp.check((select content ->> 'photoPath' from feed_posts() where kind = 'branch') = '00000000-0000-0000-0000-00000000000a/e1.jpg', 'the post names its photo');

-- Report and block.
do $$ begin
  begin
    insert into reports (post_id, reason) select id, 'spam' from posts where user_id = auth.uid();
    insert into reports (post_id, reason) values ('00000000-0000-0000-0000-0000000000ff', 'spam');
    raise exception 'FAILED: reported an unseen post';
  exception when insufficient_privilege or foreign_key_violation then raise notice 'ok   you can only report a post you can see';
  end;
end $$;
insert into reports (post_id, reason) select id, 'harassment' from feed_posts() where kind = 'tree';
select pg_temp.check((select count(*) from feed_posts()) = 1, 'a post you reported leaves your feed');
reset role;
select pg_temp.check((select report_count = 1 and not hidden from posts where kind = 'tree' and user_id = '00000000-0000-0000-0000-00000000000a'), 'the report is counted');
update posts set report_count = 2 where kind = 'branch' and user_id = '00000000-0000-0000-0000-00000000000a';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into reports (post_id, reason) select id, 'hate' from feed_posts() where kind = 'branch';
reset role;
select pg_temp.check((select hidden from posts where kind = 'branch' and user_id = '00000000-0000-0000-0000-00000000000a'), 'three reports hide a post until it is reviewed');
update posts set hidden = false, report_count = 0;
delete from reports;
-- Ben shares his tree; then Ben blocks Ana: neither sees the other's posts.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into posts (kind) values ('tree');
reset role;
select pg_temp.moderate(true);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from feed_posts() where not mine) = 1, 'Ana sees Ben''s tree');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into blocks (blocked_id) values ('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from feed_posts() where not mine) = 0, 'Ben no longer sees Ana''s posts');
select pg_temp.check((select count(*) from storage.objects where name like '00000000-0000-0000-0000-00000000000a/%') = 0, 'nor her photo');
select pg_temp.check((select display_name from my_blocks()) = 'Ana', 'Ben''s block list names Ana');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from feed_posts() where not mine) = 0, 'and Ana no longer sees Ben''s');
do $$ begin
  begin
    delete from blocks;
    insert into blocks (blocker_id, blocked_id) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a');
    raise exception 'FAILED: blocked on someone else''s behalf';
  exception when insufficient_privilege then raise notice 'ok   blocks are your own';
  end;
end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
delete from blocks;
select pg_temp.check((select count(*) from feed_posts() where not mine) = 2, 'unblocking brings them back');
-- Stopping sharing removes the post.
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
delete from posts;
select pg_temp.check((select tree_visibility = 'private' from profiles), 'stop sharing: the tree is private again');
select pg_temp.check((select count(*) from feed_posts()) = 2, 'and its post leaves the feed');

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
select set_config('t.ana_poet', (select id::text from branches where title = 'Poet'), false);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  begin
    insert into branches (user_id, title, origin, parent_branch_id)
      values (auth.uid(), 'Borrowed', 'path', current_setting('t.ana_poet')::uuid);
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
select pg_temp.check((select count(*) from limbs where user_id <> auth.uid()) = 0, 'someone else''s limbs are hidden');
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
select pg_temp.check((select count(*) from limbs where user_id <> auth.uid()) = 0, 'others'' limbs are never read directly (a tree post carries what it needs)');
\warn all RLS checks passed
