import { simulationRandom } from '../random';
import { getMaturityAge, type CreatureState, type Traits } from '../../types/creature';
import type { PlantFood, Tree } from '../../types/vegetation';
import { getXZDistance } from './space';

export const SIGHT_DISTANCE = 10;

export function initialTraits(id: string): Traits {
  // A stable fallback also gives old saves individual traits without advancing the world RNG.
  let seed = 17;
  for (const letter of id) seed = Math.imul(seed, 31) + letter.charCodeAt(0);
  const value = (offset: number) => {
    const n = Math.sin(seed + offset) * 43758.5453;
    return n - Math.floor(n);
  };
  return { curiosity: value(1), caution: value(2), sociability: value(3) };
}

export function inheritedTraits(parent: CreatureState, partner: CreatureState): Traits {
  const first = parent.traits ?? initialTraits(parent.id);
  const second = partner.traits ?? initialTraits(partner.id);
  const inherit = (key: keyof Traits) =>
    (first[key] + second[key]) * 0.4 + simulationRandom() * 0.2;
  return { curiosity: inherit('curiosity'), caution: inherit('caution'), sociability: inherit('sociability') };
}

export function nearbyParent(child: CreatureState, creatures: CreatureState[]) {
  if (child.age >= getMaturityAge(child) || !child.parentIds.length) return undefined;
  return creatures.find((other) => child.parentIds.includes(other.id)
    && other.id !== child.avoidTarget?.id
    && getXZDistance(child.position, other.position) <= SIGHT_DISTANCE);
}

export function learnSurroundings(creature: CreatureState, group: CreatureState[], trees: Tree[], plants: PlantFood[]) {
  const knownTreeIds = new Set(creature.knownTreeIds);
  const knownFoodIds = new Set(creature.knownFoodIds);
  for (const tree of trees) {
    if (getXZDistance(creature.position, tree) <= SIGHT_DISTANCE) knownTreeIds.add(tree.id);
  }
  for (const plant of plants) {
    if (plant.isAvailable && getXZDistance(creature.position, plant.position) <= SIGHT_DISTANCE) {
      knownFoodIds.add(plant.id);
    }
  }

  const parent = nearbyParent(creature, group);
  if (parent && getXZDistance(creature.position, parent.position) <= 4) {
    for (const id of parent.knownFoodIds ?? []) knownFoodIds.add(id);
    for (const id of parent.knownTreeIds ?? []) knownTreeIds.add(id);
  }
  return { ...creature, knownTreeIds: [...knownTreeIds], knownFoodIds: [...knownFoodIds] };
}
