import type { WaterBasin } from '../../types/waterSource';
import { regrowthDuration } from './soil';
import type { GrassBlade } from '../../types/vegetation';

const MIN_REGROWTH_SECONDS = 120;
const MAX_REGROWTH_SECONDS = 240;

const createRegrowthTime = (): number =>
  MIN_REGROWTH_SECONDS
  + Math.random() * (MAX_REGROWTH_SECONDS - MIN_REGROWTH_SECONDS);

export const consumeGrassBlade = (
  grassBlade: GrassBlade,
  growthSeconds: number,
  basins: WaterBasin[] = [],
): GrassBlade => ({
  ...grassBlade,
  isEdible: false,
  regrowsAt: growthSeconds + regrowthDuration(createRegrowthTime(), grassBlade.position, basins),
});

export const updateGrassRegrowth = (
  grassBlades: GrassBlade[],
  growthSeconds: number,
): GrassBlade[] => {
  const hasRegrownGrass = grassBlades.some(
    (grassBlade) => !grassBlade.isEdible && grassBlade.regrowsAt <= growthSeconds,
  );

  if (!hasRegrownGrass) return grassBlades;

  return grassBlades.map((grassBlade) =>
    !grassBlade.isEdible && grassBlade.regrowsAt <= growthSeconds
      ? { ...grassBlade, isEdible: true, regrowsAt: 0 }
      : grassBlade);
};
