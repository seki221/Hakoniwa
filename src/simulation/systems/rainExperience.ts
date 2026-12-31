import { Vector3 } from 'three';
import type { CreatureState, RainPlace } from '../../types/creature';
import type { Tree } from '../../types/vegetation';
import type { WorldState } from '../../types/world';
import { recoverRestingCreature } from './fatigue';
import { updateCreatureMovingTowardPosition, type MovementContext } from './movement';
import { TREE_CANOPY_RADIUS } from './rainShelter';
import { getTreeSize } from './treeGrowth';
import { getXZDistance } from './space';

const CANOPY_EXPOSURE = 0.08;
const MAX_REST_EXPOSURE = 0.35;
const SAMPLE_INTERVAL = 0.8;
const MEMORY_CELL_SIZE = 0.8;
const MAX_PLACES_PER_EXPOSURE_GROUP = 24;
const REST_SEARCH_DISTANCE = 12;
const ARRIVAL_DISTANCE = 0.22;
const REST_SPACING = 1;

export const isLowExposure = ({ exposure }: RainPlace) => exposure <= MAX_REST_EXPOSURE;

// Use the canopy footprint on the ground. The creature senses the rain at its own position.
export function updateRainExperience(
  creature: CreatureState, weather: WorldState['weather'], canopies: Tree[], elapsed: number, delta: number,
): CreatureState {
  const previous = creature.rainExperience;
  const raining = weather.condition === 'RAIN' && weather.precipitation > 0;
  if (!raining && !previous?.wetness && previous?.exposure === undefined) return creature;

  const position = creature.position;
  const covered = raining && canopies.some((tree) => getXZDistance(position, tree) < TREE_CANOPY_RADIUS * getTreeSize(tree).crown);
  const exposure = raining ? (covered ? CANOPY_EXPOSURE : 1) : undefined;
  const wetting = (exposure ?? 0) * weather.precipitation * 0.32;
  const drying = weather.condition === 'SUNNY' ? 0.12 : 0.06;
  const wetness = Math.min(1, Math.max(0, (previous?.wetness ?? 0) + (wetting - drying) * delta));
  let places = previous?.places ?? [];
  if (exposure !== undefined) {
    const target = creature.rainRestTarget;
    const arrivedInDifferentRain = target && target.exposure !== exposure
      && getXZDistance(position, target) <= ARRIVAL_DISTANCE;
    const latest = places[places.length - 1];
    if (arrivedInDifferentRain || exposure !== previous?.exposure || !latest
      || elapsed - latest.sampledAt >= SAMPLE_INTERVAL) {
      const id = arrivedInDifferentRain ? target.id
        : `rain_${Math.floor(position.x / MEMORY_CELL_SIZE)}_${Math.floor(position.z / MEMORY_CELL_SIZE)}`;
      const sample = { id, x: position.x, z: position.z, exposure, sampledAt: elapsed };
      places = places.filter((place) => place.id !== id);
      const group = places.filter((place) => isLowExposure(place) === isLowExposure(sample));
      if (group.length >= MAX_PLACES_PER_EXPOSURE_GROUP) {
        places = places.filter((place) => place !== group[0]);
      }
      places.push(sample);
    }
  }
  return { ...creature, rainExperience: { wetness, exposure, places } };
}

export function chooseRememberedRainRest(creature: CreatureState, neighbors: CreatureState[]) {
  let best: RainPlace | undefined;
  let bestCost = Infinity;
  for (const place of creature.rainExperience?.places ?? []) {
    if (!isLowExposure(place) || creature.avoidTarget?.id === place.id) continue;
    const distance = getXZDistance(creature.position, place);
    if (distance > REST_SEARCH_DISTANCE) continue;
    if (neighbors.some(({ position, rainRestTarget }) => getXZDistance(position, place) < REST_SPACING
      || (rainRestTarget && getXZDistance(rainRestTarget, place) < REST_SPACING))) continue;
    if (creature.rainRestTarget?.id === place.id) return place;
    const cost = distance + place.exposure * 10;
    if (cost < bestCost) {
      best = place;
      bestCost = cost;
    }
  }
  return best;
}

export function restAtRememberedPlace(
  creature: CreatureState,
  place: RainPlace,
  neighbors: CreatureState[],
  world: Pick<WorldState, 'time' | 'waterBasins' | 'waterSources'> & MovementContext,
  fieldLimit: number,
  delta: number,
): CreatureState {
  const heading: CreatureState = {
    ...creature,
    rainRestTarget: place,
    state: 'HEADING_TO_SHELTER',
    targetWaterSourceId: null,
    targetFoodId: null,
    mealTimeRemaining: 0,
  };
  const exposure = creature.rainExperience?.exposure;
  if (getXZDistance(creature.position, place) <= ARRIVAL_DISTANCE
    && exposure !== undefined && exposure <= MAX_REST_EXPOSURE) {
    return { ...recoverRestingCreature(heading, world.time, delta), state: 'SHELTERING' };
  }
  return updateCreatureMovingTowardPosition(
    heading, new Vector3(place.x, 0, place.z), neighbors, world.waterBasins, world.waterSources, fieldLimit, delta,
    { context: world, targetId: place.id },
  );
}
