import * as THREE from 'three';
import type { CreatureState } from '../../types/creature';
import type { WaterBasin, WaterSource } from '../../types/waterSource';
import type { DrinkableWaterTarget } from './waterKnowledge';
import { DEHYDRATED_THIRST } from './thirst';
import {
  type MovementContext,
  createInitialWanderDirection,
  createInitialWanderTimer,
  updateCreatureMovingTowardPosition,
  updateWanderingCreature,
} from './movement';
import {
  getWaterBasinInteractionDistance,
  getXZDistance,
} from './space';

export const SEEK_WATER_THIRST = 15;
export function waterThreshold(creature: CreatureState): number {
  return SEEK_WATER_THIRST - 3 * (creature.traits?.caution ?? 0);
}

export const DRINK_RATE = 10;
const FULLY_REHYDRATED_THIRST = 0;
const FAMILIAR_WATER_EXTRA_DISTANCE = 4;

const getTargetWaterSource = (
  creature: CreatureState,
  targets: DrinkableWaterTarget[],
): DrinkableWaterTarget | null => {
  let nearest: DrinkableWaterTarget | null = null;
  let nearestDistance = Infinity;
  let familiar: DrinkableWaterTarget | null = null;
  let familiarDistance = Infinity;
  const isDehydrated = creature.thirst >= DEHYDRATED_THIRST;
  for (const target of targets) {
    if (creature.avoidTarget?.id === target.source.id) continue;
    if (!creature.knownWaterSources?.some(({ sourceId }) => sourceId === target.source.id)) continue;
    if (target.source.id === creature.targetWaterSourceId) {
      return target;
    }

    const distance = Math.max(0, getXZDistance(creature.position, target.basin.position)
      - getWaterBasinInteractionDistance(target.basin));
    if (distance < nearestDistance) {
      nearest = target;
      nearestDistance = distance;
    }
    if (target.source.id === creature.familiarWaterSourceId) {
      familiar = target;
      familiarDistance = distance;
    }
  }
  return !isDehydrated && familiar && familiarDistance <= nearestDistance + FAMILIAR_WATER_EXTRA_DISTANCE
    ? familiar
    : nearest;
};

const isAtWaterSource = (
  creature: CreatureState,
  waterBasin: WaterBasin,
): boolean =>
  getXZDistance(creature.position, waterBasin.position)
    <= getWaterBasinInteractionDistance(waterBasin);

const getWaterApproachPosition = (
  creature: CreatureState,
  waterBasin: WaterBasin,
): THREE.Vector3 => {
  const directionFromWater = creature.position.clone().sub(waterBasin.position);
  directionFromWater.y = 0;

  if (directionFromWater.lengthSq() === 0) {
    directionFromWater.copy(createInitialWanderDirection());
  }

  return waterBasin.position
    .clone()
    .add(
      directionFromWater
        .normalize()
        .multiplyScalar(getWaterBasinInteractionDistance(waterBasin)),
    );
};

const setWandering = (creature: CreatureState): CreatureState => ({
  ...creature,
  state: 'WANDERING',
  navigation: undefined,
  targetWaterSourceId: null,
  targetFoodId: null,
  wanderDirection: createInitialWanderDirection(),
  wanderTimer: createInitialWanderTimer(),
});

const drinkFromWaterSource = (
  creature: CreatureState,
  waterSource: WaterSource,
  delta: number,
): CreatureState => {
  const thirst = Math.max(
    creature.thirst - DRINK_RATE * delta,
    FULLY_REHYDRATED_THIRST,
  );

  if (thirst <= FULLY_REHYDRATED_THIRST) {
    return setWandering({
      ...creature,
      thirst,
      familiarWaterSourceId: waterSource.id,
      velocity: new THREE.Vector3(0, 0, 0),
    });
  }

  return {
    ...creature,
    thirst,
    velocity: new THREE.Vector3(0, 0, 0),
    state: 'DRINKING',
    navigation: undefined,
    targetWaterSourceId: waterSource.id,
  };
};

const headToWaterSource = (
  creature: CreatureState,
  creatures: CreatureState[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  waterTarget: DrinkableWaterTarget,
  fieldLimit: number,
  delta: number,
  context?: MovementContext,
): CreatureState => {
  if (isAtWaterSource(creature, waterTarget.basin)) {
    return drinkFromWaterSource(creature, waterTarget.source, delta);
  }

  const approachPosition = getWaterApproachPosition(creature, waterTarget.basin);
  return updateCreatureMovingTowardPosition(
    {
      ...creature,
      state: 'HEADING_TO_WATER',
      targetWaterSourceId: waterTarget.source.id,
      targetFoodId: null,
    },
    approachPosition,
    creatures,
    waterBasins,
    waterSources,
    fieldLimit,
    delta,
    {
      context,
      targetId: waterTarget.source.id,
      ignoredObstacleIds: [waterTarget.source.id],
    },
  );
};

export const updateCreatureWaterBehavior = (
  creature: CreatureState,
  creatures: CreatureState[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  drinkableWaterTargets: DrinkableWaterTarget[],
  fieldLimit: number,
  delta: number,
  context?: MovementContext,
): CreatureState => {
  if (!shouldCreatureSeekWater(creature)) {
    return updateWanderingCreature(
      {
        ...creature,
        targetWaterSourceId: null,
      },
      creatures,
      waterBasins,
      waterSources,
      fieldLimit,
      delta,
      context,
    );
  }

  const waterTarget = getTargetWaterSource(creature, drinkableWaterTargets);

  if (!waterTarget) {
    return updateWanderingCreature(
      { ...creature, state: 'WANDERING', targetWaterSourceId: null, targetFoodId: null },
      creatures,
      waterBasins,
      waterSources,
      fieldLimit,
      delta,
      context,
    );
  }

  return headToWaterSource(creature, creatures, waterBasins, waterSources, waterTarget, fieldLimit, delta, context);
};

export const shouldCreatureSeekWater = (creature: CreatureState): boolean =>
  creature.state === 'HEADING_TO_WATER'
  || creature.state === 'DRINKING'
  || creature.thirst >= waterThreshold(creature);
