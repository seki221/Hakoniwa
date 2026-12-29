const MIN_TRAIT = 0.75;
const MAX_TRAIT = 1.25;
const VARIATION = 0.05;

export function inheritRate(parentRate: number, variationRoll: number): number {
  return Math.min(MAX_TRAIT, Math.max(MIN_TRAIT, parentRate + (variationRoll * 2 - 1) * VARIATION));
}
