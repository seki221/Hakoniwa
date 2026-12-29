import type { CreatureState } from '../../types/creature';
import type { RestArea } from '../../types/restArea';
import type { WorldState } from '../../types/world';
import { SIGHT_DISTANCE } from './perception';
import { isInRestArea, MAX_CAMPS, REST_AREA_RADIUS } from './restAreas';
import { getWaterBasinInteractionDistance, getXZDistance, LEGACY_FIELD_LIMIT } from './space';
import { getDrinkableWaterTargets } from './waterKnowledge';

const MOVE_COOLDOWN = 144;
const REVIEW_INTERVAL = 5;

export function updateHomeKnowledge(creature: CreatureState, areas: RestArea[], delta: number): CreatureState {
  let known = creature.knownHomeIds ?? [];
  let restSeconds = creature.homeRestSeconds ?? 0;
  for (const area of areas) {
    const home = area.id === creature.homeid;
    if (!known.includes(area.id) && (home || getXZDistance(creature.position, area) <= SIGHT_DISTANCE)) {
      known = [...known, area.id];
    }
    if (home && creature.state === 'RESTING' && isInRestArea(creature, area)) restSeconds += delta;
  }
  if (known === creature.knownHomeIds && restSeconds === creature.homeRestSeconds) return creature;
  return { ...creature, knownHomeIds: known, homeRestSeconds: restSeconds };
}

// A new site can only be proposed where the creature is standing.
function findCampSite(creature: CreatureState, world: WorldState): RestArea | undefined {
  const { x, z } = creature.position;
  const limit = world.fieldLimit ?? LEGACY_FIELD_LIMIT;
  const areas = world.restAreas ?? [];
  if (Math.max(Math.abs(x), Math.abs(z)) > limit - REST_AREA_RADIUS) return;
  if (areas.some((area) => getXZDistance(area, creature.position) < 12)) return;
  if (world.waterBasins.some((basin) =>
    getXZDistance(creature.position, basin.position) < getWaterBasinInteractionDistance(basin) + REST_AREA_RADIUS)) return;
  if (world.resources?.some((resource) =>
    resource.kind === 'STONE' && getXZDistance(resource, creature.position) < REST_AREA_RADIUS)) return;
  for (let index = 0; index < MAX_CAMPS; index++) {
    const id = `camp_${index}`;
    if (!areas.some((area) => area.id === id)) return { id, x, z };
  }
}

export function chooseHome(creature: CreatureState, world: WorldState, neighbors: CreatureState[], delta: number) {
  const { age, lastMoveAge, traits } = creature;
  if (lastMoveAge !== undefined && age - lastMoveAge < MOVE_COOLDOWN) return;
  if (Math.floor(age / REVIEW_INTERVAL) === Math.floor((age + delta) / REVIEW_INTERVAL)) return;

  const areas = world.restAreas ?? [];
  const home = areas.find((area) => area.id === creature.homeid);
  const water = getDrinkableWaterTargets(world.waterBasins, world.waterSources)
    .filter(({ source }) => creature.knownWaterSources?.some((entry) => entry.sourceId === source.id));
  const trees = world.trees?.filter((tree) => creature.knownTreeIds?.includes(tree.id)) ?? [];
  const food = world.plantFoods.filter((plant) => plant.isAvailable && creature.knownFoodIds?.includes(plant.id));
  const nearby = neighbors.filter((other) => getXZDistance(creature.position, other.position) <= SIGHT_DISTANCE);

  function evaluate(area: RestArea) {
    let shore = Infinity;
    for (const { basin } of water) {
      shore = Math.min(shore, getXZDistance(area, basin.position) - getWaterBasinInteractionDistance(basin));
    }
    const covered = area.roof || trees.some((tree) => getXZDistance(area, tree) <= 7);
    const fed = food.some((plant) => getXZDistance(area, plant.position) <= 8);
    const company = nearby.filter((other) => getXZDistance(other.position, area) <= 5).length;
    const companions = Math.min(3, company) * (traits?.sociability ?? 0.5);
    const crowding = Math.max(0, company - 4);
    const score = Math.max(0, 8 - shore / 3) + (covered ? 2 : 0) + (fed ? 2 : 0) + companions - crowding;
    return { score, habitable: shore <= 12 && fed };
  }

  const familiarity = Math.min(2, (creature.homeRestSeconds ?? 0) / 12);
  let bestScore = home ? evaluate(home).score + familiarity + 1 : -Infinity;
  let destination: RestArea | undefined;
  for (const area of areas) {
    if (area === home || area.id === creature.avoidTarget?.id || !creature.knownHomeIds?.includes(area.id)) continue;
    const { score } = evaluate(area);
    if (score > bestScore) {
      bestScore = score;
      destination = area;
    }
  }

  const site = findCampSite(creature, world);
  if (site) {
    const { score, habitable } = evaluate(site);
    if (habitable && score > bestScore + 1) return site;
  }
  return destination;
}
