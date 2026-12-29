import { Vector3 } from 'three';
import type { CreatureState } from '../../types/creature';
import type { ResourceKind, RestArea } from '../../types/restArea';
import type { Tree } from '../../types/vegetation';
import type { WaterBasin } from '../../types/waterSource';
import type { GroundResource, WorldState } from '../../types/world';
import { chooseHome } from './homeChoice';
import { updateCreatureMovingTowardPosition } from './movement';
import { SIGHT_DISTANCE } from './perception';
import { consumePlantFood } from './plantFoodLifecycle';
import { TREE_CANOPY_RADIUS } from './rainShelter';
import { isInRestArea } from './restAreas';
import { getWaterBasinInteractionDistance, getXZDistance, LEGACY_FIELD_LIMIT } from './space';

export { updateHomeKnowledge } from './homeChoice';

export const ROOF_COST = { BRANCH: 2, WOOD: 1, STONE: 1 } as const;
export const MAX_FOOD_STOCK = 4;
const EMPTY_STOCK = { FOOD: 0, BRANCH: 0, WOOD: 0, STONE: 0 };
const BUILD_SECONDS = 2;
const ROOF_RADIUS = 2;
type Point = { x: number; z: number };

function offset(center: Point, radius: number, angle: number): Point {
  return { x: center.x + Math.cos(angle) * radius, z: center.z + Math.sin(angle) * radius };
}

function hasDryFootprint(point: Point, radius: number, limit: number, basins: WaterBasin[]) {
  return Math.max(Math.abs(point.x), Math.abs(point.z)) + radius <= limit
    && basins.every((basin) => getXZDistance(point, basin.position) >= getWaterBasinInteractionDistance(basin) + radius);
}

// Deterministic for worlds saved before loose resources existed.
export function createResources(fieldLimit: number, trees: Tree[], basins: WaterBasin[], areas: RestArea[]) {
  const resources: GroundResource[] = [];
  const kinds = ['BRANCH', 'BRANCH', 'WOOD', 'STONE'] as const;
  for (const [index, center] of [...trees, ...areas].entries()) {
    for (const [i, kind] of kinds.entries()) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const angle = index * 2.4 + i * Math.PI / 2 + attempt * 0.53;
        const point = offset(center, 3.5 + i * 0.5, angle);
        if (!hasDryFootprint(point, 0.6, fieldLimit, basins)) continue;
        if (trees.some((tree) => getXZDistance(point, tree) < TREE_CANOPY_RADIUS + 1)) continue;
        if (areas.some((area) => getXZDistance(point, area) < 3)) continue;
        if (resources.some((item) => getXZDistance(point, item) < 1.5)) continue;
        resources.push({ id: `resource_${resources.length}`, kind, ...point });
        break;
      }
    }
  }
  return resources;
}

function findRoofSite(home: RestArea, world: WorldState) {
  for (const radius of [0, 3, 4.5, 5.5]) {
    const directions = radius === 0 ? 1 : 12;
    for (let i = 0; i < directions; i++) {
      const site = offset(home, radius, i * 2 * Math.PI / directions);
      if (!hasDryFootprint(site, ROOF_RADIUS, world.fieldLimit ?? LEGACY_FIELD_LIMIT, world.waterBasins)) continue;
      if (world.trees?.some((tree) => getXZDistance(site, tree) < ROOF_RADIUS + TREE_CANOPY_RADIUS)) continue;
      if (world.resources?.some((item) => item.kind === 'STONE' && getXZDistance(site, item) < ROOF_RADIUS + 1)) continue;
      if (world.restAreas?.some((area) => area.roof && getXZDistance(site, area.roof) < ROOF_RADIUS * 2)) continue;
      return site;
    }
  }
}

function replaceHome(world: WorldState, home: RestArea) {
  world.restAreas = world.restAreas?.map((area) => area.id === home.id ? home : area);
}

function buildRoof(home: RestArea, world: WorldState, delta: number): boolean {
  const stock = home.stock;
  if (!stock || home.roof || !home.shelterShortage) return false;
  if (stock.BRANCH < ROOF_COST.BRANCH || stock.WOOD < ROOF_COST.WOOD || stock.STONE < ROOF_COST.STONE) return false;
  const site = findRoofSite(home, world);
  if (!site) return false;
  const buildProgress = Math.min(1, (home.buildProgress ?? 0) + delta / BUILD_SECONDS);
  if (buildProgress < 1) {
    replaceHome(world, { ...home, buildProgress });
  } else {
    replaceHome(world, {
      ...home, roof: site, buildProgress, shelterShortage: 0,
      stock: {
        FOOD: stock.FOOD,
        BRANCH: stock.BRANCH - ROOF_COST.BRANCH,
        WOOD: stock.WOOD - ROOF_COST.WOOD,
        STONE: stock.STONE - ROOF_COST.STONE,
      },
    });
  }
  return true;
}

type Pickup = Point & { id: string; kind: ResourceKind };

function selectPickup(creature: CreatureState, home: RestArea, world: WorldState, neighbors: CreatureState[]) {
  const stock = { ...EMPTY_STOCK, ...home.stock };
  const claimed = new Set<string>();
  for (const other of neighbors) {
    if (other.state === 'GATHERING' && other.targetResourceId) claimed.add(other.targetResourceId);
    if (other.homeid === home.id && other.cargo) stock[other.cargo]++;
  }
  let target: Pickup | undefined;
  let nearest = Infinity;
  function consider(id: string, point: Point, kind: ResourceKind) {
    if (claimed.has(id) || id === creature.avoidTarget?.id) return;
    const distance = getXZDistance(creature.position, point);
    if (distance > SIGHT_DISTANCE || getXZDistance(home, point) > SIGHT_DISTANCE * 1.5) return;
    if (distance >= nearest && id !== creature.targetResourceId) return;
    nearest = id === creature.targetResourceId ? 0 : distance;
    target = { id, kind, x: point.x, z: point.z };
  }
  if (home.shelterShortage && !home.roof) {
    for (const item of world.resources ?? []) {
      if (stock[item.kind] < ROOF_COST[item.kind]) consider(item.id, item, item.kind);
    }
  }
  if (!target && stock.FOOD < MAX_FOOD_STOCK) {
    for (const food of world.plantFoods) {
      if (food.isAvailable) consider(food.id, food.position, 'FOOD');
    }
  }
  return target;
}

function collect(world: WorldState, target: Pickup) {
  if (target.kind === 'FOOD') {
    world.plantFoods = world.plantFoods.map((plant) => plant.id === target.id
      ? consumePlantFood(plant, world.growthSeconds ?? world.time.elapsedSeconds, world.waterBasins) : plant);
  } else {
    world.resources = world.resources?.filter((item) => item.id !== target.id);
  }
}

// The caller owns a shallow copy of the current step. Publish new arrays immediately
// so later visitors see deliveries, consumed materials and newly claimed sites.
export function updateSettlement(
  creature: CreatureState,
  world: WorldState,
  neighbors: CreatureState[],
  delta: number,
): CreatureState | undefined {
  const areas = world.restAreas ?? [];
  let home = areas.find((area) => area.id === creature.homeid);
  const stopped = { ...creature, velocity: new Vector3(), targetResourceId: undefined };
  function approach(target: Point & { id: string }, state: CreatureState['state']) {
    const targetResourceId = state === 'GATHERING' ? target.id : undefined;
    const movingToHomeId = state === 'MOVING_HOME' ? target.id : undefined;
    return updateCreatureMovingTowardPosition(
      { ...creature, state, targetResourceId, movingToHomeId },
      new Vector3(target.x, 0, target.z), neighbors, world.waterBasins, world.waterSources,
      world.fieldLimit ?? LEGACY_FIELD_LIMIT, delta,
      { context: { trees: world.trees ?? [], resources: world.resources ?? [] }, targetId: target.id },
    );
  }

  if (home && !home.roof && world.weather.condition === 'RAIN' && getXZDistance(creature.position, home) <= SIGHT_DISTANCE) {
    home = { ...home, shelterShortage: Math.min(600, (home.shelterShortage ?? 0) + delta) };
    replaceHome(world, home);
  }
  if (home && creature.cargo) {
    if (creature.avoidTarget?.id === home.id) return;
    if (!isInRestArea(creature, home)) return approach(home, 'HAULING');
    const stock = { ...EMPTY_STOCK, ...home.stock };
    stock[creature.cargo]++;
    replaceHome(world, { ...home, stock });
    return { ...stopped, state: 'WANDERING', cargo: undefined };
  }

  const destination = creature.movingToHomeId
    ? areas.find((area) => area.id === creature.movingToHomeId && area.id !== creature.avoidTarget?.id)
    : chooseHome(creature, world, neighbors, delta);
  if (destination) {
    if (!isInRestArea(creature, destination)) return approach(destination, 'MOVING_HOME');
    if (!areas.includes(destination)) world.restAreas = [...areas, destination];
    return {
      ...stopped, state: 'WANDERING', homeid: destination.id, lastMoveAge: creature.age,
      homeRestSeconds: 0, movingToHomeId: undefined,
    };
  }
  if (creature.movingToHomeId) return { ...stopped, state: 'WANDERING', movingToHomeId: undefined };
  if (!home || creature.avoidTarget?.id === home.id) return;
  if (isInRestArea(creature, home) && buildRoof(home, world, delta)) return { ...stopped, state: 'BUILDING' };
  if (getXZDistance(creature.position, home) > SIGHT_DISTANCE * 1.5) return;
  const target = selectPickup(creature, home, world, neighbors);
  if (!target) return;
  const reach = target.kind === 'STONE' ? 1.25 : 0.9;
  if (getXZDistance(creature.position, target) > reach) return approach(target, 'GATHERING');
  collect(world, target);
  return { ...stopped, state: 'HAULING', cargo: target.kind };
}
