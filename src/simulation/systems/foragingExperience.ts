import type { CreatureState, FoodAppearance, TasteMemory } from '../../types/creature';

export const FOOD_LABELS: Record<FoodAppearance, string> = { GRASS: '草', FRUIT: '木の実', SEED: '種' };

// All unfamiliar appearances have the same value. Only actual meals update these estimates.
export function foragingBonuses(memory: TasteMemory = {}, satiety: number): Record<FoodAppearance, number> {
  const trials = Object.values(memory).reduce((sum, entry) => sum + entry.count, 0);
  const explore = satiety >= 35 && trials > 0 && trials % 4 === 0;
  const bonus = (kind: FoodAppearance) => {
    const experience = memory[kind];
    if (!experience) return explore ? 9 : 0;
    if (experience.meanGain === 0) return -Infinity;
    return Math.min(8, experience.meanGain / 7);
  };
  return { GRASS: bonus('GRASS'), FRUIT: bonus('FRUIT'), SEED: bonus('SEED') };
}

export function rememberTaste(before: CreatureState, after: CreatureState, appearance: FoodAppearance): CreatureState {
  const gain = after.hunger - before.hunger;
  const previous = before.tasteMemory?.[appearance];
  const count = (previous?.count ?? 0) + 1;
  const mean = previous?.meanGain ?? 0;
  return {
    ...after,
    tasteMemory: { ...before.tasteMemory, [appearance]: { count, lastGain: gain, meanGain: mean + (gain - mean) / count } },
  };
}
