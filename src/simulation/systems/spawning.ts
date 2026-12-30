import { simulationRandom } from '../random';
import * as THREE from 'three';

export type SpawnConfig = {
  halfWidth: number;
  maxAttempts: number;
  y: number;
  center?: { x: number; z: number };
};

export type SpawnObstacle = {
  position: THREE.Vector3;
  minDistance: number;
};

export const getQuadrantCenters = (offset: number) =>
  [-offset, offset].flatMap((x) => [-offset, offset].map((z) => ({ x, z })));

export const isTooClose = (
  pos1: THREE.Vector3,
  pos2: THREE.Vector3,
  minDistance: number,
): boolean => {
  const dx = pos1.x - pos2.x;
  const dz = pos1.z - pos2.z;

  return Math.sqrt(dx * dx + dz * dz) < minDistance;
};

export const findSpawnPosition = (
  occupiedAreas: SpawnObstacle[],
  config: SpawnConfig,
): THREE.Vector3 | null => {
  for (let attempt = 0; attempt < config.maxAttempts; attempt++) {
    const randomX = (config.center?.x ?? 0) + (simulationRandom() * 2 - 1) * config.halfWidth;
    const randomZ = (config.center?.z ?? 0) + (simulationRandom() * 2 - 1) * config.halfWidth;
    const candidatePos = new THREE.Vector3(randomX, config.y, randomZ);
    const isOccupied = occupiedAreas.some((area) =>
      isTooClose(candidatePos, area.position, area.minDistance),
    );

    if (!isOccupied) {
      return candidatePos;
    }
  }

  return null;
};
