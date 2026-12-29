import { Vector3 } from 'three';
import type { CreatureState } from '../../types/creature';
import type { RestArea } from '../../types/restArea';
import type { Tree } from '../../types/vegetation';
import type { WorldTime } from '../../types/WorldTime';
import type { WorldState } from '../../types/world';
import type { WaterBasin } from '../../types/waterSource';
import { getWaterBasinInteractionDistance, getXZDistance } from './space';
import { recoverRestingCreature } from './fatigue';
import { updateCreatureMovingTowardPosition, type MovementContext } from './movement';

export const ROOF_HEIGHT = 2.5;

export function getShelters(trees: Tree[], areas: RestArea[]): Tree[] {
  const roofs = areas.flatMap((area) => area.roof ? [{ ...area.roof, id: 'roof_' + area.id }] : []);
  const canopies = trees.filter((tree) => !tree.life || tree.life.growth >= 1);
  return [...canopies, ...roofs];
}

export const TREE_CANOPY_RADIUS = 2;
export const TREE_CROWN_HEIGHT = 3.15;
export const MAX_TREES = 9;
export const SHELTER_CAPACITY = 3;
const SHELTER_SEARCH_DISTANCE = 9;
const SLOT_RADIUS = 1.45;
const ARRIVAL_DISTANCE = 0.45;

export function createTrees(fieldLimit: number, basins: WaterBasin[]): Tree[] {
  const trees: Tree[] = [];
  for (const fx of [-0.52, 0, 0.52]) {
    for (const fz of [-0.52, 0, 0.52]) {
      for (const [dx, dz] of [[0, 0], [4, 3], [-4, 3], [4, -3], [-4, -3]]) {
        const position = { x: fx * fieldLimit + dx, z: fz * fieldLimit + dz };
        if (Math.max(Math.abs(position.x), Math.abs(position.z)) + TREE_CANOPY_RADIUS > fieldLimit) continue;
        if (basins.some((basin) => getXZDistance(position, basin.position)
          < getWaterBasinInteractionDistance(basin) + TREE_CANOPY_RADIUS)) continue;
        if (trees.some((tree) => getXZDistance(position, tree) < TREE_CANOPY_RADIUS * 2)) continue;
        trees.push({ ...position, id: `tree_${trees.length}` });
        break;
      }
    }
  }
  return trees;
}

export function getShelterPosition(tree: Tree, slot: number): Vector3 {
  const angle = slot * 2 * Math.PI / SHELTER_CAPACITY;
  return new Vector3(tree.x + Math.cos(angle) * SLOT_RADIUS, 0, tree.z + Math.sin(angle) * SLOT_RADIUS);
}

export function getShelterSlotStatus(tree: Tree, slot: number, position: Vector3, creatures: CreatureState[]) {
  const occupant = creatures.find(({ rainShelter }) => rainShelter?.treeId === tree.id && rainShelter.slot === slot);
  if (occupant) return occupant.state === 'SHELTERING' ? 'sheltering' : 'reserved';
  return creatures.some((other) => getXZDistance(other.position, position) < 1) ? 'blocked' : 'available';
}

export function chooseRainShelter(creature: CreatureState, neighbors: CreatureState[], trees: Tree[]) {
  let nearest;
  let nearestDistance = SHELTER_SEARCH_DISTANCE;
  for (const tree of trees) {
    if (tree.id === creature.avoidTarget?.id) continue;
    for (let slot = 0; slot < SHELTER_CAPACITY; slot++) {
      const position = getShelterPosition(tree, slot);
      const status = getShelterSlotStatus(tree, slot, position, neighbors);
      if (status === 'reserved' || status === 'sheltering') continue;
      const choice = { treeId: tree.id, slot, position };
      const alreadyReserved = creature.rainShelter?.treeId === tree.id && creature.rainShelter.slot === slot;
      if (alreadyReserved && creature.state === 'SHELTERING') return choice;
      if (status === 'blocked') continue;
      if (alreadyReserved) return choice;
      const distance = getXZDistance(creature.position, position);
      if (distance < nearestDistance) {
        nearest = choice;
        nearestDistance = distance;
      }
    }
  }
  return nearest;
}

export function updateRainShelter(
  creature: CreatureState,
  shelter: NonNullable<ReturnType<typeof chooseRainShelter>>,
  neighbors: CreatureState[],
  world: Pick<WorldState, 'waterBasins' | 'waterSources'>,
  time: WorldTime,
  fieldLimit: number,
  delta: number,
  context: MovementContext,
): CreatureState {
  const { position, treeId, slot } = shelter;
  const arriving = getXZDistance(creature.position, position) <= ARRIVAL_DISTANCE;
  const heading: CreatureState = {
    ...creature,
    rainShelter: { treeId, slot },
    state: 'HEADING_TO_SHELTER',
    targetWaterSourceId: null,
    targetFoodId: null,
    mealTimeRemaining: 0,
  };
  return arriving
    ? { ...recoverRestingCreature(heading, time, delta), state: 'SHELTERING' }
    : updateCreatureMovingTowardPosition(
      heading, position, neighbors, world.waterBasins, world.waterSources, fieldLimit, delta,
      { context, targetId: treeId },
    );
}
