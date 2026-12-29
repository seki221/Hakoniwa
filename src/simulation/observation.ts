import type { CreatureBehaviorState, CreatureState } from '../types/creature';
import type { WorldState } from '../types/world';
import type { WorldTime } from '../types/WorldTime';
import type { Tree } from '../types/vegetation';
import { isInRestArea } from './systems/restAreas';
import { getShelterPosition, getShelterSlotStatus, SHELTER_CAPACITY } from './systems/rainShelter';
import { shouldForceRest, shouldKeepResting } from './systems/fatigue';
import { SEEK_FOOD_SATIETY } from './systems/foodSeeking';
import type { CreatureDeath, CreatureDeathCause } from './systems/lifeCycle';
import { getDrinkableWaterTargets } from './systems/waterKnowledge';
import { SEEK_WATER_THIRST } from './systems/waterSeeking';

export const BEHAVIOR_LABELS: Record<CreatureBehaviorState, string> = {
  WANDERING: '散策',
  HEADING_TO_WATER: '水場へ移動',
  DRINKING: '飲水',
  HEADING_TO_FOOD: '食料へ移動',
  EATING: '食事',
  RETURNING_TO_REST_AREA: '巣に戻る',
  RESTING: '休息',
  HEADING_TO_SHELTER: '雨宿り先へ移動',
  SHELTERING: '木の下で雨宿り',
};

const shelter = { label: BEHAVIOR_LABELS.SHELTERING, color: '#55daca' };
const homeRest = { label: '巣で休息', color: '#f0c174' };
const otherRest = { label: BEHAVIOR_LABELS.RESTING, color: '#7c8794' };

export function getRestAppearance(creature: CreatureState, areas: WorldState['restAreas']) {
  if (creature.state === 'SHELTERING') return shelter;
  if (creature.state !== 'RESTING') return undefined;
  const home = areas?.find((area) => area.id === creature.homeid);
  return home && isInRestArea(creature, home) ? homeRest : otherRest;
}

export function getShelterUsage(tree: Tree, creatures: CreatureState[]) {
  const counts = { sheltering: 0, reserved: 0, blocked: 0, available: 0 };
  for (let slot = 0; slot < SHELTER_CAPACITY; slot++) {
    const position = getShelterPosition(tree, slot);
    counts[getShelterSlotStatus(tree, slot, position, creatures)]++;
  }
  return counts;
}

export const DEATH_CAUSE_LABELS: Record<CreatureDeathCause, string> = {
  OLD_AGE: '寿命',
  STARVATION: '飢餓',
  DEHYDRATION: '脱水',
};

export const formatWorldTime = (time: WorldTime): string =>
  `${time.day + 1}日目 ${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;

export type ObservedCreature = { key: string; creature: CreatureState };
export type ObservationEvent = {
  id: number;
  time: WorldTime;
  subject: ObservedCreature;
  parentKeys: string[];
} & (
  | { kind: 'BIRTH' }
  | { kind: 'DEATH'; causes: CreatureDeathCause[] | null }
);

export type ObservationSnapshot = {
  world: WorldState;
  creatures: ObservedCreature[];
  events: ObservationEvent[];
};

/** Keep the recent event history and on-screen identities local to this session. */
export function createWorldObserver(initialWorld: WorldState) {
  let serial = 0;
  let eventSerial = 0;
  let events: ObservationEvent[] = [];
  const active = new Map<string, ObservedCreature>();
  const listeners = new Set<() => void>();
  const observe = (creature: CreatureState): ObservedCreature => ({
    key: `${creature.id}:${++serial}`,
    creature,
  });
  initialWorld.creatures.forEach((creature) => active.set(creature.id, observe(creature)));
  let lastPublishedAt = initialWorld.time.elapsedSeconds;
  let snapshot: ObservationSnapshot = {
    world: initialWorld, creatures: [...active.values()], events,
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    getKey: (id: string) => active.get(id)?.key ?? null,
    record(world: WorldState, creatureDeaths: readonly CreatureDeath[] = []) {
      const nextIds = new Set(world.creatures.map((creature) => creature.id));
      const additions: ObservationEvent[] = [];
      for (const [id, subject] of active) {
        if (nextIds.has(id)) continue;
        const death = creatureDeaths.find(({ creature }) => creature.id === id);
        additions.push({
          id: ++eventSerial,
          kind: 'DEATH',
          time: world.time,
          subject: death ? { ...subject, creature: death.creature } : subject,
          parentKeys: [],
          causes: death?.causes ?? null,
        });
        active.delete(id);
      }
      for (const creature of world.creatures) {
        const existing = active.get(creature.id);
        if (existing) {
          active.set(creature.id, { ...existing, creature });
        } else {
          const subject = observe(creature);
          const parentKeys = creature.parentIds.flatMap((id) => {
            const parent = active.get(id);
            return parent ? [parent.key] : [];
          });
          active.set(creature.id, subject);
          additions.push({ id: ++eventSerial, kind: 'BIRTH', time: world.time, subject, parentKeys });
        }
      }
      if (additions.length) events = [...additions.reverse(), ...events].slice(0, 100);
      // Status text needs a few updates per second, rather than a DOM render per frame.
      if (!additions.length && world.time.elapsedSeconds - lastPublishedAt < 0.25) return;
      lastPublishedAt = world.time.elapsedSeconds;
      snapshot = { world, creatures: [...active.values()], events };
      listeners.forEach((listener) => listener());
    },
  };
}

export type WorldObserver = ReturnType<typeof createWorldObserver>;
export type InspectionSelection = { key: string; pinned: boolean };

export function countKnownDrinkableWaterSources(creature: CreatureState, world: WorldState): number {
  const knownIds = new Set(creature.knownWaterSources?.map(({ sourceId }) => sourceId));
  if (knownIds.size === 0) return 0;

  const drinkableKnownIds = new Set(
    getDrinkableWaterTargets(world.waterBasins, world.waterSources)
      .map(({ source }) => source.id)
      .filter((id) => knownIds.has(id)),
  );
  return drinkableKnownIds.size;
}

export function describeCreatureBehavior(creature: CreatureState): string {
  if (creature.state === 'HEADING_TO_SHELTER') return '近くの木の下にある空き場所へ向かっています。';
  if (creature.state === 'SHELTERING') return '木の下に留まり、雨がやむか水が必要になるまで休みます。';
  if (creature.state === 'RETURNING_TO_REST_AREA') return '疲れてきたため、近くの巣へ戻っています。';
  if (creature.state === 'RESTING') {
    if (creature.targetWaterSourceId) {
      return '水場へ向かう途中で疲労休息中。回復したら水場の状態を確認し、飲めるなら同じ水場へ向かいます。';
    }
    return shouldForceRest(creature) || shouldKeepResting(creature)
      ? '疲労による休息。スタミナが回復終了の基準に達するまで待機します。'
      : '休息状態の終了待ち。次の更新で行動を再判定します。';
  }
  if (creature.state === 'HEADING_TO_WATER' || creature.state === 'DRINKING') {
    if (creature.state === 'DRINKING') return '水場に到着し、渇きが0になるまで飲水しています。';
    return creature.familiarWaterSourceId && creature.targetWaterSourceId === creature.familiarWaterSourceId
      ? '前に飲み終えた水場へ向かっています。'
      : '覚えている水場へ向かっています。';
  }
  if (creature.state === 'EATING') return '食事のためにその場に留まっています。';
  if (creature.state === 'HEADING_TO_FOOD') return '空腹のため、食べられる場所に向かっています。';
  if (creature.thirst >= SEEK_WATER_THIRST) {
    return '向かえる水場が見つからないため、周囲を探索しています。';
  }
  if (creature.hunger <= SEEK_FOOD_SATIETY) return '食料を必要としていますが、目標は未確定です。';
  return creature.wanderDirection.lengthSq() === 0
    ? '散策に組み込まれた短い立ち止まり。疲労休息とは別です。'
    : '緊急の資源目標がなく、ランダムに散策しています。';
}
