import { createGenerationObserver, type GenerationRow } from './generationObservation';
import type { CreatureBehaviorState, CreatureState } from '../types/creature';
import type { WorldState } from '../types/world';
import type { WorldTime } from '../types/WorldTime';
import type { PlantEcology, Tree } from '../types/vegetation';
import type { ResourceKind } from '../types/restArea';
import { isInRestArea } from './systems/restAreas';
import { getXZDistance } from './systems/space';
import { getShelterPosition, getShelterSlotStatus, SHELTER_CAPACITY } from './systems/rainShelter';
import { shouldForceRest, shouldKeepResting } from './systems/fatigue';
import { FOOD_LABELS } from './systems/foragingExperience';
import { foodThreshold } from './systems/foodSeeking';
import type { CreatureDeath, CreatureDeathCause } from './systems/lifeCycle';
import { getDrinkableWaterTargets } from './systems/waterKnowledge';
import { waterThreshold } from './systems/waterSeeking';

export const RESOURCE_LABELS: Record<ResourceKind, string> = {
  BRANCH: '枝', WOOD: '木材', STONE: '石', FOOD: '食料',
};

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
  GATHERING: '採集',
  HAULING: '巣へ運搬',
  BUILDING: '屋根づくり',
  MOVING_HOME: '移住中',
  FOLLOWING_PARENT: '親を追う',
};

const shelter = { label: BEHAVIOR_LABELS.SHELTERING, color: '#55daca' };
const roofShelter = { ...shelter, label: '屋根の下で雨宿り' };
const rememberedShelter = { ...shelter, label: '雨宿り中' };
const homeRest = { label: '巣で休息', color: '#f0c174' };
const otherRest = { label: BEHAVIOR_LABELS.RESTING, color: '#7c8794' };

export function getRestAppearance(creature: CreatureState, areas: WorldState['restAreas']) {
  if (creature.state === 'SHELTERING') {
    if (creature.rainRestTarget) return rememberedShelter;
    return creature.rainShelter?.treeId.startsWith('roof_') ? roofShelter : shelter;
  }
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

export const formatRainPlace = ({ x, z }: { x: number; z: number }) => `(${x.toFixed(1)}, ${z.toFixed(1)})`;

export type ObservedCreature = {
  key: string;
  creature: CreatureState;
  history: { time: WorldTime; text: string }[];
  trail: { x: number; z: number }[];
  rainStops: { x: number; z: number; time: WorldTime }[];
};

function activityTarget(creature: CreatureState) {
  switch (creature.state) {
    case 'HAULING':
    case 'RETURNING_TO_REST_AREA':
    case 'BUILDING': return creature.homeid;
    case 'GATHERING': return creature.targetResourceId;
    case 'MOVING_HOME': return creature.movingToHomeId;
    case 'FOLLOWING_PARENT': return creature.followingParentId;
    default: return creature.targetWaterSourceId ?? creature.targetFoodId ?? creature.rainShelter?.treeId
      ?? (creature.rainRestTarget && formatRainPlace(creature.rainRestTarget));
  }
}

function describeAction(creature: CreatureState, world: WorldState) {
  const label = getRestAppearance(creature, world.restAreas)?.label ?? BEHAVIOR_LABELS[creature.state];
  const target = activityTarget(creature);
  return target ? `${label} · ${target}` : label;
}

function recordActivity(previous: ObservedCreature, creature: CreatureState, world: WorldState): ObservedCreature {
  const before = previous.creature;
  const { time } = world;
  let { history, trail, rainStops } = previous;
  const log = (text: string) => {
    history = [{ time, text }, ...history.slice(0, 19)];
  };
  if (before.homeid !== creature.homeid && creature.homeid) log(`巣を変更 · ${creature.homeid}`);
  if (before.tasteMemory !== creature.tasteMemory) {
    for (const kind of ['GRASS', 'FRUIT', 'SEED'] as const) {
      const taste = creature.tasteMemory?.[kind];
      if (taste && taste !== before.tasteMemory?.[kind]) {
        log(`${FOOD_LABELS[kind]}を${taste.count === 1 ? '初めて試した' : '口にした'} · 満腹度 +${taste.lastGain.toFixed(1)}`);
      }
    }
  }
  if (before.cargo !== creature.cargo) {
    if (creature.cargo) log(`${RESOURCE_LABELS[creature.cargo]}を拾った`);
    else if (before.cargo) log(`${RESOURCE_LABELS[before.cargo]}の運搬を終了`);
  }
  const decision = creature.lastFruitDecision;
  if (decision && decision !== before.lastFruitDecision) {
    const choice = decision.minutes ? `実を持つ予定 · ${decision.minutes}分` : '実をその場で食べた';
    log(`${choice} · 満腹度 ${decision.satiety.toFixed(1)}`);
  }
  const carry = creature.fruitCarryMemory;
  if (carry && carry !== before.fruitCarryMemory) {
    const result = carry.last.outcome === 'SPOILED' ? '持っていた実が腐った' : '持っていた実を食べた';
    log(`${result} · ${Math.round(carry.last.minutes)}分後`);
  } else if (before.heldItem && !creature.heldItem) {
    log(creature.state === 'DRINKING' ? '飲水のため実を手放した' : '実を手放した');
  }
  if (creature.avoidTarget && creature.avoidTarget.id !== before.avoidTarget?.id) {
    log(`一時的に迂回 · ${creature.avoidTarget.id}`);
  }
  if (before.knownTreeIds !== creature.knownTreeIds) {
    for (const id of creature.knownTreeIds ?? []) {
      if (!before.knownTreeIds?.includes(id)) log(`雨宿り先を記憶 · ${id}`);
    }
  }
  if (before.knownWaterSources !== creature.knownWaterSources) {
    for (const entry of creature.knownWaterSources ?? []) {
      if (before.knownWaterSources?.some(({ sourceId }) => sourceId === entry.sourceId)) continue;
      log(`${entry.learnedBy === 'DISCOVERED' ? '水場を発見' : '水場を教わった'} · ${entry.sourceId}`);
    }
  }
  if (before.state !== creature.state || activityTarget(before) !== activityTarget(creature)) {
    log(describeAction(creature, world));
  }
  if (creature.rainRestTarget && creature.state === 'SHELTERING'
    && (before.state !== 'SHELTERING' || before.rainRestTarget?.id !== creature.rainRestTarget.id)) {
    const { x, z } = creature.position;
    rainStops = [{ x, z, time }, ...rainStops.slice(0, 4)];
  }
  // Sample by distance so a long stop preserves the path into the resting place.
  const { x, z } = creature.position;
  if (getXZDistance(creature.position, trail[trail.length - 1]) >= 0.25) {
    trail = [...trail.slice(-119), { x, z }];
  }
  return { key: previous.key, creature, history, trail, rainStops };
}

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
  plantControl?: PlantEcology;
  generations?: { plants: GenerationRow[]; creatures: GenerationRow[] };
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
  const observe = (creature: CreatureState, world: WorldState): ObservedCreature => ({
    key: `${creature.id}:${++serial}`,
    creature,
    history: [{ time: world.time, text: describeAction(creature, world) }],
    trail: [{ x: creature.position.x, z: creature.position.z }],
    rainStops: [],
  });
  initialWorld.creatures.forEach((creature) => active.set(creature.id, observe(creature, initialWorld)));
  let lastPublishedAt = initialWorld.time.elapsedSeconds;
  const trackGenerations = initialWorld.plantEcology ? createGenerationObserver(initialWorld) : undefined;
  let snapshot: ObservationSnapshot = {
    world: initialWorld, plantControl: initialWorld.plantEcology, creatures: [...active.values()], events,
    generations: trackGenerations?.(initialWorld),
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    publish() { listeners.forEach((listener) => listener()); },
    getKey: (id: string) => active.get(id)?.key ?? null,
    record(world: WorldState, creatureDeaths: readonly CreatureDeath[] = [], plantControl?: PlantEcology, batch?: 'batch' | 'end') {
      const nextIds = new Set(world.creatures.map((creature) => creature.id));
      const additions: ObservationEvent[] = [];
      for (const [id, subject] of active) {
        if (nextIds.has(id)) continue;
        const death = creatureDeaths.find(({ creature }) => creature.id === id);
        additions.push({
          id: ++eventSerial,
          kind: 'DEATH',
          time: world.time,
          subject: death ? recordActivity(subject, death.creature, world) : subject,
          parentKeys: [],
          causes: death?.causes ?? null,
        });
        active.delete(id);
      }
      for (const creature of world.creatures) {
        const existing = active.get(creature.id);
        if (existing) {
          active.set(creature.id, recordActivity(existing, creature, world));
        } else {
          const subject = observe(creature, world);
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
      if (batch !== 'end' && !additions.length && world.time.elapsedSeconds - lastPublishedAt < 0.25) return;
      lastPublishedAt = world.time.elapsedSeconds;
      snapshot = {
        world, plantControl, creatures: [...active.values()], events,
        generations: trackGenerations?.(world, additions.filter(({ kind }) => kind === 'BIRTH')
          .map(({ subject }) => subject.creature)),
      };
      if (!batch) listeners.forEach((listener) => listener());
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
  if (creature.rainRestTarget) {
    return creature.state === 'SHELTERING'
      ? '雨があまり当たらない場所で体を休めています。'
      : '雨があまり当たらなかった場所を思い出し、向かっています。';
  }
  if (creature.state === 'HEADING_TO_SHELTER') return '雨を避けられる空き場所へ向かっています。';
  if (creature.state === 'SHELTERING') return '雨を避けて休んでいます。水や食事が急ぎになると移動します。';
  if (creature.state === 'GATHERING') return '巣に持ち帰る資源を集めています。';
  if (creature.state === 'HAULING') return '拾った資源を巣へ運んでいます。';
  if (creature.state === 'BUILDING') return '巣に集めた資材で雨をしのぐ屋根を作っています。';
  if (creature.state === 'MOVING_HOME') return '新しい住みかを目指しています。';
  if (creature.state === 'FOLLOWING_PARENT') return '近くにいる親を追いかけています。';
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
  if (creature.state === 'HEADING_TO_FOOD' && creature.lastForageChoice) {
    const choice = creature.lastForageChoice;
    return choice.unfamiliar
      ? `まだ口にしたことがない${FOOD_LABELS[choice.appearance]}に向かっています。`
      : `以前口にした経験のある${FOOD_LABELS[choice.appearance]}に向かっています。`;
  }
  if (creature.state === 'HEADING_TO_FOOD') return '空腹のため、食べられる場所に向かっています。';
  if (creature.thirst >= waterThreshold(creature)) {
    return '向かえる水場が見つからないため、周囲を探索しています。';
  }
  if (creature.hunger <= foodThreshold(creature)) return '食料を必要としていますが、目標は未確定です。';
  return creature.wanderDirection.lengthSq() === 0
    ? '散策に組み込まれた短い立ち止まり。疲労休息とは別です。'
    : '周囲を探索しています。';
}
