import type { CreatureState } from '../../types/creature';
import { moveLoad } from './carrying';
import { getXZDistance } from './space';

export const MAX_SATIETY = 100;
export const URGENT_HUNGER = 25;
const DAILY_METABOLISM = 36;
const MOVEMENT_COST = 0.12;

export function updateHunger(creature: CreatureState, elapsedGameMinutes: number): CreatureState {
  const resting = creature.state === 'RESTING' || creature.state === 'SHELTERING';
  const cost = DAILY_METABOLISM * (creature.metabolism ?? 1) * elapsedGameMinutes / 1440 * (resting ? 0.5 : 1);
  return { ...creature, hunger: Math.max(0, creature.hunger - cost) };
}

export function spendMovementEnergy(before: CreatureState, after: CreatureState): CreatureState {
  const distance = getXZDistance(before.position, after.position);
  if (!distance) return after;
  const hunger = Math.max(0, after.hunger - distance * MOVEMENT_COST);
  if (!after.heldItem) return { ...after, hunger };
  const { load, cost } = moveLoad(after.heldItem, distance, hunger);
  return { ...after, heldItem: load, hunger: hunger - cost };
}
