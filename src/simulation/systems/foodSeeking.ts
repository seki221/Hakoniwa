import * as THREE from 'three';
import type { CreatureState } from '../../types/creature';
import type { GrassBlade, PlantFood } from '../../types/vegetation';
import type { WaterBasin, WaterSource } from '../../types/waterSource';
import {
  type MovementContext,
  createInitialWanderDirection,
  createInitialWanderTimer,
  updateCreatureMovingTowardPosition,
  updateWanderingCreature,
} from './movement';
import { getXZDistance } from './space';
import { SIGHT_DISTANCE } from './perception';
import { MAX_SATIETY } from './hunger';

export const SEEK_FOOD_SATIETY = 65;
export const foodThreshold = (creature: CreatureState) =>
  SEEK_FOOD_SATIETY + 5 * (creature.traits?.caution ?? 0);
const GRASS_NUTRITION = 35;
const EATING_DISTANCE = 0.9;
export const MEAL_DURATION_SECONDS = 1;

export type FoodBehaviorResult = {
  creature: CreatureState;
  consumedFood: { kind: 'GRASS' | 'PLANT_FOOD'; id: string } | null;
};

type FoodTarget = {
  id: string;
  position: THREE.Vector3;
  nutrition: number;
  kind: 'GRASS' | 'PLANT_FOOD';
};

const setWandering = (creature: CreatureState): CreatureState => ({
  ...creature,
  state: 'WANDERING',
  targetFoodId: null,
  mealTimeRemaining: 0,
  wanderDirection: createInitialWanderDirection(),
  wanderTimer: createInitialWanderTimer(),
});

const findNearestFood = (
  creature: CreatureState,
  grassBlades: GrassBlade[],
  plantFoods: PlantFood[],
): FoodTarget | null => {
  let nearest: FoodTarget | null = null;
  let nearestDistance = Infinity;
  const avoid = creature.avoidTarget?.id;
  for (const plant of plantFoods) {
    if (!plant.isAvailable || plant.id === avoid) continue;
    const distance = getXZDistance(creature.position, plant.position);
    if (distance > SIGHT_DISTANCE && !creature.knownFoodIds?.includes(plant.id)) continue;
    const target = { id: plant.id, position: plant.position, nutrition: plant.nutrition, kind: 'PLANT_FOOD' as const };
    if (plant.id === creature.targetFoodId) return target;
    if (distance < nearestDistance) {
      nearest = target;
      nearestDistance = distance;
    }
  }
  for (const blade of grassBlades) {
    if (!blade.isEdible || blade.id === avoid) continue;
    const distance = getXZDistance(creature.position, blade.position);
    if (distance > SIGHT_DISTANCE) continue;
    if (distance >= nearestDistance && blade.id !== creature.targetFoodId) continue;
    nearest = { id: blade.id, position: blade.position, nutrition: GRASS_NUTRITION, kind: 'GRASS' };
    if (blade.id === creature.targetFoodId) return nearest;
    nearestDistance = distance;
  }
  return nearest;
};

export function startMeal(creature: CreatureState, nutrition: number): CreatureState {
  return {
    ...creature,
    hunger: Math.min(MAX_SATIETY, creature.hunger + nutrition),
    velocity: new THREE.Vector3(),
    state: 'EATING',
    mealTimeRemaining: MEAL_DURATION_SECONDS,
    targetFoodId: null,
  };
}

export const shouldCreatureSeekFood = (creature: CreatureState): boolean =>
  creature.state === 'HEADING_TO_FOOD'
  || creature.state === 'EATING'
  || creature.hunger <= foodThreshold(creature);

export const updateCreatureFoodBehavior = (
  creature: CreatureState,
  creatures: CreatureState[],
  grassBlades: GrassBlade[],
  plantFoods: PlantFood[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  delta: number,
  context: MovementContext,
): FoodBehaviorResult => {
  if (creature.state === 'EATING') {
    const mealTimeRemaining = (creature.mealTimeRemaining ?? 0) - delta;
    if (mealTimeRemaining > 0) {
      return { creature: { ...creature, mealTimeRemaining }, consumedFood: null };
    }
  }

  if (creature.hunger > foodThreshold(creature)) {
    return { creature: setWandering(creature), consumedFood: null };
  }

  const target = findNearestFood(creature, grassBlades, plantFoods);

  if (!target) {
    return {
      creature: updateWanderingCreature(
        creature.state === 'WANDERING' ? creature : setWandering(creature),
        creatures,
        waterBasins,
        waterSources,
        fieldLimit,
        delta,
        context,
      ),
      consumedFood: null,
    };
  }

  if (getXZDistance(creature.position, target.position) <= EATING_DISTANCE) {
    return {
      creature: startMeal(creature, target.nutrition),
      consumedFood: { kind: target.kind, id: target.id },
    };
  }

  const movedCreature = updateCreatureMovingTowardPosition(
    {
      ...creature,
      state: 'HEADING_TO_FOOD',
      mealTimeRemaining: 0,
      targetFoodId: target.id,
      targetWaterSourceId: null,
    },
    target.position,
    creatures,
    waterBasins,
    waterSources,
    fieldLimit,
    delta,
    { context, targetId: target.id },
  );

  return {
    creature: {
      ...movedCreature,
      state: 'HEADING_TO_FOOD',
      targetFoodId: target.id,
    },
    consumedFood: null,
  };
};
