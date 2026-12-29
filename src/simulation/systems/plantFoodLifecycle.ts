import type { WaterBasin } from '../../types/waterSource';
import { regrowthDuration } from './soil';
import type { PlantFood } from '../../types/vegetation';

const MIN_REGROWTH_SECONDS = 240;
const MAX_REGROWTH_SECONDS = 420;

export const consumePlantFood = (
  plantFood: PlantFood,
  growthSeconds: number,
  basins: WaterBasin[] = [],
): PlantFood => ({
  ...plantFood,
  isAvailable: false,
  regrowsAt: growthSeconds + regrowthDuration(
    MIN_REGROWTH_SECONDS + Math.random() * (MAX_REGROWTH_SECONDS - MIN_REGROWTH_SECONDS),
    plantFood.position,
    basins,
  ),
});

export const updatePlantFoodRegrowth = (
  plantFoods: PlantFood[],
  growthSeconds: number,
): PlantFood[] => {
  const hasRegrownFood = plantFoods.some(
    (plantFood) => !plantFood.isAvailable && plantFood.regrowsAt <= growthSeconds,
  );

  if (!hasRegrownFood) return plantFoods;

  return plantFoods.map((plantFood) =>
    !plantFood.isAvailable && plantFood.regrowsAt <= growthSeconds
      ? { ...plantFood, isAvailable: true, regrowsAt: 0 }
      : plantFood);
};
