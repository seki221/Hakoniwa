import type { HeldItem } from '../../types/creature';

// Weight is relative to one ordinary fruit. Staying still has no carrying cost.
const LOAD_COST_PER_DISTANCE = 0.025;

export function holdItem<T>(item: T, weight: number, now: number, minutes: number): HeldItem<T> {
  return { item, weight, pickedUpAt: now, carryUntil: now + minutes, extraCost: 0 };
}

export function moveLoad<T>(load: HeldItem<T>, distance: number, available: number) {
  const cost = Math.min(available, distance * load.weight * LOAD_COST_PER_DISTANCE);
  return { cost, load: { ...load, extraCost: load.extraCost + cost } };
}

// Repeated fractional steps can miss a deadline by a fraction of a game minute.
export function holdingTimeElapsed(load: HeldItem<unknown>, now: number) {
  return now + 1e-6 >= load.carryUntil;
}

export function releaseItem<T extends { heldItem?: unknown }>(holder: T) {
  return { ...holder, heldItem: undefined };
}
