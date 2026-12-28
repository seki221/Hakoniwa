import * as THREE from 'three';
import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type { WorldTime } from '../types/WorldTime';
import type { WeatherState } from '../types/Weather';
import { Moon } from './Moon';
import { NightStars } from './NightStars';
import { SkyGradient } from './SkyGradient';
import WeatherCloudLayer from '../components/WeatherCloudLayer';
import { CLOUD_BASE_HEIGHT } from '../scene/weatherScenery';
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
const CLEAR_CLOUDS = new THREE.Color('#ecedf1');
const OVERCAST_SKY = {
  CLOUDY: { horizon: new THREE.Color('#bdc7cd'), clouds: new THREE.Color('#87959f'), fogFar: 850, sun: 0.48 },
  RAIN: { horizon: new THREE.Color('#a7afb3'), clouds: new THREE.Color('#59636c'), fogFar: 625, sun: 0.2 },
  SNOW: { horizon: new THREE.Color('#d3d8dc'), clouds: new THREE.Color('#a2aab3'), fogFar: 515, sun: 0.33 },
};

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

function WeatherHaze({ color, near, far, condition }: {
  color: THREE.ColorRepresentation;
  near: number;
  far: number;
  condition: WeatherState['condition'];
}) {
  const fog = useRef<THREE.Fog>(null);
  useFrame(({ camera }) => {
    if (!fog.current) return;
    const height = condition === 'FOG' ? 0 : Math.max(0, camera.position.y - CLOUD_BASE_HEIGHT);
    fog.current.color.set(color);
    fog.current.near = near + height * (condition === 'SNOW' ? 1.12 : 0.86);
    fog.current.far = far + height * 1.2;
  });
  return <fog ref={fog} attach="fog" args={[0xffffff]} />;
}

export function AnimatedSky({ time, weather }: AnimatedSkyProps) {
  const daylight = getDaylightAmount(time);
  const sunPosition = getSunPosition(time);
  const condition = weather.condition;
  const weatherSky = condition === 'RAIN' || condition === 'SNOW' || condition === 'CLOUDY'
    ? OVERCAST_SKY[condition]
    : undefined;
  const intensity = THREE.MathUtils.clamp(weather.precipitation, 0, 1);
  const skyLight = 0.04 + daylight * 0.96;
  const overcast = weatherSky && {
    horizon: OVERCAST_NIGHT.clone().lerp(weatherSky.horizon, skyLight),
    clouds: OVERCAST_NIGHT.clone().lerp(weatherSky.clouds, skyLight * (1 - 0.19 * intensity)),
  };
  const cloudColor = overcast?.clouds ?? OVERCAST_NIGHT.clone().lerp(CLEAR_CLOUDS, skyLight);
  const haze: [THREE.ColorRepresentation, number, number] | undefined = overcast && weatherSky
    ? [overcast.horizon, 75, weatherSky.fogFar - 145 * intensity]
    : condition === 'FOG' ? ['#b9c2c7', 7, 42] : undefined;

  return (
    <>
      <color attach="background" args={[overcast?.horizon ?? getBackgroundColor(time)]} />
      {haze && <WeatherHaze color={haze[0]} near={haze[1]} far={haze[2]} condition={condition} />}
      <SkyGradient time={time} overcast={overcast} />
      <WeatherCloudLayer weather={weather} color={cloudColor} />
      <ambientLight intensity={0.12 + daylight * (weatherSky ? 0.58 : 0.5)} />
      <directionalLight
        position={sunPosition}
        intensity={weatherSky ? 0.03 + daylight * weatherSky.sun : 0.15 + daylight * 1.2}
        color={weatherSky ? '#e7edf5' : daylight < 0.5 ? '#ff9f70' : '#ffffff'}
        castShadow
      />
      {!overcast && <NightStars time={time} />}
      {!overcast && <Moon time={time} />}
    </>
  );
}
