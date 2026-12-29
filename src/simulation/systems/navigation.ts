import { Vector3 } from 'three';
import type { CreatureState } from '../../types/creature';
import { getXZDistance } from './space';

type Point = { x: number; z: number };
export type MovementObstacle = { position: Point; minDistance: number };

const RETRY_SECONDS = 3;
const GIVE_UP_SECONDS = 6;
const AVOID_SECONDS = 12;
const MIN_PROGRESS = 0.05;
export const ROUTE_LOOKAHEAD = 2.5;

// 線分上で障害物に一番近づく点を調べる。既に重なっている場合は離脱を許す。
export function isPathBlocked(start: Point, end: Point, obstacles: MovementObstacle[]) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared === 0) return false;
  return obstacles.some(({ position, minDistance }) => {
    const x = position.x - start.x;
    const z = position.z - start.z;
    const projection = x * dx + z * dz;
    if (projection <= 0) return false;
    const t = Math.min(1, projection / lengthSquared);
    const gapX = x - t * dx;
    const gapZ = z - t * dz;
    return gapX * gapX + gapZ * gapZ < minDistance * minDistance;
  });
}

export function steerTowardTarget(
  creature: CreatureState,
  direction: Vector3,
  distance: number,
  obstacles: MovementObstacle[],
  fieldLimit: number,
) {
  const { position, velocity } = creature;
  // 袋小路に入ったら、近い隙間も通れるように探索距離を短くして再探索する。
  const retry = (creature.navigation?.stalledSeconds ?? 0) >= RETRY_SECONDS;
  const lookahead = Math.min(distance, retry ? 0.75 : ROUTE_LOOKAHEAD);
  const end = new Vector3();
  const clear = (candidate: Vector3) => {
    end.copy(position).addScaledVector(candidate, lookahead);
    return Math.abs(end.x) <= fieldLimit && Math.abs(end.z) <= fieldLimit
      && !isPathBlocked(position, end, obstacles);
  };

  if (clear(direction)) return direction;
  const side = direction.x * velocity.z - direction.z * velocity.x >= 0 ? 1 : -1;
  const candidate = new Vector3();
  // 直進方向に近い方から左右を15度刻みで探す。同角度なら移動中の向きを優先する。
  for (let step = 1; step <= 12; step++) {
    const angle = step * Math.PI / 12;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle) * side;
    for (const offset of [sine, -sine]) {
      candidate.set(direction.x * cosine - direction.z * offset, 0,
        direction.z * cosine + direction.x * offset);
      if (clear(candidate)) return candidate;
    }
  }
  return candidate.set(0, 0, 0);
}

export function trackProgress(
  creature: CreatureState,
  targetId: string,
  target: Vector3,
  delta: number,
): CreatureState {
  const distance = getXZDistance(creature.position, target);
  const previous = creature.navigation;
  if (previous?.targetId !== targetId || distance <= previous.bestDistance - MIN_PROGRESS) {
    return { ...creature, navigation: { targetId, bestDistance: distance, stalledSeconds: 0 } };
  }

  const stalledSeconds = previous.stalledSeconds + delta;
  if (stalledSeconds >= GIVE_UP_SECONDS) {
    return {
      ...creature,
      navigation: undefined,
      avoidTarget: { id: targetId, remaining: AVOID_SECONDS },
    };
  }
  return { ...creature, navigation: { ...previous, stalledSeconds } };
}
