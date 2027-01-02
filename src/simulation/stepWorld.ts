import { ADULT_AGE, type CreatureState } from '../types/creature';
import type { WorldState } from '../types/world';
import { recoverRestingCreature, shouldForceRest, shouldKeepResting, updateStaminaAfterActivity } from './systems/fatigue';
import { canPickNearbyFruit, GRASS_NUTRITION, shouldCreatureSeekFood, startMeal, updateCreatureFoodBehavior } from './systems/foodSeeking';
import { rememberTaste } from './systems/foragingExperience';
import { dropCarriedFruit, eatCarriedFruit, takeFruit, updateFruitTransport } from './systems/fruitInteractions';
import { updateGrassPopulation } from './systems/grassEcology';
import { consumeGrassBlade, updateGrassRegrowth } from './systems/grassLifecycle';
import { spendMovementEnergy, updateHunger, URGENT_HUNGER } from './systems/hunger';
import { REPRODUCTION_PROFILE, updateCreatureLifeCycles, type CreatureDeath } from './systems/lifeCycle';
import { rememberSharedTime } from './systems/sharedExperience';
import { updateCreatureMovingTowardPosition, updateWanderingCreature } from './systems/movement';
import { initialTraits, learnSurroundings, nearbyParent } from './systems/perception';
import { updatePlantEcology } from './systems/plantEcology';
import { consumePlantFood, updatePlantFoodRegrowth } from './systems/plantFoodLifecycle';
import { chooseRainShelter, createTrees, getShelters, updateRainShelter } from './systems/rainShelter';
import { chooseRememberedRainRest, restAtRememberedPlace, updateRainExperience } from './systems/rainExperience';
import { assignRestAreas, createRestAreas, getRestAreaForReturn, getRestAreaTarget, isInRestArea } from './systems/restAreas';
import { createResources, updateHomeKnowledge, updateSettlement } from './systems/settlement';
import { updateSoilMoisture } from './systems/soil';
import { getXZDistance, LEGACY_FIELD_LIMIT } from './systems/space';
import { updateThirst } from './systems/thirst';
import { updateWorldTime } from './systems/time';
import { updateWeather } from './systems/Weather';
import { getDrinkableWaterTargets, updateWaterKnowledge, type DrinkableWaterTarget } from './systems/waterKnowledge';
import { shouldCreatureSeekWater, updateCreatureWaterBehavior, waterThreshold } from './systems/waterSeeking';
import { updateWaterSources } from './systems/waterSourceLifecycle';

type StepState = WorldState & Required<Pick<WorldState, 'trees' | 'resources' | 'restAreas' | 'growthSeconds'>>;

function seekFood(creature: CreatureState, neighbors: CreatureState[], world: StepState, delta: number) {
  const { waterBasins, waterSources, grassBlades, plantFoods, growthSeconds } = world;
  if (creature.state !== 'EATING') {
    if (creature.cargo === 'FOOD') return startMeal({ ...creature, cargo: undefined }, 55);
    const home = world.restAreas.find((area) => area.id === creature.homeid);
    if (home?.stock && home.stock.FOOD > 0 && isInRestArea(creature, home)) {
      const stock = { ...home.stock, FOOD: home.stock.FOOD - 1 };
      world.restAreas = world.restAreas.map((area) => area === home ? { ...area, stock } : area);
      return startMeal(creature, 55);
    }
  }
  const result = updateCreatureFoodBehavior(creature, neighbors, grassBlades, plantFoods,
    waterBasins, waterSources, world.fieldLimit ?? LEGACY_FIELD_LIMIT, delta, world, world.plantEcology);
  const food = result.reachedFood;
  if (!food) return result.creature;
  const picker = result.creature;
  if (food.kind === 'SEED') {
    // The animal mouths the hard seed and leaves it where it found it.
    return rememberTaste(picker, startMeal(picker, 0), 'SEED');
  }
  if (food.kind === 'GRASS') {
    if (world.plantEcology) {
      world.grassBlades = grassBlades.filter((blade) => blade.id !== food.id);
      if (world.grassPopulation) {
        world.grassPopulation = { ...world.grassPopulation, grazed: world.grassPopulation.grazed + 1 };
      }
    } else {
      world.grassBlades = grassBlades.map((blade) =>
        blade.id === food.id ? consumeGrassBlade(blade, growthSeconds, waterBasins) : blade);
    }
    const meal = startMeal(picker, GRASS_NUTRITION);
    return world.plantEcology ? rememberTaste(picker, meal, 'GRASS') : meal;
  }
  const plant = plantFoods.find(({ id }) => id === food.id);
  if (!plant) return picker;
  if (world.plantEcology && plant.fruit) return takeFruit(picker, plant, world);
  world.plantFoods = plantFoods.map((item) =>
    item === plant ? consumePlantFood(item, growthSeconds, waterBasins) : item);
  return startMeal(picker, plant.nutrition);
}

function act(
  previous: CreatureState, neighbors: CreatureState[], world: StepState,
  water: DrinkableWaterTarget[], delta: number, recallPlaces: boolean,
): CreatureState {
  const { time, weather, trees, restAreas, waterBasins, waterSources } = world;
  const limit = world.fieldLimit ?? LEGACY_FIELD_LIMIT;
  const needsWater = shouldCreatureSeekWater(previous);
  const needsFood = !previous.heldItem && (shouldCreatureSeekFood(previous)
    || (world.plantEcology && world.plantFoods.some((food) => canPickNearbyFruit(previous, food))));
  const home = needsWater || needsFood ? undefined : getRestAreaForReturn(previous, restAreas);
  const resting = shouldKeepResting(previous);
  const creature = { ...previous, followingParentId: undefined, targetResourceId: undefined };
  if (weather.condition === 'RAIN' && !needsWater && creature.hunger > URGENT_HUNGER
    && creature.state !== 'EATING' && !resting && (!shouldForceRest(creature) || creature.state === 'SHELTERING')) {
    if (world.plantEcology) {
      const place = chooseRememberedRainRest(creature, neighbors);
      if (place && creature.rainExperience?.exposure !== undefined) {
        return restAtRememberedPlace(creature, place, neighbors, world, limit, delta);
      }
    } else {
      const shelter = chooseRainShelter(creature, neighbors, getShelters(trees, restAreas));
      if (shelter) return updateRainShelter(creature, shelter, neighbors, world, time, limit, delta, world);
    }
  }
  if (creature.rainShelter || creature.rainRestTarget) {
    creature.rainShelter = undefined;
    creature.rainRestTarget = undefined;
    creature.state = 'WANDERING';
  }
  if ((resting && creature.targetWaterSourceId) || (creature.thirst < waterThreshold(creature)
    && (shouldForceRest(creature) || resting || (home && isInRestArea(creature, home))))) {
    return recoverRestingCreature(creature, time, delta);
  }
  if (needsWater) {
    return updateCreatureWaterBehavior(creature, neighbors, waterBasins, waterSources, water, limit, delta, world);
  }
  if (creature.heldItem) {
    const eating = eatCarriedFruit(creature, world);
    if (eating) return eating;
  }
  if (needsFood) return seekFood(creature, neighbors, world, delta);
  if (home) {
    return updateCreatureMovingTowardPosition(
      { ...creature, state: 'RETURNING_TO_REST_AREA' }, getRestAreaTarget(home),
      neighbors, waterBasins, waterSources, limit, delta, { context: world, targetId: home.id },
    );
  }

  const parent = nearbyParent(creature, neighbors);
  if (parent && getXZDistance(creature.position, parent.position) > 2.4) {
    return updateCreatureMovingTowardPosition(
      { ...creature, state: 'FOLLOWING_PARENT', followingParentId: parent.id },
      parent.position, neighbors, waterBasins, waterSources, limit, delta, { context: world, targetId: parent.id },
    );
  }
  if (!world.plantEcology && creature.age >= ADULT_AGE) {
    const work = updateSettlement({ ...creature, targetResourceId: previous.targetResourceId }, world, neighbors, delta);
    if (work) return work;
  }
  return updateWanderingCreature({ ...creature, state: 'WANDERING' }, neighbors, waterBasins, waterSources, limit, delta, world, recallPlaces);
}

export const stepWorld = (
  world: WorldState,
  delta: number,
  sharedWeather?: WorldState['weather'],
  sharedPlaces: 'off' | 'record' | 'recall' = 'recall',
): { world: WorldState; deaths: CreatureDeath[] } => {
  const fieldLimit = world.fieldLimit ?? LEGACY_FIELD_LIMIT;
  const experiment = Boolean(world.plantEcology);
  const restAreas = experiment ? [] : world.restAreas ?? createRestAreas(fieldLimit, world.waterBasins);
  const housed = experiment || world.restAreas ? world.creatures : assignRestAreas(world.creatures, restAreas);
  const time = updateWorldTime(world.time, delta);
  const minutes = delta * time.speed;
  const weather = sharedWeather ?? updateWeather(world.weather, minutes);
  const soilMoisture = updateSoilMoisture(world.soilMoisture ?? 0.5, weather, minutes);
  const growthSeconds = (world.growthSeconds ?? world.time.elapsedSeconds) + delta * (0.5 + soilMoisture);
  const water = getDrinkableWaterTargets(world.waterBasins, world.waterSources);
  const observe = world.time.tick === 0 || Math.floor(time.elapsedSeconds) > Math.floor(world.time.elapsedSeconds)
    || housed.some((c) => !c.knownWaterSources || !c.knownTreeIds || !c.knownFoodIds);
  const informed = observe ? updateWaterKnowledge(housed, water) : housed;
  const vegetation = { ...world, time, weather, soilMoisture };
  if (experiment) {
    updatePlantEcology(vegetation);
    updateGrassPopulation(vegetation);
  }
  const trees = vegetation.trees ?? (experiment ? [] : createTrees(fieldLimit, world.waterBasins));
  const resources = experiment ? [] : world.resources ?? createResources(fieldLimit, trees, world.waterBasins, restAreas);
  const plantFoods = experiment ? vegetation.plantFoods : updatePlantFoodRegrowth(world.plantFoods, growthSeconds);
  const currentFoodIds = experiment && observe ? new Set(plantFoods.map(({ id }) => id)) : undefined;
  const canopies = experiment && weather.condition === 'RAIN' ? getShelters(trees, restAreas) : [];
  const creatures = informed.map((current) => {
    const aware = observe ? learnSurroundings(current, informed, experiment ? [] : trees, plantFoods) : current;
    if (currentFoodIds) aware.knownFoodIds = aware.knownFoodIds?.filter((id) => currentFoodIds.has(id));
    const creature = updateHunger(updateThirst(updateHomeKnowledge(aware, restAreas, delta), minutes), minutes);
    creature.traits ??= initialTraits(creature.id);
    const avoid = creature.avoidTarget;
    if (avoid) creature.avoidTarget = avoid.remaining > delta ? { ...avoid, remaining: avoid.remaining - delta } : undefined;
    return experiment ? updateRainExperience(creature, weather, canopies, time.elapsedSeconds, delta) : creature;
  });

  // Each individual sees earlier pickups, reservations and deliveries in this step.
  const next: StepState = {
    ...vegetation, trees, restAreas, resources, growthSeconds,
    plantFoods, grassBlades: experiment ? vegetation.grassBlades : updateGrassRegrowth(world.grassBlades, growthSeconds), creatures,
  };
  for (const [index, before] of creatures.entries()) {
    const neighbors = creatures.filter((other) => other !== before);
    const action = act(before, neighbors, next, water, delta, experiment && sharedPlaces === 'recall');
    const after = action.state === 'RESTING' || action.state === 'SHELTERING'
      ? action
      : updateStaminaAfterActivity(before, action, time, delta);
    if (after.state === 'RESTING') {
      after.rainShelter = undefined;
      after.rainRestTarget = undefined;
      after.followingParentId = undefined;
      after.targetResourceId = undefined;
    }
    const fed = spendMovementEnergy(before, after);
    creatures[index] = experiment ? updateFruitTransport(fed, next) : fed;
  }

  next.waterSources = updateWaterSources(world.waterSources, world.waterBasins, creatures, time, weather, delta);
  const { creatures: living, deaths, births, nextCreatureNumber } = updateCreatureLifeCycles(
    creatures, world.waterBasins, next.waterSources, fieldLimit, delta, experiment, world.nextCreatureNumber,
  );
  next.creatures = living;
  if (nextCreatureNumber !== undefined) next.nextCreatureNumber = nextCreatureNumber;
  if (experiment && sharedPlaces !== 'off') {
    // Sample both animals after movement, independent of their update order.
    const survivors = new Map(living.map(c => [c.id, c]));
    for (const [i, after] of creatures.entries()) {
      const c = survivors.get(after.id);
      if (!c) continue;
      const before = world.creatures[i];
      if (!c.partnerId || c.partnerId !== before.partnerId) {
        if (c.sharedExperience) c.sharedExperience = undefined;
        continue;
      }
      const mate = survivors.get(c.partnerId);
      const together = !!mate && c.position.distanceTo(mate.position) <= REPRODUCTION_PROFILE.birthProximity;
      c.sharedExperience = rememberSharedTime(before, after, c.age, together);
    }
  }
  if (experiment) {
    for (const { creature } of deaths) dropCarriedFruit(creature, next);
  }
  const totals = world.populationTotals ?? { births: 0, deaths: 0, startedDay: world.time.day };
  next.populationTotals = births || deaths.length
    ? { ...totals, births: totals.births + births, deaths: totals.deaths + deaths.length }
    : totals;
  return { world: next, deaths };
};

export function stepPlantComparison(world: WorldState, control: WorldState, delta: number) {
  const trial = stepWorld(world, delta);
  return { ...trial, control: stepWorld(control, delta, trial.world.weather).world };
}
