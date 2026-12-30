import type { CreatureState } from '../../types/creature';
import type { PlantFood, PlantSeed } from '../../types/vegetation';
import type { WorldState } from '../../types/world';
import { getDeterministicUnitValue, sampleEnvironmentAt } from './environment';
import { holdItem, holdingTimeElapsed, releaseItem } from './carrying';
import { fruitHoldMinutes, rememberFruitCarry } from './fruitCarryExperience';
import { rememberTaste } from './foragingExperience';
import { foodThreshold, startMeal } from './foodSeeking';
import { URGENT_HUNGER } from './hunger';
import { plantTime, seedAt } from './plantEcology';

const DIGESTION_MINUTES = 120;
const SEED_SURVIVAL_FRACTION = 0.75;

function eatFruit(creature: CreatureState, food: PlantFood, now: number): CreatureState {
  const meal = rememberTaste(creature, startMeal(creature, food.nutrition), 'FRUIT');
  const fruit = food.fruit;
  const survives = fruit && getDeterministicUnitValue(fruit.parentX, fruit.parentZ, fruit.dropsAt) < SEED_SURVIVAL_FRACTION;
  if (!survives) return meal;
  return {
    ...meal,
    gutSeeds: [...(creature.gutSeeds ?? []), { id: food.id, lineage: fruit, releaseAt: now + DIGESTION_MINUTES }],
  };
}

export function takeFruit(creature: CreatureState, food: PlantFood, world: WorldState): CreatureState {
  const now = plantTime(world);
  if (creature.heldItem || !food.fruit) return creature;
  world.plantFoods = world.plantFoods.filter(({ id }) => id !== food.id);
  // Fruit on the ground can expire between two vegetation updates.
  if (now + 1e-6 >= food.fruit.decaysAt) {
    leaveSeeds(world, [seedAt(food.id, food.fruit, food.position, now, food.fruit.carried ? 'CARRIED' : 'FALLEN')]);
    return { ...creature, state: 'WANDERING', targetFoodId: null };
  }
  // A fruit previously put down cannot be carried again.
  if (food.fruit.carried) return eatFruit(creature, food, now);
  const memory = creature.fruitCarryMemory;
  const minutes = fruitHoldMinutes(memory, creature.hunger);
  creature = { ...creature, lastFruitDecision: { satiety: creature.hunger, minutes, previous: memory?.last.outcome } };
  if (!minutes) return eatFruit(creature, food, now);
  return {
    ...creature,
    state: 'WANDERING',
    targetFoodId: null,
    mealTimeRemaining: 0,
    heldItem: holdItem(food, food.weight ?? 1, now, minutes),
  };
}

export function eatCarriedFruit(creature: CreatureState, world: WorldState): CreatureState | undefined {
  const carried = creature.heldItem;
  if (!carried) return;
  const now = plantTime(world);
  if (now + 1e-6 >= (carried.item.fruit?.decaysAt ?? 0)) return;
  const hungryEnough = creature.hunger <= foodThreshold(creature);
  if (creature.hunger > URGENT_HUNGER && !(holdingTimeElapsed(carried, now) && hungryEnough)) return;
  const meal = eatFruit(releaseItem(creature), carried.item, now);
  return rememberFruitCarry(meal, carried, now, 'EATEN', meal.hunger - creature.hunger);
}

function leaveSeeds(world: WorldState, seeds: PlantSeed[]) {
  const ecology = world.plantEcology;
  if (ecology && seeds.length) world.plantEcology = { ...ecology, seeds: [...ecology.seeds, ...seeds] };
}

export function dropCarriedFruit(creature: CreatureState, world: WorldState): CreatureState {
  const food = creature.heldItem?.item;
  if (!food?.fruit) return creature;
  const { x, z } = creature.position;
  const site = sampleEnvironmentAt(x, z, world.waterBasins);
  const now = plantTime(world);
  if (!site.isWater) {
    if (now + 1e-6 >= food.fruit.decaysAt) {
      leaveSeeds(world, [seedAt(food.id, food.fruit, creature.position, now, 'CARRIED')]);
    } else {
      world.plantFoods = [...world.plantFoods, {
        ...food, position: creature.position.clone().setY(site.height + 0.14),
        fruit: { ...food.fruit, carried: true },
      }];
    }
  }
  return releaseItem(creature);
}

export function updateFruitTransport(creature: CreatureState, world: WorldState): CreatureState {
  const now = plantTime(world);
  const carried = creature.heldItem;
  if (carried && now + 1e-6 >= (carried.item.fruit?.decaysAt ?? Infinity)) {
    creature = rememberFruitCarry(dropCarriedFruit(creature, world), carried, now, 'SPOILED', 0);
  } else if (carried && (creature.state === 'DRINKING'
    || (holdingTimeElapsed(carried, now) && creature.hunger > foodThreshold(creature)))) {
    creature = dropCarriedFruit(creature, world);
  }
  const ready = creature.gutSeeds?.filter((seed) => now >= seed.releaseAt);
  if (!ready?.length) return creature;
  const { x, z } = creature.position;
  if (!sampleEnvironmentAt(x, z, world.waterBasins).isWater) {
    leaveSeeds(world, ready.map(({ id, lineage }) => seedAt(id, lineage, creature.position, now, 'EATEN')));
  }
  return { ...creature, gutSeeds: creature.gutSeeds?.filter((seed) => now < seed.releaseAt) };
}
