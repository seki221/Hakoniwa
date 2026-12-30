import type { CreatureState, SharedPlace, SharedExperience } from '../../types/creature';
import { getXZDistance } from './space';

// Measured in simulation seconds. Each sample covers 20 game minutes at speed 10.
const SAMPLE_SECONDS = 2;
const RETENTION = 3 * 144;
const MAX_PLACES = 12;
const LEAVE_RADIUS = 8;
const RETURN_RADIUS = 4;

function benefit(p: SharedPlace) {
  return Math.min(1, p.food / 35 + p.water / 15 + p.rest / 40);
}

// Only the observer's location and changes in its own needs are retained.
// Measure before the cost of reproduction. No reward for a mate or a birth.
export function rememberSharedTime(
  before: CreatureState, after: CreatureState, age: number, together: boolean,
): SharedExperience | undefined {
  const companionId = before.partnerId;
  if (!companionId) return undefined;
  const previous = after.sharedExperience?.companionId === companionId ? after.sharedExperience : undefined;
  if (!previous && !together) return undefined;
  const places: SharedPlace[] = [];
  for (const place of previous?.places ?? []) {
    if (age - place.age >= RETENTION) continue;
    const distance = getXZDistance(after.position, place);
    if (!place.left && distance > LEAVE_RADIUS) places.push({ ...place, left: true });
    else if (place.left && place.returnedAt === undefined && distance <= RETURN_RADIUS) {
      places.push({ ...place, returnedAt: age });
    } else places.push(place);
  }
  let sample = together ? previous?.sample : undefined;
  if (together) {
    const { x, z } = before.position;
    const start = sample ?? { x, z, age: before.age, food: 0, water: 0, rest: 0 };
    const resting = before.state === 'RESTING' || after.state === 'RESTING' || after.state === 'SHELTERING';
    sample = {
      ...start, food: start.food + after.hunger - before.hunger,
      water: start.water + before.thirst - after.thirst,
      rest: start.rest + (resting ? after.stamina - before.stamina : 0),
    };
    if (age - start.age >= SAMPLE_SECONDS - 1e-6) {
      places.push({ ...sample, age, x: after.position.x, z: after.position.z });
      if (places.length > MAX_PLACES) places.shift();
      sample = undefined;
    }
  }
  const last = previous?.lastRecall;
  const lastRecall = last && age - last.age < RETENTION ? last : undefined;
  return { companionId, places, sample, lastRecall };
}

// No partner position, destination, or live resource lookup is available here.
export function recallSharedPlace(creature: CreatureState) {
  const memory = creature.sharedExperience;
  if (!memory || memory.companionId !== creature.partnerId) return;
  let best: { place: SharedPlace; weight: number } | undefined;
  for (const place of memory.places) {
    if (!place.left || place.returnedAt !== undefined) continue;
    const distance = getXZDistance(creature.position, place);
    const freshness = 1 - (creature.age - place.age) / RETENTION;
    if (distance <= RETURN_RADIUS || distance > 30 || freshness <= 0) continue;
    const weight = benefit(place) * freshness * (1 - distance / 40);
    if (weight > (best?.weight ?? 0)) best = { place, weight };
  }
  return best;
}
