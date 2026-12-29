import type { CreatureState } from '../types/creature';
import type { Tree } from '../types/vegetation';
import type { WorldState } from '../types/world';

type RateSamples = { count: number; sum: number; min: number; max: number };
type GenerationCounts = Map<number, RateSamples>;

export type GenerationRow = {
  generation: number;
  appeared: RateSamples;
  living?: RateSamples;
};

function addRate(groups: GenerationCounts, generation: number, rate: number) {
  const group = groups.get(generation);
  groups.set(generation, group ? {
    count: group.count + 1,
    sum: group.sum + rate,
    min: Math.min(group.min, rate),
    max: Math.max(group.max, rate),
  } : { count: 1, sum: rate, min: rate, max: rate });
}

function countPlants(groups: GenerationCounts, trees: Tree[]) {
  for (const { life } of trees) {
    if (life) addRate(groups, life.generation, life.growthRate ?? 1);
  }
}

function countCreatures(groups: GenerationCounts, creatures: CreatureState[]) {
  for (const creature of creatures) addRate(groups, creature.generation, creature.metabolism ?? 1);
}

function rows(appeared: GenerationCounts, living: GenerationCounts): GenerationRow[] {
  return [...appeared].sort(([a], [b]) => a - b)
    .map(([generation, group]) => ({ generation, appeared: group, living: living.get(generation) }));
}

export function createGenerationObserver(initialWorld: WorldState) {
  const plantArrivals: GenerationCounts = new Map();
  const creatureArrivals: GenerationCounts = new Map();
  let previousTrees = initialWorld.trees ?? [];
  countPlants(plantArrivals, previousTrees);
  countCreatures(creatureArrivals, initialWorld.creatures);

  return (world: WorldState, births: CreatureState[] = []) => {
    const trees = world.trees ?? [];
    if (trees !== previousTrees) {
      const previousIds = new Set(previousTrees.map(({ id }) => id));
      countPlants(plantArrivals, trees.filter(({ id }) => !previousIds.has(id)));
      previousTrees = trees;
    }
    countCreatures(creatureArrivals, births);
    const livingPlants: GenerationCounts = new Map();
    const livingCreatures: GenerationCounts = new Map();
    countPlants(livingPlants, trees);
    countCreatures(livingCreatures, world.creatures);
    return { plants: rows(plantArrivals, livingPlants), creatures: rows(creatureArrivals, livingCreatures) };
  };
}
