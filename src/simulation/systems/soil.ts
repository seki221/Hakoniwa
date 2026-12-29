import type { Vector3 } from 'three';
import type { WeatherState } from '../../types/Weather';
import type { WaterBasin } from '../../types/waterSource';
import { clamp, sampleEnvironmentAt } from './environment';

export function updateSoilMoisture(moisture: number, weather: WeatherState, gameMinutes: number) {
  const rainfall = weather.condition === 'RAIN' ? weather.precipitation / 240 : 0;
  const drying = weather.condition === 'SUNNY' ? 1 / 1440 : 1 / 4320;
  return clamp(moisture + (rainfall - drying) * gameMinutes, 0, 1);
}

// Local moisture sets the work needed to regrow. Rain changes how fast all plants do that work.
export function regrowthDuration(seconds: number, position: Vector3, basins: WaterBasin[]) {
  const { moisture } = sampleEnvironmentAt(position.x, position.z, basins);
  return seconds / (0.6 + moisture * 0.8);
}
