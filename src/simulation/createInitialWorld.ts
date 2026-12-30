import { simulationRandom } from './random';
import * as THREE from 'three';
import type { CreatureState } from '../types/creature';
import type { WaterBasin, WaterSource } from '../types/waterSource';
import type { Tree } from '../types/vegetation';
import type { GroundResource, WorldState } from '../types/world';
import {
  createInitialWanderDirection,
  createInitialWanderTimer,
} from './systems/movement';
import {
  INITIAL_FIELD_LIMIT,
  CREATURE_GROUND_Y,
  getCreatureHeightAtPosition,
  getWaterBasinInteractionDistance,
} from './systems/space';
import { findSpawnPosition, getQuadrantCenters, type SpawnObstacle } from './systems/spawning';
import { createInitialStaminaProfile } from './systems/fatigue';
import { createInitialWorldTime } from './systems/time';
import { createInitialGrassBlades } from './systems/grassSpawning';
import { createInitialWaterBodies } from './systems/waterSourceSpawning';
import { createInitialWeather } from './systems/Weather';
import { createInitialPlantFoods } from './systems/plantFoodSpawning';
import { createTrees } from './systems/rainShelter';
import { assignRestAreas, createRestAreas } from './systems/restAreas';

import { createResources } from './systems/settlement';
import { createGrassPopulation } from './systems/grassEcology';
import { createFounderTrees } from './systems/plantEcology';
import { initialTraits } from './systems/perception';

const MIN_SPACING = 2.5;
const MAX_ATTEMPTS = 100;
const CREATURES_PER_GROUP = 5;
const GROUP_SPAWN_RADIUS = 6;
const GROUP_POSITION_VARIATION = 8;

const createCreatures = (
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  trees: Tree[],
  resources: GroundResource[],
): CreatureState[] => {
  const creatures: CreatureState[] = [];
  const occupiedAreas: SpawnObstacle[] = waterBasins.map((waterBasin) => ({
    position: waterBasin.position.clone(),
    minDistance: getWaterBasinInteractionDistance(waterBasin),
  }));

  for (const obstacle of [...trees, ...resources.filter(({ kind }) => kind === 'STONE')]) {
    occupiedAreas.push({ position: new THREE.Vector3(obstacle.x, 0, obstacle.z), minDistance: 1.2 });
  }
  const quadrantCenters = getQuadrantCenters(fieldLimit / 2);
  const groupCenters = quadrantCenters.map(({ x, z }) => ({
    x: x + (simulationRandom() * 2 - 1) * GROUP_POSITION_VARIATION,
    z: z + (simulationRandom() * 2 - 1) * GROUP_POSITION_VARIATION,
  }));
  const spawnConfig = { maxAttempts: MAX_ATTEMPTS, y: CREATURE_GROUND_Y };
  for (let i = 0; i < groupCenters.length * CREATURES_PER_GROUP; i++) {
    const groupIndex = Math.floor(i / CREATURES_PER_GROUP);
    const spawnPosition = findSpawnPosition(occupiedAreas, {
      ...spawnConfig,
      halfWidth: GROUP_SPAWN_RADIUS,
      center: groupCenters[groupIndex],
    }) ?? findSpawnPosition(occupiedAreas, {
      ...spawnConfig,
      halfWidth: fieldLimit / 2 - 1,
      center: quadrantCenters[groupIndex],
    });

    if (!spawnPosition) {
      continue;
    }

    spawnPosition.y = getCreatureHeightAtPosition(spawnPosition, waterBasins, waterSources);

    const staminaProfile = createInitialStaminaProfile(i);

    creatures.push({
      id: `creature_${i}`,
      name: `creature_${i}`,
      settlementid: 'settlement_0',
      homeid: '',
      position: spawnPosition,
      velocity: new THREE.Vector3(0, 0, 0),
      wanderDirection: createInitialWanderDirection(),
      wanderTimer: createInitialWanderTimer(),
      targetWaterSourceId: null,
      knownWaterSources: [],
      targetFoodId: null,
      type: 'CREATURE',
      hp: 100,
      stamina: staminaProfile.maxStamina,
      staminaProfile,
      hunger: 68 + (i * 17 % 33),
      traits: initialTraits(`creature_${i}`),
      thirst: 0,
      affiliation: 'GREEN',
      state: 'WANDERING',
      age: simulationRandom() * 1_440,
      lifeExpectancy: 4_320 + simulationRandom() * 2_880,
      generation: 0,
      parentIds: [],
      sex: i % 2 === 0 ? 'FEMALE' : 'MALE',
      partnerId: null,
      reproductionTimer: 45 + simulationRandom() * 75,
    });
    occupiedAreas.push({
      position: spawnPosition,
      minDistance: MIN_SPACING,
    });
  }

  return creatures;
};

function createWorld(experiment: boolean): WorldState {
  const fieldLimit = INITIAL_FIELD_LIMIT;
  const { waterBasins, waterSources } = createInitialWaterBodies(fieldLimit);
  const restAreas = experiment ? [] : createRestAreas(fieldLimit, waterBasins);
  const sites = createTrees(fieldLimit, waterBasins);
  const trees = experiment ? createFounderTrees(sites) : sites;
  const resources = experiment ? [] : createResources(fieldLimit, trees, waterBasins, restAreas);
  const founders = createCreatures(waterBasins, waterSources, fieldLimit, trees, resources);
  const creatures = experiment
    ? founders.map((creature, index) => ({ ...creature, metabolism: 0.85 + (index * 7 % 11) * 0.03 }))
    : assignRestAreas(founders, restAreas);
  const grassBlades = createInitialGrassBlades(waterBasins, fieldLimit, experiment);
  const plantFoods = experiment ? [] : createInitialPlantFoods(grassBlades);

  return {
    fieldLimit,
    ...(experiment && {
      grassPopulation: createGrassPopulation(),
      plantEcology: { nextUpdateAt: 30, nextId: 0, seeds: [], germinations: 0, deaths: 0, germinationSites: [] },
    }),
    populationTotals: { births: 0, deaths: 0, startedDay: 0 },
    trees,
    resources,
    soilMoisture: 0.5,
    restAreas,
    creatures,
    grassBlades,
    plantFoods,
    waterBasins,
    waterSources,
    time: createInitialWorldTime(),
    weather: createInitialWeather(),
  };
}

export const createInitialWorld = () => createWorld(false);
export const createPlantExperiment = () => createWorld(true);
