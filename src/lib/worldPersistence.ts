import * as THREE from 'three';
import type { User } from '@supabase/supabase-js';
import type { WorldState } from '../types/world';
import { TERRAIN_SIZE } from '../simulation/systems/environment';
import { MEAL_DURATION_SECONDS } from '../simulation/systems/foodSeeking';
import { MAX_TREES, SHELTER_CAPACITY, TREE_CANOPY_RADIUS } from '../simulation/systems/rainShelter';
import { MAX_REST_AREAS, REST_AREA_RADIUS } from '../simulation/systems/restAreas';
import { LEGACY_FIELD_LIMIT } from '../simulation/systems/space';
import { supabase } from './supabase';
import { WorldSaveConflict } from './errors';
import { prepareCreatureHistory, type CreatureHistoryChange } from '../simulation/creatureHistory';

const SNAPSHOTS_TO_KEEP = 5;

const withWorldLock = <T>(name: string, action: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request(`hakoniwa:${name}`, action)
    : action();

type StoredVector3 = {
  x: number;
  y: number;
  z: number;
};

type StoredWorldState = Omit<
  WorldState,
  'creatures' | 'grassBlades' | 'plantFoods' | 'waterBasins'
> & {
  creatures: Array<
    Omit<WorldState['creatures'][number], 'position' | 'velocity' | 'wanderDirection'> & {
      position: StoredVector3;
      velocity: StoredVector3;
      wanderDirection: StoredVector3;
    }
  >;
  grassBlades: Array<
    Omit<WorldState['grassBlades'][number], 'position' | 'normal'> & {
      position: StoredVector3;
      normal: StoredVector3;
    }
  >;
  plantFoods: Array<
    Omit<WorldState['plantFoods'][number], 'position'> & {
      position: StoredVector3;
    }
  >;
  waterBasins: Array<
    Omit<WorldState['waterBasins'][number], 'position'> & {
      position: StoredVector3;
    }
  >;
};

export type LoadedWorld = {
  worldId: number;
  world: WorldState;
};

function historyError(error: { message?: string; code?: string }): never {
  if (error.message?.includes('HISTORY_CONFLICT') || error.message?.includes('HISTORY_CLIENT_TOO_OLD')) {
    throw new WorldSaveConflict();
  }
  throw error;
}

async function enableCreatureHistory(worldId: number, stored: StoredWorldState, enabled = false): Promise<WorldState> {
  if (!supabase) throw new Error('Supabaseの接続情報が設定されていません。');
  const original = deserializeWorld(stored);
  if (enabled) {
    if (original.nextCreatureNumber === undefined) throw new Error('個体記録に必要な番号が保存データにありません。');
    return original;
  }
  if (original.nextCreatureNumber !== undefined) throw new Error('個体記録の状態と保存データが一致しません。');
  const prepared = prepareCreatureHistory(original);
  const { data, error } = await supabase.rpc('begin_creature_history', {
    p_world_id: worldId, p_tick: original.time.tick, p_state: stored,
    p_next_number: prepared.world.nextCreatureNumber,
  });
  if (error) historyError(error);
  if (!isStoredWorld(data)) throw new Error('引き継ぎ後の箱庭の形式が不正です。保存データを確認してください。');
  return deserializeWorld(data);
}

const toStoredVector = (vector: THREE.Vector3): StoredVector3 => ({
  x: vector.x,
  y: vector.y,
  z: vector.z,
});

const fromStoredVector = (vector: StoredVector3): THREE.Vector3 =>
  new THREE.Vector3(vector.x, vector.y, vector.z);

const serializeWorld = (world: WorldState): StoredWorldState => ({
  ...world,
  creatures: world.creatures.map((creature) => ({
    ...creature,
    position: toStoredVector(creature.position),
    velocity: toStoredVector(creature.velocity),
    wanderDirection: toStoredVector(creature.wanderDirection),
  })),
  grassBlades: world.grassBlades.map((blade) => ({
    ...blade,
    position: toStoredVector(blade.position),
    normal: toStoredVector(blade.normal),
  })),
  plantFoods: world.plantFoods.map((food) => ({
    ...food,
    position: toStoredVector(food.position),
  })),
  waterBasins: world.waterBasins.map((basin) => ({
    ...basin,
    position: toStoredVector(basin.position),
  })),
});

const isUnit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1;
const nonnegative = (n: number) => Number.isFinite(n) && n >= 0;
const materialKinds = ['BRANCH', 'WOOD', 'STONE'];
const stockKinds = ['FOOD', ...materialKinds];

const isStoredWorld = (value: unknown): value is StoredWorldState => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<StoredWorldState>;
  return Array.isArray(candidate.creatures)
    && (candidate.nextCreatureNumber === undefined || (Number.isSafeInteger(candidate.nextCreatureNumber) && candidate.nextCreatureNumber >= 0))
    && (candidate.fieldLimit === undefined || (
      Number.isFinite(candidate.fieldLimit) && candidate.fieldLimit > 0 && candidate.fieldLimit <= TERRAIN_SIZE / 2
    ))
    && (candidate.soilMoisture === undefined || isUnit(candidate.soilMoisture))
    && (candidate.growthSeconds === undefined || nonnegative(candidate.growthSeconds))
    && (candidate.resources === undefined || (Array.isArray(candidate.resources)
      && candidate.resources.every((item) => item && typeof item.id === 'string' && materialKinds.includes(item.kind)
        && Number.isFinite(item.x) && Number.isFinite(item.z))
      && new Set(candidate.resources.map((item) => item.id)).size === candidate.resources.length))
    && (candidate.restAreas === undefined || areStoredRestAreas(candidate.restAreas, candidate.fieldLimit ?? LEGACY_FIELD_LIMIT))
    && (candidate.trees === undefined || (
      Array.isArray(candidate.trees) && candidate.trees.length <= MAX_TREES
      && new Set(candidate.trees.map((tree) => tree?.id)).size === candidate.trees.length
      && candidate.trees.every((tree) => tree && typeof tree.id === 'string'
        && Number.isFinite(tree.x) && Number.isFinite(tree.z)
        && Math.max(Math.abs(tree.x), Math.abs(tree.z)) + TREE_CANOPY_RADIUS <= (candidate.fieldLimit ?? LEGACY_FIELD_LIMIT))
    ))
    && Array.isArray(candidate.grassBlades)
    && Array.isArray(candidate.plantFoods)
    && Array.isArray(candidate.waterBasins)
    && Array.isArray(candidate.waterSources)
    && candidate.time !== undefined && candidate.time !== null
    && Number.isFinite(candidate.time?.tick)
    && Number.isFinite(candidate.time?.elapsedSeconds)
    && Number.isFinite(candidate.time?.speed)
    && Number.isInteger(candidate.time?.tick) && candidate.time.tick >= 0
    && candidate.time.elapsedSeconds >= 0 && candidate.time.speed > 0
    && [candidate.time.day, candidate.time.hour, candidate.time.minute].every(Number.isFinite)
    && (candidate.populationTotals === undefined || (
      candidate.populationTotals !== null
      && [candidate.populationTotals.births, candidate.populationTotals.deaths, candidate.populationTotals.startedDay]
        .every((count) => Number.isSafeInteger(count) && count >= 0)
      && candidate.populationTotals.startedDay <= candidate.time.day
    ))
    && candidate.creatures.every((creature) => creature &&
      [creature.age, creature.lifeExpectancy, creature.hunger, creature.thirst, creature.stamina].every(Number.isFinite)
      && [creature.knownTreeIds, creature.knownHomeIds, creature.knownFoodIds].every((list) =>
        list === undefined || (Array.isArray(list) && list.every((id) => typeof id === 'string')))
      && (creature.traits === undefined || (creature.traits &&
        [creature.traits.caution, creature.traits.curiosity, creature.traits.sociability].every(isUnit)))
      && (creature.cargo === undefined || stockKinds.includes(creature.cargo))
      && [creature.homeRestSeconds, creature.lastMoveAge].every((n) => n === undefined || nonnegative(n))
      && [creature.movingToHomeId, creature.followingParentId, creature.targetResourceId]
        .every((id) => id === undefined || typeof id === 'string')
      && (creature.avoidTarget === undefined || (creature.avoidTarget && typeof creature.avoidTarget.id === 'string'
        && nonnegative(creature.avoidTarget.remaining)))
      && (creature.navigation === undefined || (creature.navigation && typeof creature.navigation.targetId === 'string'
        && [creature.navigation.bestDistance, creature.navigation.stalledSeconds].every(nonnegative)))
      && (creature.familiarWaterSourceId == null || typeof creature.familiarWaterSourceId === 'string')
      && (creature.rainShelter === undefined || (
        creature.rainShelter !== null && typeof creature.rainShelter.treeId === 'string'
        && Number.isInteger(creature.rainShelter.slot)
        && creature.rainShelter.slot >= 0 && creature.rainShelter.slot < SHELTER_CAPACITY
      ))
      && (creature.mealTimeRemaining === undefined || (
        Number.isFinite(creature.mealTimeRemaining)
        && creature.mealTimeRemaining >= 0 && creature.mealTimeRemaining <= MEAL_DURATION_SECONDS
      ))
      && (creature.knownWaterSources === undefined || (
        Array.isArray(creature.knownWaterSources)
        && creature.knownWaterSources.every((entry) => entry && typeof entry.sourceId === 'string'
          && (entry.learnedBy === 'DISCOVERED' || entry.learnedBy === 'SHARED'))
      ))
      && creature.staminaProfile
      && ['maxStamina', 'forcedRestRatio', 'restedRatio', 'daytimeDistanceCost', 'daytimeSpeedCost', 'nightRecoveryRate', 'restRecoveryRate']
        .every((key) => Number.isFinite(creature.staminaProfile[key as keyof typeof creature.staminaProfile]))
      && [creature.position, creature.velocity, creature.wanderDirection].every(isStoredVector))
    && candidate.grassBlades.every((blade) => blade && isStoredVector(blade.position) && isStoredVector(blade.normal))
    && candidate.plantFoods.every((food) => food && isStoredVector(food.position))
    && candidate.waterBasins.every((basin) => basin && isStoredVector(basin.position)
      && Array.isArray(basin.size) && basin.size.length === 2 && basin.size.every(Number.isFinite))
    && candidate.waterSources.every((source) => source && typeof source.basinId === 'string'
      && [source.amount, source.capacity].every(Number.isFinite))
    && candidate.weather !== undefined && candidate.weather !== null
    && ['SUNNY', 'CLOUDY', 'RAIN', 'SNOW', 'FOG'].includes(candidate.weather.condition)
    && [candidate.weather.remainingMinutes, candidate.weather.precipitation, candidate.weather.temperature, candidate.weather.humidity].every(Number.isFinite);
};

function areStoredRestAreas(value: unknown, fieldLimit: number): boolean {
  if (!Array.isArray(value) || value.length > MAX_REST_AREAS) return false;
  const ids = new Set<string>();
  return value.every((area) => {
    if (!area || typeof area.id !== 'string' || !/^(rest_area|camp)_[0-3]$/.test(area.id) || ids.has(area.id)
      || !Number.isFinite(area.x) || !Number.isFinite(area.z)
      || Math.max(Math.abs(area.x), Math.abs(area.z)) + REST_AREA_RADIUS > fieldLimit) return false;

    if (area.stock !== undefined && (!area.stock || !stockKinds.every((kind) =>
      Number.isSafeInteger(area.stock[kind]) && area.stock[kind] >= 0))) return false;
    if (area.roof !== undefined && (!area.roof || !Number.isFinite(area.roof.x) || !Number.isFinite(area.roof.z)
      || Math.max(Math.abs(area.roof.x), Math.abs(area.roof.z)) + TREE_CANOPY_RADIUS > fieldLimit)) return false;
    if (area.buildProgress !== undefined && !isUnit(area.buildProgress)) return false;
    if (area.shelterShortage !== undefined && !nonnegative(area.shelterShortage)) return false;
    ids.add(area.id);
    return true;
  });
}

function isStoredVector(value: unknown): value is StoredVector3 {
  if (!value || typeof value !== 'object') return false;
  const vector = value as StoredVector3;
  return [vector.x, vector.y, vector.z].every(Number.isFinite);
}

// JSONB changes object key order. Compare canonical JSON, not insertion order.
const canonicalJson = (value: unknown): string => JSON.stringify(value, (_, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
    : item);

const deserializeWorld = (stored: StoredWorldState): WorldState => ({
  ...stored,
  creatures: stored.creatures.map((creature) => ({
    ...creature,
    position: fromStoredVector(creature.position),
    velocity: fromStoredVector(creature.velocity),
    wanderDirection: fromStoredVector(creature.wanderDirection),
  })),
  grassBlades: stored.grassBlades.map((blade) => ({
    ...blade,
    position: fromStoredVector(blade.position),
    normal: fromStoredVector(blade.normal),
  })),
  plantFoods: stored.plantFoods.map((food) => ({
    ...food,
    position: fromStoredVector(food.position),
  })),
  waterBasins: stored.waterBasins.map((basin) => ({
    ...basin,
    position: fromStoredVector(basin.position),
  })),
});

// Save requests must not share mutable objects with the running simulation.
export const cloneWorldForSave = (world: WorldState): WorldState =>
  deserializeWorld(structuredClone(serializeWorld(world)));

const insertSnapshot = async (
  worldId: number,
  world: WorldState,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabaseの接続情報が設定されていません。');
  }

  const state = serializeWorld(world);
  const { data, error } = await supabase.from('world_snapshots').upsert({
    world_id: worldId,
    tick: world.time.tick,
    state,
  }, { onConflict: 'world_id,tick', ignoreDuplicates: true }).select('id').maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) {
    const { data: existing, error: readError } = await supabase.from('world_snapshots')
      .select('state').eq('world_id', worldId).eq('tick', world.time.tick).maybeSingle();
    if (readError) throw readError;
    if (!existing || canonicalJson(existing.state) !== canonicalJson(state)) throw new WorldSaveConflict();
  }
};

const loadOrCreateWorldInternal = async (
  user: User,
  createInitialWorld: () => WorldState,
): Promise<LoadedWorld> => {
  if (!supabase) {
    throw new Error('Supabaseの接続情報が設定されていません。');
  }

  const { data: existingWorld, error: worldError } = await supabase
    .from('worlds')
    .select('id,history_enabled')
    .eq('owner_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (worldError) {
    throw worldError;
  }

  let worldId = existingWorld?.id as number | undefined;

  if (!worldId) {
    const initialWorld = createInitialWorld();
    const { data: createdWorld, error: createError } = await supabase
      .from('worlds')
      .insert({
        owner_id: user.id,
        name: 'Hakoniwa',
        tick: initialWorld.time.tick,
        elapsed_seconds: initialWorld.time.elapsedSeconds,
        day: initialWorld.time.day,
        hour: initialWorld.time.hour,
        minute: initialWorld.time.minute,
        time_speed: initialWorld.time.speed,
        weather: initialWorld.weather,
      })
      .select('id')
      .single();

    if (createError) {
      throw createError;
    }

    worldId = createdWorld.id as number;
    await insertSnapshot(worldId, initialWorld);
    return { worldId, world: await enableCreatureHistory(worldId, serializeWorld(initialWorld)) };
  }

  const { data: snapshot, error: snapshotError } = await supabase
    .from('world_snapshots')
    .select('state')
    .eq('world_id', worldId)
    .order('tick', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (snapshotError) {
    throw snapshotError;
  }

  if (snapshot) {
    if (!isStoredWorld(snapshot.state)) throw new Error('保存された箱庭の形式が不正です。データを保護するため初期化せず読み込みを停止しました。');
    return { worldId, world: await enableCreatureHistory(worldId, snapshot.state, existingWorld?.history_enabled === true) };
  }

  const initialWorld = createInitialWorld();
  await insertSnapshot(worldId, initialWorld);
  return { worldId, world: await enableCreatureHistory(worldId, serializeWorld(initialWorld)) };
};

const pendingLoads = new Map<string, Promise<LoadedWorld>>();

export const loadOrCreateWorld = (
  user: User,
  createInitialWorld: () => WorldState,
): Promise<LoadedWorld> => {
  const existingLoad = pendingLoads.get(user.id);
  if (existingLoad) {
    return existingLoad;
  }

  const load = withWorldLock(`load:${user.id}`, () => loadOrCreateWorldInternal(user, createInitialWorld)).finally(() => {
    pendingLoads.delete(user.id);
  });
  pendingLoads.set(user.id, load);
  return load;
};

const saveWorldInternal = async (
  worldId: number,
  world: WorldState,
): Promise<void> => {
  if (!supabase) {
    throw new Error('Supabaseの接続情報が設定されていません。');
  }

  const { data: latest, error: latestError } = await supabase.from('world_snapshots')
    .select('tick').eq('world_id', worldId).order('tick', { ascending: false }).limit(1).maybeSingle();
  if (latestError) throw latestError;
  if (latest && latest.tick > world.time.tick) throw new WorldSaveConflict();

  // Store the recoverable state before updating the summary. No UPDATE policy is
  // needed for snapshots: an exact retry is ignored, different contents conflict.
  await insertSnapshot(worldId, world);

  const { data: updatedWorld, error: updateError } = await supabase
    .from('worlds')
    .update({
      tick: world.time.tick,
      elapsed_seconds: world.time.elapsedSeconds,
      day: world.time.day,
      hour: world.time.hour,
      minute: world.time.minute,
      time_speed: world.time.speed,
      weather: world.weather,
      updated_at: new Date().toISOString(),
    })
    .eq('id', worldId)
    .lte('tick', world.time.tick)
    .select('id')
    .maybeSingle();

  if (updateError) {
    throw updateError;
  }
  if (!updatedWorld) throw new WorldSaveConflict();

  const { data: oldSnapshots, error: listError } = await supabase
    .from('world_snapshots')
    .select('id')
    .eq('world_id', worldId)
    .order('tick', { ascending: false })
    .limit(SNAPSHOTS_TO_KEEP + 100);

  if (listError) {
    throw listError;
  }

  const obsoleteSnapshots = oldSnapshots.slice(SNAPSHOTS_TO_KEEP);
  if (obsoleteSnapshots.length > 0) {
    const { error: deleteError } = await supabase
      .from('world_snapshots')
      .delete()
      .eq('world_id', worldId)
      .in('id', obsoleteSnapshots.map(({ id }) => id));

    if (deleteError) {
      throw deleteError;
    }
  }
};

export const saveWorld = (worldId: number, world: WorldState): Promise<void> =>
  withWorldLock(`save:${worldId}`, () => saveWorldInternal(worldId, world));

export const saveWorldWithHistory = (worldId: number, expectedTick: number, world: WorldState, changes: CreatureHistoryChange[]): Promise<void> =>
  withWorldLock(`save:${worldId}`, async () => {
    if (!supabase) throw new Error('Supabaseの接続情報が設定されていません。');
    const { error } = await supabase.rpc('save_world_history', {
      p_world_id: worldId, p_expected_tick: expectedTick, p_state: serializeWorld(world), p_changes: changes,
    });
    if (error) historyError(error);
  });
