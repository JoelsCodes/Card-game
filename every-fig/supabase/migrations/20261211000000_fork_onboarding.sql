-- Every Fig: the trunk splits into main limbs (an oak or fig shape).
--
-- The first path splits the trunk into two main limbs, one each side (src/tree/placement.ts does
-- this for paths made in the app). Onboarding makes its first paths here in SQL, so it now grows
-- those two limbs too and places each starting path on one of them, by the same rules.

create or replace function public.complete_onboarding(p_name text, p_choices text[], p_trying text)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  t timestamptz := now();
  titles text[] := '{}';
  origins public.branch_origin[] := '{}';
  choice text;
  first_side smallint := case when random() < 0.5 then -1 else 1 end;
  limb_ids uuid[] := '{}';
  limb_sides smallint[] := '{}';
  limb_angles real[] := '{}';
  lid uuid;
  ang real;
  k integer;
  i integer;
  bid uuid;
  side smallint;
  inward boolean;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  insert into public.profiles (id, display_name, onboarded_at)
  values (uid, btrim(p_name), t)
  on conflict (id) do update set display_name = excluded.display_name, onboarded_at = t;

  foreach choice in array coalesce(p_choices, '{}') loop
    if char_length(btrim(choice)) > 0 then
      titles := titles || btrim(choice);
      origins := origins || 'choice'::public.branch_origin;
    end if;
  end loop;
  if char_length(btrim(coalesce(p_trying, ''))) > 0 then
    titles := titles || btrim(p_trying);
    origins := origins || 'trying'::public.branch_origin;
  end if;
  if coalesce(array_length(titles, 1), 0) = 0 then
    return;
  end if;

  -- The fork: two main limbs (if the tree has none yet), angled outward 54-66 degrees.
  if not exists (select 1 from public.limbs l where l.user_id = uid) then
    for k in 0..1 loop
      ang := 54 + random() * 12;
      insert into public.limbs (user_id, ordinal, side, angle, created_at)
      values (uid, k, case when k = 0 then first_side else -first_side end, ang, t)
      returning id into lid;
    end loop;
  end if;
  select array_agg(l.id order by l.ordinal), array_agg(l.side order by l.ordinal), array_agg(l.angle order by l.ordinal)
    into limb_ids, limb_sides, limb_angles
    from public.limbs l where l.user_id = uid and l.ordinal < 2;

  for i in 1..array_length(titles, 1) loop
    -- Alternate limbs, so both sides fill; about 30% grow up and inward to fill the middle.
    k := 1 + ((i - 1) % array_length(limb_ids, 1));
    inward := random() < 0.3;
    side := case when inward then -limb_sides[k] else limb_sides[k] end;
    ang := case when inward then 58 + random() * 18
                else least(76, greatest(18, limb_angles[k] - (-14 + random() * 40))) end;
    insert into public.branches (user_id, title, origin, limb_id, attach_t, side, angle, created_at)
    values (uid, titles[i], origins[i], limb_ids[k], 0.22 + random() * 0.78, side, ang,
            t + make_interval(secs => i * 0.001))
    returning id into bid;
    insert into public.entries (branch_id, user_id, kind, name, created_at)
    values (bid, uid, 'note', titles[i], t + make_interval(secs => i * 0.001));
  end loop;
end $$;
