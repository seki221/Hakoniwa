-- Disposable local database only. Never point this fixture at a hosted project.
do $$ begin
  if current_database() <> 'hakoniwa_test' then raise exception 'fixture requires hakoniwa_test'; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.worlds (id bigint generated always as identity primary key, owner_id uuid not null, name text default 'Hakoniwa', tick bigint default 0, elapsed_seconds float8 default 0, day integer default 0, hour smallint default 8, minute smallint default 0, time_speed float8 default 10, weather jsonb default '{}', created_at timestamptz default now(), updated_at timestamptz default now());
create table public.world_snapshots (id bigint generated always as identity primary key, world_id bigint references public.worlds(id), tick bigint not null, state jsonb not null, created_at timestamptz default now(), unique(world_id,tick));
create table public.species_profiles (id bigint generated always as identity primary key, owner_id uuid, model_key text not null, name text not null, maturity_seconds float8 not null, minimum_lifespan_seconds float8 not null, maximum_lifespan_seconds float8 not null, maximum_population int not null, mate_search_radius float8 not null, pair_formation_chance_per_second float8 not null, birth_proximity float8 not null, birth_attempt_interval_seconds float8 not null, birth_attempt_jitter_seconds float8 not null, birth_chance_per_attempt float8 not null, starvation_days float8 not null, dehydration_days float8 not null, extra_config jsonb not null default '{}', unique(owner_id,model_key));
create table public.creatures (id bigint generated always as identity primary key, world_id bigint references public.worlds(id), species_profile_id bigint references public.species_profiles(id), simulation_id text not null, name text not null, position_x float8 not null, position_y float8 not null, position_z float8 not null, velocity_x float8 default 0 not null, velocity_y float8 default 0 not null, velocity_z float8 default 0 not null, hp float8 default 100 not null, stamina float8 default 100 not null, stamina_profile jsonb default '{}' not null, thirst float8 default 0 not null, hunger float8 default 100 not null, affiliation text default 'GREEN' not null, behavior_state text default 'WANDERING' not null, age float8 default 0 not null, life_expectancy float8 not null, generation int default 0 not null, parent_simulation_ids text[] default '{}' not null, sex text not null, unique(world_id, simulation_id));
grant usage on schema public,auth to authenticated,anon;
grant select,insert,update,delete on public.worlds,public.world_snapshots,public.creatures,public.species_profiles to authenticated;
grant usage,select on all sequences in schema public to authenticated;
alter table public.worlds enable row level security;
create policy own_world on public.worlds to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter table public.world_snapshots enable row level security;
create policy own_snapshot on public.world_snapshots to authenticated using (exists(select 1 from public.worlds w where w.id=world_id and w.owner_id=(select auth.uid()))) with check (exists(select 1 from public.worlds w where w.id=world_id and w.owner_id=(select auth.uid())));
