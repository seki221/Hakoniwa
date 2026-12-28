import { chooseRainShelter, createTrees, updateRainShelter } from './systems/rainShelter';
import type { WorldState } from '../types/world';
import {
  recoverRestingCreature,
  shouldForceRest,
  shouldKeepResting,
  updateStaminaAfterActivity,
} from './systems/fatigue';
import { updateThirst } from './systems/thirst';
import { LEGACY_FIELD_LIMIT } from './systems/space';
import { updateWorldTime } from './systems/time';
import { updateWeather } from './systems/Weather';
import { SEEK_WATER_THIRST, updateCreatureWaterBehavior } from './systems/waterSeeking';
import { updateWaterSources } from './systems/waterSourceLifecycle';
import { getDrinkableWaterTargets, updateWaterKnowledge } from './systems/waterKnowledge';
import { updateCreatureLifeCycles, type CreatureDeath } from './systems/lifeCycle';
import { updateHunger } from './systems/hunger';
import { updateCreatureMovingTowardPosition } from './systems/movement';
import {
  assignRestAreas, createRestAreas, getRestAreaForReturn, getRestAreaTarget, isInRestArea,
} from './systems/restAreas';
import {
  shouldCreatureSeekFood,
  updateCreatureFoodBehavior,
} from './systems/foodSeeking';
import { shouldCreatureSeekWater } from './systems/waterSeeking';
import { consumeGrassBlade, updateGrassRegrowth } from './systems/grassLifecycle';
import {
  consumePlantFood,
  updatePlantFoodRegrowth,
} from './systems/plantFoodLifecycle';

export const stepWorld = (
  world: WorldState,
  delta: number,
): { world: WorldState; deaths: CreatureDeath[] } => {
  const fieldLimit = world.fieldLimit ?? LEGACY_FIELD_LIMIT;
  const trees = world.trees ?? createTrees(fieldLimit, world.waterBasins);
  const restAreas = world.restAreas ?? createRestAreas(fieldLimit, world.waterBasins);
  const housedCreatures = world.restAreas ? world.creatures : assignRestAreas(world.creatures, restAreas);
  const time = updateWorldTime(world.time, delta);
  const weather = updateWeather(world.weather, delta * time.speed);
  const elapsedGameMinutes = delta * time.speed;
  const drinkableWaterTargets = getDrinkableWaterTargets(world.waterBasins, world.waterSources);
  const shouldUpdateWaterKnowledge = world.time.tick === 0
    || Math.floor(time.elapsedSeconds) > Math.floor(world.time.elapsedSeconds)
    || housedCreatures.some((creature) => creature.knownWaterSources === undefined);
  const informedCreatures = shouldUpdateWaterKnowledge
    ? updateWaterKnowledge(housedCreatures, drinkableWaterTargets)
    : housedCreatures;
  const needyCreatures = informedCreatures.map((creature) =>
    updateHunger(
      updateThirst(creature, elapsedGameMinutes),
      elapsedGameMinutes,
    ));
  let grassBlades = updateGrassRegrowth(world.grassBlades, time.elapsedSeconds);
  let plantFoods = updatePlantFoodRegrowth(world.plantFoods, time.elapsedSeconds);

  const creatures = needyCreatures.reduce<WorldState['creatures']>(
    (updatedCreatures, previousCreature, index) => {
      const movementContext = [
        ...updatedCreatures,
        ...needyCreatures.slice(index + 1),
      ];

      const needsWater = shouldCreatureSeekWater(previousCreature);
      const shelter = weather.condition === 'RAIN' && !needsWater
        && previousCreature.state !== 'EATING'
        && (!shouldForceRest(previousCreature) || previousCreature.state === 'SHELTERING')
        && !shouldKeepResting(previousCreature)
        ? chooseRainShelter(previousCreature, movementContext, trees)
        : undefined;

      if (shelter) {
        const sheltered = updateRainShelter(previousCreature, shelter, movementContext,
          world, time, fieldLimit, delta);
        const updated = sheltered.state === 'SHELTERING'
          ? sheltered
          : updateStaminaAfterActivity(previousCreature, sheltered, time, delta);
        if (updated.state === 'RESTING') delete updated.rainShelter;
        return [...updatedCreatures, updated];
      }

      let creature = previousCreature;
      if (previousCreature.rainShelter) {
        creature = { ...previousCreature, state: 'WANDERING' };
        delete creature.rainShelter;
      }
      const needsFood = shouldCreatureSeekFood(creature);
      const restArea = needsWater || needsFood ? undefined : getRestAreaForReturn(creature, restAreas);
      const isRestingOnWayToWater = creature.targetWaterSourceId !== null && shouldKeepResting(creature);
      const shouldRest = isRestingOnWayToWater || (
        creature.thirst < SEEK_WATER_THIRST
        && (shouldForceRest(creature) || shouldKeepResting(creature) || (restArea && isInRestArea(creature, restArea)))
      );
      let updatedCreature = shouldRest
        ? recoverRestingCreature(creature, time, delta)
        : creature;

      if (!shouldRest) {
        if (needsWater) {
          updatedCreature = updateCreatureWaterBehavior(
            creature,
            movementContext,
            world.waterBasins,
            world.waterSources,
            drinkableWaterTargets,
            fieldLimit,
            delta,
          );
        } else if (needsFood) {
          const foodResult = updateCreatureFoodBehavior(
            creature,
            movementContext,
            grassBlades,
            plantFoods,
            world.waterBasins,
            world.waterSources,
            fieldLimit,
            delta,
          );
          updatedCreature = foodResult.creature;

          if (foodResult.consumedFood?.kind === 'GRASS') {
            grassBlades = grassBlades.map((grassBlade) =>
              grassBlade.id === foodResult.consumedFood?.id
                ? consumeGrassBlade(grassBlade, time.elapsedSeconds)
                : grassBlade);
          }

          if (foodResult.consumedFood?.kind === 'PLANT_FOOD') {
            plantFoods = plantFoods.map((plantFood) =>
              plantFood.id === foodResult.consumedFood?.id
                ? consumePlantFood(plantFood, time.elapsedSeconds)
                : plantFood);
          }
        } else if (restArea) {
          updatedCreature = updateCreatureMovingTowardPosition(
            { ...creature, state: 'RETURNING_TO_REST_AREA' },
            getRestAreaTarget(restArea),
            movementContext,
            world.waterBasins,
            world.waterSources,
            fieldLimit,
            delta,
          );
        } else {
          updatedCreature = updateCreatureWaterBehavior(
            creature.state === 'RETURNING_TO_REST_AREA' ? { ...creature, state: 'WANDERING' } : creature,
            movementContext,
            world.waterBasins,
            world.waterSources,
            drinkableWaterTargets,
            fieldLimit,
            delta,
          );
        }

        updatedCreature = updateStaminaAfterActivity(
          creature,
          updatedCreature,
          time,
          delta,
        );
      }

      return [...updatedCreatures, updatedCreature];
    },
    [],
  );

  const waterSources = updateWaterSources(
    world.waterSources,
    world.waterBasins,
    creatures,
    time,
    weather,
    delta,
  );
  const { creatures: livingCreatures, deaths, births } = updateCreatureLifeCycles(
    creatures,
    world.waterBasins,
    waterSources,
    fieldLimit,
    delta,
  );
  const totals = world.populationTotals ?? { births: 0, deaths: 0, startedDay: world.time.day };
  const populationTotals = births || deaths.length
    ? { ...totals, births: totals.births + births, deaths: totals.deaths + deaths.length }
    : totals;

  return {
    world: {
      ...world,
      time,
      weather,
      trees,
      restAreas,
      creatures: livingCreatures,
      populationTotals,
      grassBlades,
      plantFoods,
      waterSources,
    },
    deaths,
  };
};
