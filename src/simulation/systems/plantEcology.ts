import { Vector3 } from 'three';
import type { FruitLineage, GerminationSite, PlantFood, PlantSeed, SeedRoute, Tree } from '../../types/vegetation';
import type { WorldState } from '../../types/world';
import { getDeterministicUnitValue, sampleEnvironmentAt } from './environment';
import { TREE_CANOPY_RADIUS } from './rainShelter';
import { getXZDistance, LEGACY_FIELD_LIMIT } from './space';
import { inheritRate } from './inheritance';
import { getTreeLifespan } from './treeGrowth';

const UPDATE_MINUTES = 30;
const FRUIT_RIPENING_MINUTES = 120;
const FRUIT_DECAY_MINUTES = 180;
const SEED_LIFESPAN_MINUTES = 720;
const FRUIT_COST = 0.65;
const SEED_RESERVES = 0.55;
export const MAX_ECOLOGY_TREES = 24;
export const MAX_GERMINATION_SITES = 120;

export function plantTime(world: Pick<WorldState, 'time'>) {
  return world.time.elapsedSeconds * world.time.speed;
}

export function plantLight(world: Pick<WorldState, 'time' | 'weather'>) {
  const hour = world.time.hour + world.time.minute / 60;
  const daylight = Math.max(0, Math.sin(Math.PI * (hour - 6) / 12));
  return daylight * (world.weather.condition === 'SUNNY' ? 1 : 0.55);
}

export function seedAt(
  id: string, lineage: FruitLineage,
  { x, z }: { x: number; z: number }, now: number, route: SeedRoute,
): PlantSeed {
  const { parentId, generation, parentX, parentZ, growthRate, seedReserves } = lineage;
  return { id, x, z, parentId, generation, parentX, parentZ, growthRate, seedReserves, route,
    expiresAt: now + SEED_LIFESPAN_MINUTES };
}

export function createFounderTrees(sites: Tree[]): Tree[] {
  return sites.filter((_, index) => index % 2 === 0).map((tree, index) => ({
    ...tree,
    life: {
      growth: 1, reserves: 0.75, age: index * 840, generation: 0,
      growthRate: 1 + (getDeterministicUnitValue(tree.x, tree.z, 19) - 0.5) * 0.4,
    },
  }));
}

export function updatePlantEcology(world: WorldState) {
  const ecology = world.plantEcology;
  if (!ecology) return;
  const now = plantTime(world);
  if (now + 1e-6 < ecology.nextUpdateAt) return;

  const trees: Tree[] = [];
  const fruits: PlantFood[] = [];
  const newSeeds: PlantSeed[] = [];
  let { deaths, germinations, nextId } = ecology;
  const fieldLimit = world.fieldLimit ?? LEGACY_FIELD_LIMIT;
  const light = plantLight(world);
  const sample = (x: number, z: number) => sampleEnvironmentAt(x, z, world.waterBasins);
  const moistureAt = (local: number) => local * 0.55 + (world.soilMoisture ?? 0.5) * 0.45;
  const attachedParents = new Set<string>();

  for (const food of world.plantFoods) {
    const fruit = food.fruit;
    if (!fruit) continue;
    if (now < fruit.dropsAt) {
      attachedParents.add(fruit.parentId);
      fruits.push(food);
    } else if (now < fruit.decaysAt) {
      if (food.isAvailable) {
        fruits.push(food);
      } else {
        const site = sample(food.position.x, food.position.z);
        if (!site.isWater && Math.max(Math.abs(food.position.x), Math.abs(food.position.z)) <= fieldLimit) {
          const position = food.position.clone().setY(site.height + 0.14);
          fruits.push({ ...food, position, isAvailable: true });
        }
      }
    } else if (food.isAvailable) {
      // A fallen fruit can leave a seed after its parent is gone.
      newSeeds.push(seedAt(food.id, fruit, food.position, now, fruit.carried ? 'CARRIED' : 'FALLEN'));
    }
  }

  for (const tree of world.trees ?? []) {
    if (!tree.life) continue;
    const { moisture } = sample(tree.x, tree.z);
    const water = moistureAt(moisture);
    const age = tree.life.age + UPDATE_MINUTES;
    const growthRate = tree.life.growthRate ?? 1;
    const maintenance = 0.022 + (growthRate - 1) * 0.06;
    let reserves = Math.min(2, tree.life.reserves + light * water * 0.52 - maintenance);
    if (reserves <= 0 || age >= getTreeLifespan(tree)) {
      deaths++;
      continue;
    }
    const growthGain = Math.max(0, Math.min(1 - tree.life.growth, light * water * 0.22 * growthRate, reserves - 0.2));
    const growth = tree.life.growth + growthGain;
    reserves -= growthGain;
    if (growth === 1 && light > 0 && reserves >= 1.15 && !attachedParents.has(tree.id)) {
      // The same tree and time yield the same potential landing site in both worlds.
      const roll = ecology.nextUpdateAt * 2;
      const angle = getDeterministicUnitValue(tree.x, tree.z, roll) * Math.PI * 2;
      const distance = 1.6 + getDeterministicUnitValue(tree.x, tree.z, roll + 1) * 3.7;
      const x = tree.x + Math.cos(angle) * distance;
      const z = tree.z + Math.sin(angle) * distance;
      const position = new Vector3(x, 0, z);
      // The fruit's ground coordinates are chosen when it forms. The renderer places it in the crown until it drops.
      const dropsAt = now + FRUIT_RIPENING_MINUTES;
      fruits.push({
        id: `fruit_${nextId++}`, position, color: '#e28b32', nutrition: 55, weight: 1,
        isAvailable: false, regrowsAt: 0,
        fruit: {
          parentId: tree.id, generation: tree.life.generation + 1, parentX: tree.x, parentZ: tree.z,
          growthRate: inheritRate(growthRate, getDeterministicUnitValue(tree.x, tree.z, roll + 2)),
          seedReserves: SEED_RESERVES,
          dropsAt, decaysAt: dropsAt + FRUIT_DECAY_MINUTES,
        },
      });
      reserves -= FRUIT_COST;
    }
    trees.push({ ...tree, life: { ...tree.life, age, growth, reserves } });
  }

  const waitingSeeds: PlantSeed[] = newSeeds.filter((seed) =>
    Math.max(Math.abs(seed.x), Math.abs(seed.z)) + TREE_CANOPY_RADIUS <= fieldLimit);
  const newSites: GerminationSite[] = [];
  for (const seed of ecology.seeds) {
    if (now >= seed.expiresAt || Math.max(Math.abs(seed.x), Math.abs(seed.z)) + TREE_CANOPY_RADIUS > fieldLimit) continue;
    const site = sample(seed.x, seed.z);
    if (site.isWater) continue;
    const hasSpace = trees.length < MAX_ECOLOGY_TREES && trees.every((tree) => getXZDistance(seed, tree) >= 3.6);
    if (!hasSpace || light < 0.2 || moistureAt(site.moisture) < 0.33) {
      waitingSeeds.push(seed);
      continue;
    }
    trees.push({
      id: `tree_descendant_${nextId++}`, x: seed.x, z: seed.z,
      life: { growth: 0.14, reserves: seed.seedReserves ?? SEED_RESERVES, age: 0,
        generation: seed.generation, growthRate: seed.growthRate ?? 1, parentId: seed.parentId },
    });
    newSites.push({
      id: seed.id, x: seed.x, z: seed.z, route: seed.route,
      distanceFromParent: Math.hypot(seed.x - seed.parentX, seed.z - seed.parentZ),
    });
    germinations++;
  }

  world.trees = trees;
  world.plantFoods = fruits.filter((food) => food.isAvailable || trees.some((tree) => tree.id === food.fruit?.parentId));
  world.plantEcology = {
    nextUpdateAt: ecology.nextUpdateAt + UPDATE_MINUTES, nextId, seeds: waitingSeeds, germinations, deaths,
    germinationSites: newSites.length
      ? [...ecology.germinationSites, ...newSites].slice(-MAX_GERMINATION_SITES)
      : ecology.germinationSites,
  };
}
