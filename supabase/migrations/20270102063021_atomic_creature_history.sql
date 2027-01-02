-- Existing snapshots are only rewritten during an owner-initiated, atomic migration.
alter table public.worlds add column history_enabled boolean not null default false;
alter table public.world_snapshots add column history_changes jsonb;
alter table public.creatures
  add column recorded_from text check (recorded_from in ('existing', 'birth')),
  add column birth_time jsonb,
  add column death_time jsonb,
  add column death_causes text[],
  add column recorded_traits jsonb,
  add column legacy_parent_simulation_ids text[];
alter table public.creatures alter column behavior_state drop not null;

create table public.world_migration_backups (
  world_id bigint primary key references public.worlds(id) on delete cascade,
  snapshot_id bigint not null, tick bigint not null, state jsonb not null,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(state) = 'object')
);
alter table public.world_migration_backups enable row level security;
create policy world_migration_backups_select_own on public.world_migration_backups
  for select to authenticated using (exists (
    select 1 from public.worlds w where w.id = world_migration_backups.world_id and w.owner_id = (select auth.uid())
  ));
grant select on public.world_migration_backups to authenticated;

-- Legacy clients can continue using unmigrated worlds. Once migrated, only the
-- owner-checked functions below may modify the world, history or its snapshots.
create function public.guard_history_world() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.history_enabled and current_user in ('authenticated', 'anon') then
    raise exception 'HISTORY_CLIENT_TOO_OLD' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_history_world before update on public.worlds
for each row execute function public.guard_history_world();

create function public.guard_history_snapshot() returns trigger language plpgsql set search_path = '' as $$
declare v_world_id bigint; v_enabled boolean;
begin
  v_world_id := case when tg_op = 'DELETE' then old.world_id else new.world_id end;
  -- Lock even before migration, to serialize old writes against migration.
  select history_enabled into v_enabled from public.worlds where id = v_world_id for update;
  if v_enabled and current_user in ('authenticated', 'anon') then
    raise exception 'HISTORY_CLIENT_TOO_OLD' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger guard_history_snapshot before insert or update or delete on public.world_snapshots
for each row execute function public.guard_history_snapshot();

create function public.guard_history_creature() returns trigger language plpgsql set search_path = '' as $$
declare v_world_id bigint; v_enabled boolean;
begin
  v_world_id := case when tg_op = 'DELETE' then old.world_id else new.world_id end;
  select history_enabled into v_enabled from public.worlds where id = v_world_id for update;
  if v_enabled and current_user in ('authenticated', 'anon') then
    raise exception 'HISTORY_CLIENT_TOO_OLD' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger guard_history_creature before insert or update or delete on public.creatures
for each row execute function public.guard_history_creature();

-- A single common species row is a label for the current code-defined species.
insert into public.species_profiles (owner_id, model_key, name, maturity_seconds,
 minimum_lifespan_seconds, maximum_lifespan_seconds, maximum_population, mate_search_radius,
 pair_formation_chance_per_second, birth_proximity, birth_attempt_interval_seconds,
 birth_attempt_jitter_seconds, birth_chance_per_attempt, starvation_days, dehydration_days, extra_config)
values (null, 'normal_species', '一般生物', 720, 4320, 7200, 60, 6, 0.08, 8, 144, 72, 0.35, 100.0/36.0, 3,
 '{"source":"code","note":"種の振る舞いは現在コード側で定義。飢餓日数は移動なし・休息なし・代謝1の目安"}'::jsonb)
on conflict (owner_id, model_key) do nothing;

create function public.insert_history_creature(p_world_id bigint, p_creature jsonb, p_origin text, p_time jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_species bigint; v_parents text[]; v_state text;
begin
  select id into strict v_species from public.species_profiles where owner_id is null and model_key = 'normal_species';
  select coalesce(array_agg(value), '{}'::text[]) into v_parents from jsonb_array_elements_text(coalesce(p_creature->'parentIds', '[]'::jsonb));
  v_state := p_creature->>'state';
  if v_state not in ('WANDERING','HEADING_TO_WATER','DRINKING','HEADING_TO_FOOD','EATING','RESTING') then v_state := null; end if;
  insert into public.creatures (world_id, species_profile_id, simulation_id, name, position_x, position_y, position_z,
    velocity_x, velocity_y, velocity_z, hp, stamina, stamina_profile, thirst, hunger, affiliation, behavior_state,
    age, life_expectancy, generation, parent_simulation_ids, sex, recorded_from, birth_time, recorded_traits, legacy_parent_simulation_ids)
  values (p_world_id, v_species, p_creature->>'id', p_creature->>'name',
    (p_creature#>>'{position,x}')::float8, (p_creature#>>'{position,y}')::float8, (p_creature#>>'{position,z}')::float8,
    (p_creature#>>'{velocity,x}')::float8, (p_creature#>>'{velocity,y}')::float8, (p_creature#>>'{velocity,z}')::float8,
    (p_creature->>'hp')::float8, (p_creature->>'stamina')::float8, p_creature->'staminaProfile',
    (p_creature->>'thirst')::float8, (p_creature->>'hunger')::float8, p_creature->>'affiliation', v_state,
    (p_creature->>'age')::float8, (p_creature->>'lifeExpectancy')::float8, (p_creature->>'generation')::int,
    case when p_origin = 'birth' then v_parents else '{}'::text[] end, p_creature->>'sex', p_origin,
    p_time, p_creature->'traits', case when p_origin = 'existing' then v_parents else '{}'::text[] end);
end $$;
revoke all on function public.insert_history_creature(bigint,jsonb,text,jsonb) from public, anon, authenticated;

create function public.begin_creature_history(p_world_id bigint, p_tick bigint, p_state jsonb, p_next_number bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_world public.worlds%rowtype; v_snapshot public.world_snapshots%rowtype; v_item jsonb; v_max bigint;
begin
  select * into v_world from public.worlds where id = p_world_id and owner_id = (select auth.uid()) for update;
  if not found then raise exception 'WORLD_NOT_FOUND' using errcode = '42501'; end if;
  select * into v_snapshot from public.world_snapshots where world_id = p_world_id order by tick desc limit 1 for update;
  if v_world.history_enabled then
    if v_snapshot.tick = p_tick and v_snapshot.state - 'nextCreatureNumber' = p_state
      and (v_snapshot.state->>'nextCreatureNumber')::bigint = p_next_number then return v_snapshot.state; end if;
    raise exception 'HISTORY_CONFLICT' using errcode = 'P0001';
  end if;
  if not found or v_snapshot.tick <> p_tick or v_snapshot.state is distinct from p_state then
    raise exception 'HISTORY_CONFLICT' using errcode = 'P0001';
  end if;
  select coalesce(max((substring(id from '^creature_([0-9]+)$'))::bigint), -1) into v_max
  from (select c->>'id' as id from jsonb_array_elements(p_state->'creatures') c
        union all select p.value from jsonb_array_elements(p_state->'creatures') c
        cross join lateral jsonb_array_elements_text(coalesce(c->'parentIds','[]'::jsonb)) p) ids
  where id ~ '^creature_[0-9]+$';
  if p_next_number <= v_max or p_next_number < 0 or p_next_number > 9007199254740991 then
    raise exception 'INVALID_CREATURE_COUNTER' using errcode = 'P0001';
  end if;
  insert into public.world_migration_backups(world_id,snapshot_id,tick,state)
    values(p_world_id,v_snapshot.id,v_snapshot.tick,v_snapshot.state);
  for v_item in select value from jsonb_array_elements(p_state->'creatures') loop
    perform public.insert_history_creature(p_world_id,v_item,'existing',null);
  end loop;
  update public.world_snapshots set state = jsonb_set(state,'{nextCreatureNumber}',to_jsonb(p_next_number)), history_changes = '[]'::jsonb
    where id = v_snapshot.id returning state into p_state;
  update public.worlds set history_enabled = true where id = p_world_id;
  return p_state;
end $$;
revoke all on function public.begin_creature_history(bigint,bigint,jsonb,bigint) from public, anon;
grant execute on function public.begin_creature_history(bigint,bigint,jsonb,bigint) to authenticated;

create function public.save_world_history(p_world_id bigint, p_expected_tick bigint, p_state jsonb, p_changes jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_world public.worlds%rowtype; v_latest public.world_snapshots%rowtype; v_tick bigint; v_change jsonb; v_count integer;
  v_next bigint; v_previous_next bigint; v_birth_id text;
begin
  select * into v_world from public.worlds where id = p_world_id and owner_id = (select auth.uid()) for update;
  if not found then raise exception 'WORLD_NOT_FOUND' using errcode = '42501'; end if;
  if not v_world.history_enabled then raise exception 'HISTORY_NOT_ENABLED' using errcode = 'P0001'; end if;
  v_tick := (p_state#>>'{time,tick}')::bigint;
  select * into v_latest from public.world_snapshots where world_id = p_world_id order by tick desc limit 1 for update;
  if v_latest.tick = v_tick and v_latest.state = p_state and v_latest.history_changes = p_changes then return; end if;
  if v_latest.tick is distinct from p_expected_tick or v_tick <= p_expected_tick then
    raise exception 'HISTORY_CONFLICT' using errcode = 'P0001';
  end if;
  v_next := (p_state->>'nextCreatureNumber')::bigint;
  v_previous_next := (v_latest.state->>'nextCreatureNumber')::bigint;
  if v_next is null or v_previous_next is null or v_next < v_previous_next or v_next > 9007199254740991
    or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_typeof(p_state->'creatures') is distinct from 'array'
    then raise exception 'INVALID_HISTORY' using errcode = 'P0001'; end if;
  for v_change in select value from jsonb_array_elements(p_changes) loop
    if v_change->>'kind' = 'birth' then
      v_birth_id := v_change#>>'{record,creature,id}';
      if v_birth_id is null or v_birth_id !~ '^creature_[0-9]+$'
        or (substring(v_birth_id from '^creature_([0-9]+)$'))::bigint < v_previous_next
        or (substring(v_birth_id from '^creature_([0-9]+)$'))::bigint >= v_next
        or jsonb_typeof(v_change#>'{record,birthTime}') is distinct from 'object'
        then raise exception 'INVALID_BIRTH' using errcode = 'P0001'; end if;
      perform public.insert_history_creature(p_world_id, v_change#>'{record,creature}', 'birth', v_change#>'{record,birthTime}');
    elsif v_change->>'kind' = 'death' then
      if jsonb_typeof(v_change->'time') is distinct from 'object'
        or jsonb_typeof(v_change->'causes') is distinct from 'array'
        or jsonb_array_length(v_change->'causes') = 0
        or exists (select 1 from jsonb_array_elements_text(v_change->'causes') cause where cause not in ('OLD_AGE','STARVATION','DEHYDRATION'))
        then raise exception 'INVALID_DEATH' using errcode = 'P0001'; end if;
      update public.creatures set death_time = v_change->'time', death_causes = array(select jsonb_array_elements_text(v_change->'causes'))
      where world_id = p_world_id and simulation_id = v_change->>'simulationId' and death_time is null;
      get diagnostics v_count = row_count;
      if v_count <> 1 then raise exception 'INVALID_DEATH' using errcode = 'P0001'; end if;
    else raise exception 'INVALID_HISTORY' using errcode = 'P0001'; end if;
  end loop;
  -- Every currently living creature must have exactly one open lifetime, and vice versa.
  if (select count(distinct c->>'id') from jsonb_array_elements(p_state->'creatures') c) <> jsonb_array_length(p_state->'creatures')
    or exists (select 1 from jsonb_array_elements(p_state->'creatures') c where not exists
      (select 1 from public.creatures h where h.world_id=p_world_id and h.simulation_id=c->>'id' and h.death_time is null))
    or (select count(*) from public.creatures where world_id=p_world_id and death_time is null) <> jsonb_array_length(p_state->'creatures') then
    raise exception 'HISTORY_POPULATION_MISMATCH' using errcode = 'P0001';
  end if;
  insert into public.world_snapshots(world_id,tick,state,history_changes) values(p_world_id,v_tick,p_state,p_changes);
  update public.worlds set tick=v_tick, elapsed_seconds=(p_state#>>'{time,elapsedSeconds}')::float8,
    day=(p_state#>>'{time,day}')::int, hour=(p_state#>>'{time,hour}')::int, minute=(p_state#>>'{time,minute}')::int,
    time_speed=(p_state#>>'{time,speed}')::float8, weather=p_state->'weather', updated_at=now() where id=p_world_id;
  delete from public.world_snapshots where world_id=p_world_id and id in
    (select id from public.world_snapshots where world_id=p_world_id order by tick desc offset 5);
end $$;
revoke all on function public.save_world_history(bigint,bigint,jsonb,jsonb) from public, anon;
grant execute on function public.save_world_history(bigint,bigint,jsonb,jsonb) to authenticated;
