import type { GrassBlade, GrassPopulation, GrassSeed } from '../../types/vegetation';
import type { WorldState } from '../../types/world';
import { getDeterministicUnitValue, sampleEnvironmentAt } from './environment';
import { createGrassBlade, GRASS_LIFESPAN_MINUTES } from './grassSpawning';
import { inheritRate } from './inheritance';
import { plantLight, plantTime } from './plantEcology';
import { LEGACY_FIELD_LIMIT } from './space';

const UPDATE_MINUTES = 120;
const SEED_LIFETIME = 2 * 1440;
const SEED_BATCH_COST = 0.8;
const SEEDS_PER_BATCH = 4;
const SEED_RESERVES = 0.15;
const cellAt = (x: number, z: number) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;

export function createGrassPopulation(): GrassPopulation {
  return { nextUpdateAt: UPDATE_MINUTES, nextSeedId: 0, seeds: [], germinations: 0, grazed: 0, maxGeneration: 0 };
}

export function updateGrassPopulation(world: WorldState) {
  const population = world.grassPopulation;
  const now = plantTime(world);
  if (!population || now + 1e-6 < population.nextUpdateAt) return;

  const fieldLimit = world.fieldLimit ?? LEGACY_FIELD_LIMIT;
  const light = plantLight(world);
  const waterAt = (local: number) => 0.35 * local + 0.65 * (world.soilMoisture ?? 0.5);
  const living: GrassBlade[] = [];
  const occupied = new Set<string>();
  const seeds: GrassSeed[] = [];
  let { nextSeedId, germinations, maxGeneration } = population;
  for (const blade of world.grassBlades) {
    const life = blade.life;
    if (!life || now >= life.expiresAt) continue;
    const water = waterAt(life.localMoisture);
    let reserves = life.reserves + light * water * life.growthRate * 0.6 - 0.035 * life.growthRate;
    if (reserves <= 0) continue;
    const { x, z } = blade.position;
    if (reserves >= 1) {
      reserves -= SEED_BATCH_COST;
      for (let i = 0; i < SEEDS_PER_BATCH; i++) {
        const roll = population.nextUpdateAt + i * 3;
        const angle = getDeterministicUnitValue(x, z, roll) * Math.PI * 2;
        const distance = 1 + 4 * getDeterministicUnitValue(x, z, roll + 1);
        const seedX = x + Math.cos(angle) * distance;
        const seedZ = z + Math.sin(angle) * distance;
        if (Math.max(Math.abs(seedX), Math.abs(seedZ)) > fieldLimit) continue;
        seeds.push({ id: nextSeedId++, x: seedX, z: seedZ, generation: life.generation + 1,
          growthRate: inheritRate(life.growthRate, getDeterministicUnitValue(x, z, roll + 2)),
          expiresAt: now + SEED_LIFETIME });
      }
    }
    living.push({ ...blade, life: { ...life, reserves } });
    occupied.add(cellAt(x, z));
  }

  // Only seeds already on the ground can germinate in this update.
  for (const seed of population.seeds) {
    if (now >= seed.expiresAt) continue;
    const cell = cellAt(seed.x, seed.z);
    if (light < 0.15 || occupied.has(cell)) {
      seeds.push(seed);
      continue;
    }
    const site = sampleEnvironmentAt(seed.x, seed.z, world.waterBasins);
    if (!site.isLand) continue;
    if (waterAt(site.moisture) < 0.31) {
      seeds.push(seed);
      continue;
    }
    const blade = createGrassBlade(`grass_seed_${seed.id}`, seed.id, seed.x, seed.z, site);
    if (!blade) continue;
    blade.life = { generation: seed.generation, growthRate: seed.growthRate, reserves: SEED_RESERVES,
      localMoisture: site.moisture, expiresAt: now + GRASS_LIFESPAN_MINUTES };
    living.push(blade);
    occupied.add(cell);
    germinations++;
    maxGeneration = Math.max(maxGeneration, seed.generation);
  }
  world.grassBlades = living;
  world.grassPopulation = { ...population, nextUpdateAt: population.nextUpdateAt + UPDATE_MINUTES,
    nextSeedId, seeds, germinations, maxGeneration };
}
