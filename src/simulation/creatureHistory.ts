import type { CreatureState, Traits } from '../types/creature';
import type { WorldState } from '../types/world';
import type { WorldTime } from '../types/WorldTime';
import type { CreatureDeath } from './systems/lifeCycle';

export type CreatureHistoryRecord = {
  simulationId: string;
  name: string;
  generation: number;
  sex: CreatureState['sex'];
  lifeExpectancy: number;
  traits: Traits | null;
  recordedFrom: 'existing' | 'birth';
  birthTime: WorldTime | null;
  parentIds: string[] | null;
  legacyParentIds: string[];
  /** Snapshot at registration, serialized immediately so later movement cannot change it. */
  creature: unknown;
};

export type CreatureHistoryChange =
  | { kind: 'birth'; record: CreatureHistoryRecord }
  | { kind: 'death'; simulationId: string; time: WorldTime; causes: CreatureDeath['causes'] };

/** Start after the source snapshot has been preserved; old parent IDs are not proof of identity. */
export function prepareCreatureHistory(world: WorldState): { world: WorldState; records: CreatureHistoryRecord[] } {
  const used = world.creatures.flatMap((creature) => [creature.id, ...creature.parentIds]);
  const numbers = used.map((id) => /^creature_(\d+)$/.exec(id)).flatMap((match) => match ? [Number(match[1])] : []);
  const nextCreatureNumber = Math.max(0, ...numbers.map((number) => number + 1));
  if (!Number.isSafeInteger(nextCreatureNumber)) throw new Error('個体番号が大きすぎるため引き継げません。');
  return { world: { ...world, nextCreatureNumber }, records: world.creatures.map((creature) => record(creature, 'existing', null)) };
}

function record(creature: CreatureState, recordedFrom: 'existing' | 'birth', time: WorldTime | null): CreatureHistoryRecord {
  return {
    simulationId: creature.id, name: creature.name, generation: creature.generation, sex: creature.sex,
    lifeExpectancy: creature.lifeExpectancy, traits: creature.traits ? { ...creature.traits } : null,
    recordedFrom, birthTime: time ? { ...time } : null,
    parentIds: recordedFrom === 'birth' ? [...creature.parentIds] : null,
    legacyParentIds: recordedFrom === 'existing' ? [...creature.parentIds] : [],
    creature: JSON.parse(JSON.stringify(creature)) as unknown,
  };
}

export function collectCreatureHistory(before: WorldState, after: WorldState, deaths: readonly CreatureDeath[]): CreatureHistoryChange[] {
  const existing = new Set(before.creatures.map(({ id }) => id));
  return [
    ...after.creatures.filter(({ id }) => !existing.has(id))
      .map((creature): CreatureHistoryChange => ({ kind: 'birth', record: record(creature, 'birth', after.time) })),
    ...deaths.map(({ creature, causes }): CreatureHistoryChange => ({ kind: 'death', simulationId: creature.id,
      time: { ...after.time }, causes: [...causes] })),
  ];
}
