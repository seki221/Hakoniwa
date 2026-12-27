import { MathUtils, type MeshStandardMaterial } from 'three';
import type { WeatherState } from '../types/Weather';

const WETTING_TIME_MINUTES = 18;
const DRYING_TIME_MINUTES = 150;

export function updateGroundWetness(wetness: number, weather: WeatherState, gameMinutes: number): number {
  if (weather.condition === 'RAIN') {
    const rainStrength = MathUtils.clamp(weather.precipitation, 0, 1);
    return MathUtils.damp(wetness, rainStrength, 1 / WETTING_TIME_MINUTES, gameMinutes);
  }

  return Math.max(0, wetness - gameMinutes / DRYING_TIME_MINUTES);
}

export function applyGroundWetness(material: MeshStandardMaterial, wetness: number, dryRoughness: number) {
  // Tint the existing vertex colors, keeping the same geometry and collision surface.
  material.color.setRGB(1 - 0.47 * wetness, 1 - 0.40 * wetness, 1 - 0.31 * wetness);
  material.roughness = MathUtils.lerp(dryRoughness, 0.68, wetness);
}
