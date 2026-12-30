import type { CreatureState, FruitCarryMemory, HeldItem } from '../../types/creature';

// One neutral observation keeps the first encounter at the old 55 / 80 settings.
// Only satiety actually recovered, less the additional walking cost, is learned.
export function fruitHoldMinutes(memory: FruitCarryMemory | undefined, satiety: number) {
  const expected = memory ? (20 + memory.totalNetGain) / (1 + memory.meals + memory.spoiled) : 20;
  const preference = Math.max(-1, Math.min(1, (expected - 20) / 20));
  if (satiety < 55 - 24 * preference) return 0;
  return Math.round(80 + 60 * preference);
}

export function rememberFruitCarry(
  creature: CreatureState, load: HeldItem<unknown>, now: number,
  outcome: FruitCarryMemory['last']['outcome'], gain: number,
): CreatureState {
  const prior = creature.fruitCarryMemory;
  return {
    ...creature,
    fruitCarryMemory: {
      meals: (prior?.meals ?? 0) + Number(outcome === 'EATEN'),
      spoiled: (prior?.spoiled ?? 0) + Number(outcome === 'SPOILED'),
      totalNetGain: (prior?.totalNetGain ?? 0) + gain - load.extraCost,
      last: { outcome, minutes: now - load.pickedUpAt, gain, extraCost: load.extraCost },
    },
  };
}
