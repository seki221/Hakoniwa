import type { CreatureState } from './creature';
import type { WaterBasin, WaterSource } from './waterSource';
import type { GrassBlade, GrassPopulation, PlantEcology, PlantFood, Tree } from './vegetation';
import type { WorldTime } from './WorldTime';
import type { WeatherState } from './Weather';
import type { ResourceKind, RestArea } from './restArea';

export type GroundResource = {
  id: string;
  x: number;
  z: number;
  kind: Exclude<ResourceKind, 'FOOD'>;
};

export type WorldState = {
  /** Next never-used creature number, present after lifetime recording is enabled. */
  nextCreatureNumber?: number;
  grassPopulation?: GrassPopulation;
  plantEcology?: PlantEcology;
  populationTotals?: {
    births: number;
    deaths: number;
    startedDay: number;
  };
  fieldLimit?: number;
  resources?: GroundResource[];
  soilMoisture?: number;
  growthSeconds?: number;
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
