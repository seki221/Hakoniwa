-- DRAFT ONLY: incomplete; do not apply to any database.
-- Lifetime fields are additive: existing creature rows and snapshots remain intact.
alter table public.creatures
  add column recorded_from text,
  add column birth_time jsonb,
  add column death_time jsonb,
  add column death_causes text[],
  add column recorded_traits jsonb,
  add column legacy_parent_simulation_ids text[];

alter table public.creatures
  add constraint creatures_recorded_from_check check (recorded_from is null or recorded_from in ('existing', 'birth')),
  add constraint creatures_birth_time_check check (birth_time is null or jsonb_typeof(birth_time) = 'object'),
  add constraint creatures_death_time_check check (death_time is null or jsonb_typeof(death_time) = 'object'),
  add constraint creatures_recorded_traits_check check (recorded_traits is null or jsonb_typeof(recorded_traits) = 'object');

-- Backups are separate from ordinary snapshot retention and are owner-readable.
create table public.world_migration_backups (
  world_id bigint primary key references public.worlds(id) on delete cascade,
  snapshot_id bigint not null,
  tick bigint not null,
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  created_at timestamptz not null default now()
);
alter table public.world_migration_backups enable row level security;
create policy world_migration_backups_select_own on public.world_migration_backups
  for select to authenticated using (exists (
    select 1 from public.worlds where worlds.id = world_id and worlds.owner_id = (select auth.uid())
  ));
grant select on public.world_migration_backups to authenticated;
