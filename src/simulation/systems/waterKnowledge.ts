import { getMaturityAge, type CreatureState, type KnownWaterSource } from '../../types/creature';
import {
  getWaterBasinBySource,
  isDrinkableWaterSource,
  type WaterBasin,
  type WaterSource,
} from '../../types/waterSource';
import { getWaterBasinRadius, getXZDistance } from './space';

const WATER_DISCOVERY_DISTANCE = 18;
const WATER_SHARING_DISTANCE = 4;

export type DrinkableWaterTarget = { basin: WaterBasin; source: WaterSource };

export const getDrinkableWaterTargets = (
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
): DrinkableWaterTarget[] => waterSources.flatMap((source) => {
  if (!isDrinkableWaterSource(source)) return [];
  const basin = getWaterBasinBySource(source, waterBasins);
  return basin && (basin.terrainKind === 'POND' || basin.terrainKind === 'RIVER')
    ? [{ basin, source }]
    : [];
});

export const updateWaterKnowledge = (
  creatures: CreatureState[],
  targets: DrinkableWaterTarget[],
): CreatureState[] => {
  const drinkableIds = new Set(targets.map(({ source }) => source.id));
  const localKnowledge = creatures.map((creature) => {
    const known = new Map(creature.knownWaterSources?.map((entry) => [entry.sourceId, entry]));

    for (const { basin, source } of targets) {
      const discoveryRange = getWaterBasinRadius(basin) + WATER_DISCOVERY_DISTANCE;
      if (!known.has(source.id) && getXZDistance(creature.position, basin.position) <= discoveryRange) {
        known.set(source.id, { sourceId: source.id, learnedBy: 'DISCOVERED' });
      }
    }
    return known;
  });

  return creatures.map((creature, index) => {
    const known = localKnowledge[index];
    const reported = new Map<string, KnownWaterSource>();

    for (const [otherIndex, other] of creatures.entries()) {
      const parent = creature.age < getMaturityAge(creature) && creature.parentIds.includes(other.id);
      if (otherIndex === index || (!parent && other.affiliation !== creature.affiliation)
        || getXZDistance(creature.position, other.position) > WATER_SHARING_DISTANCE) continue;

      // Read the same pre-sharing knowledge for everyone to limit reports to one hop per update.
      for (const sourceId of localKnowledge[otherIndex].keys()) {
        if (known.has(sourceId) || reported.has(sourceId) || !drinkableIds.has(sourceId)) continue;
        reported.set(sourceId, { sourceId, learnedBy: 'SHARED' });
      }
    }

    if (!reported.size && known.size === creature.knownWaterSources?.length) return creature;
    return { ...creature, knownWaterSources: [...known.values(), ...reported.values()] };
  });
};
