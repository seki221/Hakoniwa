import * as THREE from 'three';
import type { WorldTime } from '../types/WorldTime';
import type { WeatherState } from '../types/Weather';
import { Moon } from './Moon';
import { NightStars } from './NightStars';
import { SkyGradient } from './SkyGradient';
import { getDaylightAmount, getSunPosition } from './systems/sky';

type AnimatedSkyProps = {
  time: WorldTime;
  weather: WeatherState;
};

const NIGHT_COLOR = new THREE.Color('#020716');
const PRE_DAWN_COLOR = new THREE.Color('#14203a');
const DUSK_COLOR = new THREE.Color('#f0690a');
const DAY_COLOR = new THREE.Color('#87c7ff');
const OVERCAST_NIGHT = new THREE.Color('#111721');
const PRECIPITATION_SKY = {
  RAIN: { horizon: new THREE.Color('#a7afb3'), clouds: new THREE.Color('#59636c'), fogFar: 625, sun: 0.2 },
  SNOW: { horizon: new THREE.Color('#d3d8dc'), clouds: new THREE.Color('#a2aab3'), fogFar: 515, sun: 0.33 },
};
const CLOUD_DRIFT = { CALM: 0.003, BREEZE: 0.009, GALE: 0.017, STORM: 0.025 };

const mixColor = (
  from: THREE.Color,
  to: THREE.Color,
  amount: number,
): string =>
  from.clone().lerp(to, Math.max(0, Math.min(1, amount))).getStyle();

const getBackgroundColor = (time: WorldTime): string => {
  const daylight = getDaylightAmount(time);

  if (daylight <= 0) {
    return NIGHT_COLOR.getStyle();
  }

  if (daylight < 0.45) {
    const isEvening = time.hour >= 12;
    const twilightColor = isEvening ? DUSK_COLOR : PRE_DAWN_COLOR;

    return mixColor(NIGHT_COLOR, twilightColor, daylight / 0.45);
  }

  if (daylight < 0.9) {
    const isEvening = time.hour >= 12;
    const twilightColor = isEvening ? DUSK_COLOR : PRE_DAWN_COLOR;

    return mixColor(twilightColor, DAY_COLOR, (daylight - 0.45) / 0.45);
  }

  return DAY_COLOR.getStyle();
};

export function AnimatedSky({ time, weather }: AnimatedSkyProps) {
  const daylight = getDaylightAmount(time);
  const sunPosition = getSunPosition(time);
  const condition = weather.condition;
  const precipitation = condition === 'RAIN' || condition === 'SNOW'
    ? PRECIPITATION_SKY[condition]
    : undefined;
  const intensity = THREE.MathUtils.clamp(weather.precipitation, 0, 1);
  const skyLight = 0.04 + daylight * 0.96;
  const overcast = precipitation && {
    horizon: OVERCAST_NIGHT.clone().lerp(precipitation.horizon, skyLight),
    clouds: OVERCAST_NIGHT.clone().lerp(precipitation.clouds, skyLight * (1 - 0.19 * intensity)),
    drift: CLOUD_DRIFT[weather.wind],
  };
  const haze: [THREE.ColorRepresentation, number, number] | undefined = overcast && precipitation
    ? [overcast.horizon, 75, precipitation.fogFar - 145 * intensity]
    : condition === 'FOG' ? ['#b9c2c7', 7, 42] : undefined;

  return (
    <>
      <color attach="background" args={[overcast?.horizon ?? getBackgroundColor(time)]} />
      {haze && <fog attach="fog" args={haze} />}
      <SkyGradient time={time} overcast={overcast} />
      <ambientLight intensity={0.12 + daylight * (precipitation ? 0.58 : 0.5)} />
      <directionalLight
        position={sunPosition}
        intensity={precipitation ? 0.03 + daylight * precipitation.sun : 0.15 + daylight * 1.2}
        color={precipitation ? '#e7edf5' : daylight < 0.5 ? '#ff9f70' : '#ffffff'}
        castShadow
      />
      {!overcast && <NightStars time={time} />}
      {!overcast && <Moon time={time} />}
    </>
  );
}
