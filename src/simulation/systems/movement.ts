import { getTreeSize } from './treeGrowth';
import { simulationRandom } from '../random';
import * as THREE from 'three';
import { getMaturityAge, type CreatureState } from '../../types/creature';
import type { GroundResource } from '../../types/world';
import type { Tree } from '../../types/vegetation';
import {
  getWaterBasinBySource,
  isActiveWaterSource,
  type WaterBasin,
  type WaterSource,
} from '../../types/waterSource';
import { isPathBlocked, ROUTE_LOOKAHEAD, steerTowardTarget, trackProgress, type MovementObstacle } from './navigation';
import { SIGHT_DISTANCE } from './perception';
import { recallSharedPlace } from './sharedExperience';
import { DEHYDRATED_THIRST } from './thirst';
import {
  CREATURE_RADIUS,
  getCreatureHeightAtPosition,
  getWaterBasinInteractionDistance,
  getXZDistance,
  isInsideActiveWaterSource,
} from './space';

// 生物間の隙間
const CREATURE_MIN_SPACING = 1;
// 基本探索速度
const BASE_WANDER_SPEED = 1.4;
// 目標速度へどれくらい素早く近づくか。大きいほどキビキビ、小さいほどヌルっと動く。
const STEERING_SMOOTHING = 1.5;
// 障害物や端にぶつかりそうな時に速度をどれくらい落とすか。
const BLOCKED_VELOCITY_DAMPING = 0.1;
// ぶつかりそうな時に、離脱方向へ出す速度倍率
const BLOCKED_ESCAPE_SPEED_MULTIPLIER = 0.7;
// 近づきすぎる前から避け始める距離
const AVOIDANCE_LOOKAHEAD = 1.2;
// 他オブジェクトから離れる力
const OBJECT_AVOIDANCE_WEIGHT = 2.2;
// フィールド端から避け始める距離
const FIELD_EDGE_MARGIN = 1.2;
// フィールド端から内側へ戻る力
const FIELD_EDGE_AVOIDANCE_WEIGHT = 1.6;
// 通常時の速度倍率
const NORMAL_SPEED_MULTIPLIER = 1;
// 水中では歩行時より抵抗を受ける
const WATER_SPEED_MULTIPLIER = 0.55;
// 脱水気味の速度倍率
const DEHYDRATED_SPEED_MULTIPLIER = 0.5;
// 最小歩行時間
const MIN_WALK_TIME = 1.8;
// 最大歩行時間
const MAX_WALK_TIME = 4.5;
// 最小休止時間
const MIN_PAUSE_TIME = 0.8;
// 最大休止時間
const MAX_PAUSE_TIME = 2.4;
// 歩行後に休止へ入る確率
const PAUSE_CHANCE = 0.35;
// 休止時に速度を落とす強さ
const PAUSE_BRAKING = 4;

export type MovementContext = {
  trees: Tree[];
  resources: GroundResource[];
};

type MovementOptions = {
  context?: MovementContext;
  targetId?: string;
  ignoredObstacleIds?: string[];
  speedMultiplier?: number;
};

type MovementConfig = MovementOptions & {
  targetDistance?: number;
  nextWanderDirection: THREE.Vector3;
  nextWanderTimer: number;
};

// ランダムな進行方向
const createRandomDirection = (): THREE.Vector3 => {
  const angle = simulationRandom() * Math.PI * 2;

  return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
};
const createZeroDirection = (): THREE.Vector3 => new THREE.Vector3(0, 0, 0);

const createWalkTimer = (): number =>
  MIN_WALK_TIME + simulationRandom() * (MAX_WALK_TIME - MIN_WALK_TIME);

const createPauseTimer = (): number =>
  MIN_PAUSE_TIME + simulationRandom() * (MAX_PAUSE_TIME - MIN_PAUSE_TIME);

// フィールド外へ出さない処理
const clampToField = (position: THREE.Vector3, fieldLimit: number): THREE.Vector3 =>
  new THREE.Vector3(
    THREE.MathUtils.clamp(position.x, -fieldLimit, fieldLimit),
    position.y,
    THREE.MathUtils.clamp(position.z, -fieldLimit, fieldLimit),
  );

// 移動時に避ける対象を集める処理
const getMovementObstacles = (
  creature: CreatureState,
  creatures: CreatureState[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  options: MovementOptions,
  range: number,
): MovementObstacle[] => {
  const obstacles: MovementObstacle[] = [];
  const include = (position: MovementObstacle['position'], minDistance: number) => {
    if (getXZDistance(creature.position, position) <= minDistance + range) {
      obstacles.push({ position, minDistance });
    }
  };
  for (const other of creatures) {
    if (other.id !== creature.id && !options.ignoredObstacleIds?.includes(other.id)) {
      include(other.position, CREATURE_MIN_SPACING);
    }
  }
  for (const source of waterSources) {
    if (options.ignoredObstacleIds?.includes(source.id) || !isActiveWaterSource(source)) continue;
    const basin = getWaterBasinBySource(source, waterBasins);
    if (basin) include(basin.position, getWaterBasinInteractionDistance(basin));
  }
  if (options.context) {
    for (const tree of options.context.trees) {
      if (!tree.life || tree.life.growth >= 0.5) include(tree, CREATURE_RADIUS + 0.25 * (tree.life?.growth ?? 1) * getTreeSize(tree).trunk);
    }
    for (const resource of options.context.resources) {
      if (resource.kind === 'STONE') include(resource, CREATURE_RADIUS + 0.5);
    }
  }
  return obstacles;
};

const getObjectAvoidanceVector = (
  position: THREE.Vector3,
  obstacles: MovementObstacle[],
): THREE.Vector3 =>
  obstacles.reduce((avoidanceVector, obstacle) => {
    const offset = new THREE.Vector3(position.x - obstacle.position.x, 0, position.z - obstacle.position.z);

    const distance = offset.length();
    const avoidanceDistance = obstacle.minDistance + AVOIDANCE_LOOKAHEAD;

    if (distance === 0) {
      return avoidanceVector.add(createRandomDirection());
    }

    if (distance >= avoidanceDistance) {
      return avoidanceVector;
    }

    const strength = (avoidanceDistance - distance) / avoidanceDistance;

    return avoidanceVector.add(offset.normalize().multiplyScalar(strength));
  }, new THREE.Vector3(0, 0, 0));

const getFieldEdgeAvoidanceVector = (position: THREE.Vector3, fieldLimit: number): THREE.Vector3 => {
  const avoidanceVector = new THREE.Vector3(0, 0, 0);
  const minSafePosition = -fieldLimit + FIELD_EDGE_MARGIN;
  const maxSafePosition = fieldLimit - FIELD_EDGE_MARGIN;

  if (position.x < minSafePosition) {
    avoidanceVector.x += (minSafePosition - position.x) / FIELD_EDGE_MARGIN;
  }

  if (position.x > maxSafePosition) {
    avoidanceVector.x -= (position.x - maxSafePosition) / FIELD_EDGE_MARGIN;
  }

  if (position.z < minSafePosition) {
    avoidanceVector.z += (minSafePosition - position.z) / FIELD_EDGE_MARGIN;
  }

  if (position.z > maxSafePosition) {
    avoidanceVector.z -= (position.z - maxSafePosition) / FIELD_EDGE_MARGIN;
  }

  return avoidanceVector;
};

const getSteeredDirection = (
  position: THREE.Vector3,
  wanderDirection: THREE.Vector3,
  obstacles: MovementObstacle[],
  fieldLimit: number,
): THREE.Vector3 => {
  const objectAvoidance = getObjectAvoidanceVector(position, obstacles)
    .multiplyScalar(OBJECT_AVOIDANCE_WEIGHT);
  const fieldEdgeAvoidance = getFieldEdgeAvoidanceVector(position, fieldLimit)
    .multiplyScalar(FIELD_EDGE_AVOIDANCE_WEIGHT);
  const steeredDirection = wanderDirection
    .clone()
    .add(objectAvoidance)
    .add(fieldEdgeAvoidance);

  if (steeredDirection.lengthSq() === 0) {
    return createRandomDirection();
  }

  return steeredDirection.normalize();
};

const getEscapeDirection = (
  position: THREE.Vector3,
  obstacles: MovementObstacle[],
  fallbackDirection: THREE.Vector3,
  fieldLimit: number,
): THREE.Vector3 => {
  const escapeDirection = getObjectAvoidanceVector(position, obstacles)
    .add(getFieldEdgeAvoidanceVector(position, fieldLimit));

  if (escapeDirection.lengthSq() > 0) {
    return escapeDirection.normalize();
  }

  if (fallbackDirection.lengthSq() > 0) {
    return fallbackDirection.clone().negate().normalize();
  }

  return createRandomDirection();
};

export const createInitialWanderDirection = createRandomDirection;

export const createInitialWanderTimer = createWalkTimer;

const getThirstSpeedMultiplier = (creature: CreatureState): number =>
  creature.thirst >= DEHYDRATED_THIRST
    ? DEHYDRATED_SPEED_MULTIPLIER
    : NORMAL_SPEED_MULTIPLIER;

const updateCreatureMovement = (
  creature: CreatureState,
  desiredDirection: THREE.Vector3,
  creatures: CreatureState[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  delta: number,
  config: MovementConfig,
): CreatureState => {
  const growth = Math.min(1, creature.age / getMaturityAge(creature));
  const speedMultiplier = (config.speedMultiplier ?? getThirstSpeedMultiplier(creature)) * (0.72 + growth * 0.28);
  const range = Math.max(ROUTE_LOOKAHEAD, delta * Math.max(BASE_WANDER_SPEED * speedMultiplier, creature.velocity.length()));
  const obstacles = getMovementObstacles(creature, creatures, waterBasins, waterSources, config, range);
  const steeredDirection = config.targetDistance === undefined
    ? getSteeredDirection(creature.position, desiredDirection, obstacles, fieldLimit)
    : steerTowardTarget(creature, desiredDirection, config.targetDistance, obstacles, fieldLimit);
  // 目標速度。いきなりこの速度にせず、下のlerpで現在速度から徐々に近づける。
  const desiredVelocity = steeredDirection
    .clone()
    .multiplyScalar(BASE_WANDER_SPEED * speedMultiplier);
  const steeringAmount = 1 - Math.exp(-STEERING_SMOOTHING * delta);
  const velocity = creature.velocity.clone().lerp(desiredVelocity, steeringAmount);
  // 次の位置を計算
  const rawNextPosition = creature.position.clone().add(velocity.clone().multiplyScalar(delta));
  const nextPosition = clampToField(rawNextPosition, fieldLimit);
  const hitFieldEdge = !nextPosition.equals(rawNextPosition);
  nextPosition.y = getCreatureHeightAtPosition(nextPosition, waterBasins, waterSources);
  // 衝突判定
  if (isPathBlocked(creature.position, nextPosition, obstacles)) {
    const escapeDirection = config.targetDistance === undefined
      ? getEscapeDirection(creature.position, obstacles, steeredDirection, fieldLimit)
      : steeredDirection;
    const escapeVelocity = escapeDirection
      .clone()
      .multiplyScalar(BASE_WANDER_SPEED * speedMultiplier * BLOCKED_ESCAPE_SPEED_MULTIPLIER);
    const escapePosition = clampToField(
      creature.position.clone().add(escapeVelocity.clone().multiplyScalar(delta)),
      fieldLimit,
    );
    escapePosition.y = getCreatureHeightAtPosition(escapePosition, waterBasins, waterSources);
    const canEscape = !isPathBlocked(creature.position, escapePosition, obstacles);

    return {
      ...creature,
      position: canEscape ? escapePosition : creature.position,
      velocity: canEscape
        ? escapeVelocity
        : escapeVelocity.multiplyScalar(BLOCKED_VELOCITY_DAMPING),
      wanderDirection: escapeDirection,
      wanderTimer: createWalkTimer(),
    };
  }

  const inWater = isInsideActiveWaterSource(nextPosition, waterBasins, waterSources);
  if (inWater) {
    velocity.multiplyScalar(WATER_SPEED_MULTIPLIER);
    nextPosition.copy(clampToField(
      creature.position.clone().add(velocity.clone().multiplyScalar(delta)),
      fieldLimit,
    ));
    nextPosition.y = getCreatureHeightAtPosition(nextPosition, waterBasins, waterSources);
  }

  const appliedVelocity = hitFieldEdge && delta > 0
    ? nextPosition.clone().sub(creature.position).divideScalar(delta)
    : velocity;

  return {
    ...creature,
    position: nextPosition,
    velocity: appliedVelocity,
    wanderDirection: config.nextWanderDirection,
    wanderTimer: config.nextWanderTimer,
  };
};

const isPausedDirection = (direction: THREE.Vector3): boolean => direction.lengthSq() === 0;

const updatePausedCreature = (
  creature: CreatureState,
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  delta: number,
  nextWanderTimer: number,
  creatures: CreatureState[],
  context?: MovementContext,
): CreatureState => {
  const brakingAmount = 1 - Math.exp(-PAUSE_BRAKING * delta);
  const velocity = creature.velocity.clone().lerp(createZeroDirection(), brakingAmount);
  const position = clampToField(
    creature.position.clone().add(velocity.clone().multiplyScalar(delta)),
    fieldLimit,
  );
  const obstacles = getMovementObstacles(creature, creatures, waterBasins, waterSources, { context }, velocity.length() * delta);
  if (isPathBlocked(creature.position, position, obstacles)) {
    position.copy(creature.position);
    velocity.set(0, 0, 0);
  }
  position.y = getCreatureHeightAtPosition(position, waterBasins, waterSources);

  return {
    ...creature,
    position,
    velocity,
    wanderDirection: createZeroDirection(),
    wanderTimer: nextWanderTimer,
  };
};

function chooseWanderDirection(creature: CreatureState, neighbors: CreatureState[]) {
  const direction = createRandomDirection();
  if (!creature.traits) return direction;
  const { curiosity, sociability } = creature.traits;
  direction.addScaledVector(creature.wanderDirection, curiosity * 0.8);
  const center = new THREE.Vector3();
  let count = 0;
  for (const other of neighbors) {
    if (other.id === creature.id || getXZDistance(other.position, creature.position) > SIGHT_DISTANCE) continue;
    center.add(other.position);
    count++;
  }
  if (count > 0) {
    center.divideScalar(count).sub(creature.position);
    center.y = 0;
    if (center.length() > 3) direction.addScaledVector(center.normalize(), sociability * 1.4);
  }
  return direction.normalize();
}

export const updateWanderingCreature = (
  creature: CreatureState,
  creatures: CreatureState[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  delta: number,
  context?: MovementContext,
  recallPlaces = false,
): CreatureState => {
  if (creature.navigation) creature = { ...creature, navigation: undefined };
  const wasPaused = isPausedDirection(creature.wanderDirection);
  const shouldChooseNextAction = creature.wanderTimer <= 0;

  if (shouldChooseNextAction && !wasPaused && simulationRandom() < PAUSE_CHANCE) {
    return updatePausedCreature(creature, waterBasins, waterSources, fieldLimit, delta, createPauseTimer(), creatures, context);
  }

  if (wasPaused && !shouldChooseNextAction) {
    return updatePausedCreature(
      creature,
      waterBasins,
      waterSources,
      fieldLimit,
      delta,
      creature.wanderTimer - delta,
      creatures,
      context,
    );
  }

  const wanderDirection = shouldChooseNextAction
    ? chooseWanderDirection(creature, creatures)
    : creature.wanderDirection;
  if (shouldChooseNextAction && recallPlaces && creature.sharedExperience) {
    const recall = recallSharedPlace(creature);
    if (recall) {
      const { place, weight } = recall;
      const offset = new THREE.Vector3(place.x - creature.position.x, 0, place.z - creature.position.z);
      wanderDirection.addScaledVector(offset.normalize(), weight).normalize();
      creature = { ...creature, sharedExperience: {
        ...creature.sharedExperience, lastRecall: { age: creature.age, place },
      } };
    }
  }
  const wanderTimer = shouldChooseNextAction
    ? createWalkTimer() * (1 + (creature.traits?.curiosity ?? 0) * 0.6)
    : creature.wanderTimer - delta;

  return updateCreatureMovement(
    creature,
    wanderDirection,
    creatures,
    waterBasins,
    waterSources,
    fieldLimit,
    delta,
    {
      context,
      nextWanderDirection: wanderDirection,
      nextWanderTimer: wanderTimer,
    },
  );
};

export const updateCreatureMovingTowardPosition = (
  creature: CreatureState,
  targetPosition: THREE.Vector3,
  creatures: CreatureState[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  delta: number,
  options: MovementOptions = {},
): CreatureState => {
  const desiredDirection = targetPosition.clone().sub(creature.position);
  desiredDirection.y = 0;

  if (desiredDirection.lengthSq() === 0) {
    return {
      ...creature,
      velocity: new THREE.Vector3(0, 0, 0),
    };
  }

  const targetDistance = desiredDirection.length();
  const moved = updateCreatureMovement(
    creature,
    desiredDirection.normalize(),
    creatures,
    waterBasins,
    waterSources,
    fieldLimit,
    delta,
    {
      ...options,
      targetDistance,
      nextWanderDirection: creature.wanderDirection,
      nextWanderTimer: creature.wanderTimer,
    },
  );
  return options.targetId ? trackProgress(moved, options.targetId, targetPosition, delta) : moved;
};
