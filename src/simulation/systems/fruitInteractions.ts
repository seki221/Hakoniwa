import type { CreatureState } from '../../types/creature';
import type { PlantFood, PlantSeed } from '../../types/vegetation';
import type { WorldState } from '../../types/world';
import { getDeterministicUnitValue, sampleEnvironmentAt } from './environment';
import { rememberTaste } from './foragingExperience';
import { foodThreshold, startMeal } from './foodSeeking';
import { URGENT_HUNGER } from './hunger';
import { plantTime, seedAt } from './plantEcology';

const MIN_SATIETY_TO_CARRY = 55;
const CARRY_MINUTES = 80;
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
  world.plantFoods = world.plantFoods.filter(({ id }) => id !== food.id);
  const now = plantTime(world);
  if (creature.hunger < MIN_SATIETY_TO_CARRY || food.fruit?.carried) return eatFruit(creature, food, now);
  return {
    ...creature,
    state: 'WANDERING',
    targetFoodId: null,
    mealTimeRemaining: 0,
    carriedFruit: { food, carryUntil: now + CARRY_MINUTES },
  };
}

export function eatCarriedFruit(creature: CreatureState, world: WorldState): CreatureState | undefined {
  const carried = creature.carriedFruit;
  if (!carried) return;
  const now = plantTime(world);
  if (now >= (carried.food.fruit?.decaysAt ?? 0)) return;
  const hungryEnough = creature.hunger <= foodThreshold(creature);
  if (creature.hunger > URGENT_HUNGER && !(now >= carried.carryUntil && hungryEnough)) return;
  return eatFruit({ ...creature, carriedFruit: undefined }, carried.food, now);
}

function leaveSeeds(world: WorldState, seeds: PlantSeed[]) {
  const ecology = world.plantEcology;
  if (ecology && seeds.length) world.plantEcology = { ...ecology, seeds: [...ecology.seeds, ...seeds] };
}

export function dropCarriedFruit(creature: CreatureState, world: WorldState): CreatureState {
  const food = creature.carriedFruit?.food;
  if (!food?.fruit) return creature;
  const { x, z } = creature.position;
  const site = sampleEnvironmentAt(x, z, world.waterBasins);
  const now = plantTime(world);
  if (!site.isWater) {
    if (now >= food.fruit.decaysAt) {
      leaveSeeds(world, [seedAt(food.id, food.fruit, creature.position, now, 'CARRIED')]);
    } else {
      world.plantFoods = [...world.plantFoods, {
        ...food, position: creature.position.clone().setY(site.height + 0.14),
        fruit: { ...food.fruit, carried: true },
      }];
    }
  }
  return { ...creature, carriedFruit: undefined };
}

export function updateFruitTransport(creature: CreatureState, world: WorldState): CreatureState {
  const now = plantTime(world);
  const carried = creature.carriedFruit;
  if (carried && (creature.state === 'DRINKING' || now >= (carried.food.fruit?.decaysAt ?? 0)
    || (now >= carried.carryUntil && creature.hunger > foodThreshold(creature)))) {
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
