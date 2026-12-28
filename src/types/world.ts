import type { CreatureState } from './creature';
import type { WaterBasin, WaterSource } from './waterSource';
import type { GrassBlade, PlantFood, Tree } from './vegetation';
import type { WorldTime } from './WorldTime';
import type { WeatherState } from './Weather';
import type { RestArea } from './restArea';

export type WorldState = {
  populationTotals?: {
    births: number;
    deaths: number;
    startedDay: number;
  };
  fieldLimit?: number;
  trees?: Tree[];
  restAreas?: RestArea[];
  creatures: CreatureState[];
  grassBlades: GrassBlade[];
  plantFoods: PlantFood[];
  waterBasins: WaterBasin[];
  waterSources: WaterSource[];
  time: WorldTime;
  weather: WeatherState;
};
