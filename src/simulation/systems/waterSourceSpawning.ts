import { simulationRandom } from '../random';
import * as THREE from 'three';
import type {
  WaterBasin,
  WaterSource,
  WaterSourceState,
  WaterTerrainKind,
} from '../../types/waterSource';
import { findSpawnPosition, getQuadrantCenters, type SpawnObstacle } from './spawning';

const WATER_BASIN_Y = 0.02;
const MAX_ATTEMPTS = 100;
const SPRING_COUNT = 7;
const SPRING_EDGE_MARGIN = 3;
const SPRING_MIN_SPACING = 3.2;
const SPRING_CAPACITY = 24;
const SPRING_MIN_SIZE = 1;
const SPRING_MAX_SIZE = 3;
const SPRING_SPAWN_CLEARANCE = 0.45;
const DEFAULT_FILL_RATIO = 0.85;
const POLLUTED_FILL_RATIO = 0.45;
const POND_SIZE: [number, number] = [8, 8];
const POND_POSITION_VARIATION = 16;

const FIXED_WATER_BASIN_LAYOUT = [
  { id: 'waterbasin_lake_0', sourceId: 'watersource_lake_0', x: -5, z: -5, size: [20, 20] },
] satisfies Array<{
  id: string;
  sourceId: string;
  x: number;
  z: number;
  size: [number, number];
}>;

type WaterBody = {
  basin: WaterBasin;
  source: WaterSource;
};

export type InitialWaterBodies = {
  waterBasins: WaterBasin[];
  waterSources: WaterSource[];
};

const getBasinDepth = (terrainKind: WaterTerrainKind): number =>
  terrainKind === 'MARSH' ? 0.35 : 1.5;

const getBasinRadius = (basin: Pick<WaterBasin, 'size'>): number =>
  Math.max(...basin.size) / 2;

const createWaterBody = (
  basinId: string,
  sourceId: string,
  position: THREE.Vector3,
  size: [number, number],
  terrainKind: WaterTerrainKind,
  state: WaterSourceState,
  capacity: number,
  fillRatio: number,
): WaterBody => ({
  basin: {
    id: basinId,
    name: basinId,
    position,
    size,
    terrainKind,
    depth: getBasinDepth(terrainKind),
    rimHeight: 0.08,
    type: 'WATERBASIN',
    capacity,
    state: 'STABLE',
  },
  source: {
    id: sourceId,
    name: sourceId,
    basinId,
    type: 'WATERSOURCE',
    capacity,
    amount: capacity * fillRatio,
    state,
  },
});

const createFixedWaterBodies = (): WaterBody[] =>
  FIXED_WATER_BASIN_LAYOUT.map((waterBasin) =>
    createWaterBody(
      waterBasin.id,
      waterBasin.sourceId,
      new THREE.Vector3(waterBasin.x, WATER_BASIN_Y, waterBasin.z),
      waterBasin.size,
      'POND',
      'CLEAN',
      100,
      DEFAULT_FILL_RATIO,
    ));

const chooseSpringTerrainKind = (): WaterTerrainKind =>
  simulationRandom() < 0.2 ? 'MARSH' : 'POND';

const chooseSpringSize = (): [number, number] => [
  SPRING_MIN_SIZE + simulationRandom() * (SPRING_MAX_SIZE - SPRING_MIN_SIZE),
  SPRING_MIN_SIZE + simulationRandom() * (SPRING_MAX_SIZE - SPRING_MIN_SIZE),
];

const getSpringCapacity = (size: [number, number]): number =>
  SPRING_CAPACITY * ((size[0] * size[1]) / (SPRING_MAX_SIZE * SPRING_MAX_SIZE));

const getSpringRadius = (size: [number, number]): number =>
  Math.max(...size) / 2;

const getWaterBasinSpawnObstacle = (
  waterBasin: WaterBasin,
  candidateSize: [number, number],
): SpawnObstacle => ({
  position: waterBasin.position,
  minDistance:
    getBasinRadius(waterBasin)
    + getSpringRadius(candidateSize)
    + SPRING_SPAWN_CLEARANCE,
});

const chooseSpringState = (terrainKind: WaterTerrainKind): WaterSourceState => {
  if (terrainKind === 'MARSH') {
    return 'CLEAN';
  }

  return simulationRandom() < 0.18 ? 'POLLUTED' : 'CLEAN';
};

const createRegionalPonds = (fieldLimit: number, fixedWaterBodies: WaterBody[]): WaterBody[] => {
  const occupiedAreas = fixedWaterBodies.map(({ basin }) => getWaterBasinSpawnObstacle(basin, POND_SIZE));
  return getQuadrantCenters(fieldLimit / 2).flatMap((center, index) => {
    const position = findSpawnPosition(occupiedAreas, {
      halfWidth: POND_POSITION_VARIATION,
      maxAttempts: MAX_ATTEMPTS,
      y: WATER_BASIN_Y,
      center,
    });
    if (!position) return [];

    const pond = createWaterBody(
      `waterbasin_pond_${index}`,
      `watersource_pond_${index}`,
      position,
      POND_SIZE,
      'POND',
      'CLEAN',
      SPRING_CAPACITY,
      DEFAULT_FILL_RATIO,
    );
    occupiedAreas.push(getWaterBasinSpawnObstacle(pond.basin, POND_SIZE));
    return [pond];
  });
};

const createSpringWaterBodies = (
  occupiedAreas: SpawnObstacle[],
  fieldLimit: number,
): WaterBody[] => {
  const springs: WaterBody[] = [];

  for (let i = 0; i < SPRING_COUNT; i++) {
    const size = chooseSpringSize();
    const spawnPosition = findSpawnPosition(occupiedAreas, {
      halfWidth: fieldLimit - SPRING_EDGE_MARGIN,
      maxAttempts: MAX_ATTEMPTS,
      y: WATER_BASIN_Y,
    });

    if (!spawnPosition) {
      continue;
    }

    const terrainKind = chooseSpringTerrainKind();
    const state = chooseSpringState(terrainKind);
    const capacity = getSpringCapacity(size);
    const spring = createWaterBody(
      `waterbasin_spring_${i}`,
      `watersource_spring_${i}`,
      spawnPosition,
      size,
      terrainKind,
      state,
      capacity,
      state === 'CLEAN' ? DEFAULT_FILL_RATIO : POLLUTED_FILL_RATIO,
    );

    springs.push(spring);
    occupiedAreas.push({
      position: spawnPosition,
      minDistance: Math.max(SPRING_MIN_SPACING, getSpringRadius(size) * 2 + SPRING_SPAWN_CLEARANCE),
    });
  }

  return springs;
};

export const createInitialWaterBodies = (fieldLimit: number): InitialWaterBodies => {
  const fixedWaterBodies = createFixedWaterBodies();
  const regionalPonds = createRegionalPonds(fieldLimit, fixedWaterBodies);
  const permanentWaterBodies = [...fixedWaterBodies, ...regionalPonds];
  const occupiedAreas: SpawnObstacle[] = permanentWaterBodies.map((waterBody) =>
    getWaterBasinSpawnObstacle(waterBody.basin, [SPRING_MAX_SIZE, SPRING_MAX_SIZE]));
  const springWaterBodies = createSpringWaterBodies(occupiedAreas, fieldLimit);
  const waterBodies = [
    ...permanentWaterBodies,
    ...springWaterBodies,
  ];

  return {
    waterBasins: waterBodies.map((waterBody) => waterBody.basin),
    waterSources: waterBodies.map((waterBody) => waterBody.source),
  };
};
