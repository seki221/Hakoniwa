\set ON_ERROR_STOP on
-- Run only against the isolated test database, never the hosted project.
do $$ begin if current_database() <> 'hakoniwa_test' then raise exception 'test requires hakoniwa_test'; end if; end $$;
insert into public.worlds(owner_id) values ('11111111-1111-1111-1111-111111111111');
insert into public.world_snapshots(world_id,tick,state) values (1,0,
'{"time":{"tick":0,"elapsedSeconds":0,"day":0,"hour":8,"minute":0,"speed":10},"weather":{},"creatures":[{"id":"creature_0","name":"old","position":{"x":0,"y":0,"z":0},"velocity":{"x":0,"y":0,"z":0},"hp":100,"stamina":100,"staminaProfile":{},"thirst":0,"hunger":100,"affiliation":"GREEN","state":"WANDERING","age":7,"lifeExpectancy":5000,"generation":1,"parentIds":["creature_42"],"sex":"FEMALE","traits":{"curiosity":0.5,"caution":0.5,"sociability":0.5}}]}'::jsonb);
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
set role authenticated;
do $$
declare old_state jsonb; migrated jsonb; next_state jsonb; changes jsonb; failed boolean;
begin
 select state into old_state from public.world_snapshots where world_id=1;
 migrated := public.begin_creature_history(1,0,old_state,43);
 if migrated->>'nextCreatureNumber' <> '43' then raise exception 'counter missing'; end if;
 if public.begin_creature_history(1,0,old_state,43) <> migrated then raise exception 'migration retry failed'; end if;
 select state into old_state from public.world_migration_backups where world_id=1;
 if old_state ? 'nextCreatureNumber' then raise exception 'backup was altered'; end if;
 failed := false;
 begin insert into public.world_snapshots(world_id,tick,state) values (1,1,migrated); exception when raise_exception then failed := true; end;
 if not failed then raise exception 'legacy writer was allowed'; end if;
 failed := false;
 begin delete from public.creatures where world_id=1; exception when raise_exception then failed := true; end;
 if not failed then raise exception 'direct history deletion was allowed'; end if;
 next_state := jsonb_set(jsonb_set(migrated,'{time,tick}','1'),'{time,elapsedSeconds}','1');
 next_state := jsonb_set(next_state,'{creatures}','[]');
 changes := '[{"kind":"death","simulationId":"creature_0","time":{"tick":1},"causes":["OLD_AGE","DEHYDRATION"]}]';
 perform public.save_world_history(1,0,next_state,changes);
 perform public.save_world_history(1,0,next_state,changes);
 failed := false;
 begin perform public.save_world_history(1,0,jsonb_set(next_state,'{weather}','{"x":1}'),changes); exception when raise_exception then failed := true; end;
 if not failed then raise exception 'different retry was accepted'; end if;
 failed := false;
 begin perform public.save_world_history(1,1,jsonb_set(next_state,'{time,tick}','2'),changes); exception when raise_exception then failed := true; end;
 if not failed then raise exception 'duplicate death accepted'; end if;
 if (select max(tick) from public.world_snapshots where world_id=1) <> 1 then raise exception 'failed transaction changed snapshot'; end if;
 perform set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
 failed := false;
 begin perform public.save_world_history(1,1,next_state,'[]'); exception when insufficient_privilege then failed := true; end;
 if not failed then raise exception 'other owner was allowed'; end if;
end $$;
reset role;
do $$
begin
 if (select death_causes from public.creatures where world_id=1 and simulation_id='creature_0') <> array['OLD_AGE','DEHYDRATION'] then raise exception 'death causes missing'; end if;
 if (select recorded_from from public.creatures where world_id=1 and simulation_id='creature_0') <> 'existing' then raise exception 'baseline missing'; end if;
 if (select legacy_parent_simulation_ids from public.creatures where world_id=1 and simulation_id='creature_0') <> array['creature_42'] then raise exception 'legacy parent missing'; end if;
end $$;
insert into public.worlds(owner_id) values ('11111111-1111-1111-1111-111111111111');
insert into public.world_snapshots(world_id,tick,state)
 select 2,0,state from public.world_migration_backups where world_id=1;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
set role authenticated;
do $$
declare source jsonb; migrated jsonb; child jsonb; next_state jsonb; changes jsonb; failed boolean;
begin
 select state into source from public.world_snapshots where world_id=2;
 migrated := public.begin_creature_history(2,0,source,43);
 child := jsonb_set(jsonb_set(jsonb_set(source->'creatures'->0,'{id}','"creature_43"'),'{name}','"child"'),'{parentIds}','["creature_0"]');
 next_state := jsonb_set(jsonb_set(jsonb_set(migrated,'{time,tick}','1'),'{nextCreatureNumber}','44'),'{creatures}',(migrated->'creatures') || jsonb_build_array(child));
 changes := jsonb_build_array(jsonb_build_object('kind','birth','record',jsonb_build_object('creature',child,'birthTime',next_state->'time')));
 failed := false;
 begin perform public.save_world_history(2,0,next_state,changes || '[{"kind":"death","simulationId":"missing","time":{"tick":1},"causes":["OLD_AGE"]}]'::jsonb);
 exception when raise_exception then failed := true; end;
 if not failed then raise exception 'invalid batch accepted'; end if;
 if (select max(tick) from public.world_snapshots where world_id=2) <> 0 then raise exception 'partial snapshot persisted'; end if;
 perform public.save_world_history(2,0,next_state,changes);
 perform public.save_world_history(2,0,next_state,changes);
end $$;
reset role;
do $$
begin
 if (select count(*) from public.creatures where world_id=2) <> 2 then raise exception 'birth duplicated or missing'; end if;
 if (select parent_simulation_ids from public.creatures where world_id=2 and simulation_id='creature_43') <> array['creature_0'] then raise exception 'parent missing'; end if;
end $$;
