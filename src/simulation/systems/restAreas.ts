import { Vector3 } from 'three';
import type { CreatureState } from '../../types/creature';
import type { RestArea } from '../../types/restArea';
import type { WaterBasin } from '../../types/waterSource';
import { getQuadrantCenters } from './spawning';
import { getWaterBasinInteractionDistance, getXZDistance } from './space';

export const REST_AREA_RADIUS = 2.5;
export const MAX_CAMPS = 4;
export const MAX_REST_AREAS = 4 + MAX_CAMPS;
const RETURN_STAMINA_RATIO = 0.4;
const MAX_RETURN_DISTANCE = 6;
const SEARCH_AXIS_OFFSETS = [0, -3, 3, -6, 6, -9, 9, -12, 12];
const SEARCH_OFFSETS = SEARCH_AXIS_OFFSETS.flatMap((x) => SEARCH_AXIS_OFFSETS.map((z) => ({ x, z })))
  .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));

export const createRestAreas = (fieldLimit: number, waterBasins: WaterBasin[]): RestArea[] => {
  const restAreas: RestArea[] = [];
  const usableLimit = fieldLimit - REST_AREA_RADIUS;
  for (const [index, center] of getQuadrantCenters(fieldLimit / 2).entries()) {
    for (const offset of SEARCH_OFFSETS) {
      const x = center.x + offset.x;
      const z = center.z + offset.z;
      if (Math.abs(x) > usableLimit || Math.abs(z) > usableLimit) continue;
      if (waterBasins.some((basin) => Math.hypot(x - basin.position.x, z - basin.position.z)
        < getWaterBasinInteractionDistance(basin) + REST_AREA_RADIUS)) continue;
      if (restAreas.some((area) => Math.hypot(x - area.x, z - area.z) < REST_AREA_RADIUS * 2)) continue;

      restAreas.push({ id: `rest_area_${index}`, x, z });
      break;
    }
  }
  return restAreas;
};

export const assignRestAreas = (creatures: CreatureState[], restAreas: RestArea[]): CreatureState[] =>
  creatures.map((creature) => {
    let homeid = '';
    let nearestDistance = Infinity;
    for (const area of restAreas) {
      const distance = getXZDistance(creature.position, area);
      if (distance < nearestDistance) {
        homeid = area.id;
        nearestDistance = distance;
      }
    }
    return { ...creature, homeid };
  });

export const isInRestArea = (creature: CreatureState, area: RestArea): boolean =>
  getXZDistance(creature.position, area) <= REST_AREA_RADIUS;

export const getRestAreaForReturn = (creature: CreatureState, restAreas: RestArea[]): RestArea | undefined => {
  if (creature.movingToHomeId || creature.avoidTarget?.id === creature.homeid) return undefined;
  if (creature.state !== 'RETURNING_TO_REST_AREA'
    && creature.stamina > creature.staminaProfile.maxStamina * RETURN_STAMINA_RATIO) return undefined;
  const area = restAreas.find(({ id }) => id === creature.homeid);
  return area && getXZDistance(creature.position, area) <= REST_AREA_RADIUS + MAX_RETURN_DISTANCE ? area : undefined;
};

export const getRestAreaTarget = (area: RestArea): Vector3 => new Vector3(area.x, 0, area.z);
