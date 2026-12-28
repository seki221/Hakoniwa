import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { WeatherState } from '../types/Weather';
import { CLOUD_BASE_HEIGHT } from '../scene/weatherScenery';

const CLOUD_SIZE = 4200;
const CLOUD_SPEED = { CALM: 0.8, BREEZE: 1.8, GALE: 3.6, STORM: 6 };
const COVER = {
  SUNNY: [0.55, 0.78, 0.75],
  CLOUDY: [0.22, 0.63, 0.9],
  RAIN: [0.06, 0.57, 0.97],
  SNOW: [0.06, 0.57, 0.97],
  FOG: [0.15, 0.65, 0.9],
} as const;

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uCloudColor;
  uniform vec3 uCover;
  uniform float uOffset;
  uniform float uTopOpacity;
  varying vec3 vWorld;

  float hash(vec2 cell) {
    vec3 p = fract(cell.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noiseAt(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = smoothstep(0.0, 1.0, fract(p));
    float south = mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x);
    float north = mix(hash(cell + vec2(0.0, 1.0)), hash(cell + 1.0), f.x);
    return mix(south, north, f.y);
  }

  void main() {
    vec2 uv = (vWorld.xz - vec2(uOffset, uOffset * 0.38)) / vec2(255.0, 165.0) + vec2(8.3, 3.7);
    float density = 0.52 * noiseAt(uv) + 0.29 * noiseAt(uv * 2.3 + 4.1)
      + 0.13 * noiseAt(uv * 5.1 - 3.6) + 0.06 * noiseAt(uv * 11.3 + 2.0);
    float distanceFade = 1.0 - smoothstep(850.0, 1650.0, distance(cameraPosition, vWorld));
    float edgeFade = 1.0 - smoothstep(1550.0, 2050.0, max(abs(vWorld.x), abs(vWorld.z)));
    float cover = smoothstep(uCover.x, uCover.y, density);
    // Seen from outside the cloud layer, land is still discernible below.
    float topView = smoothstep(-5.0, 22.0, cameraPosition.y - vWorld.y);
    float opacity = uCover.z * cover * mix(1.0, uTopOpacity, topView) * distanceFade * edgeFade;
    if (opacity < 0.01) discard;
    vec3 color = uCloudColor * mix(1.24, 0.72, density) * mix(1.0, 1.35, topView);
    gl_FragColor = linearToOutputTexel(vec4(color, opacity));
  }
`;

export default function WeatherCloudLayer({ weather, color }: { weather: WeatherState; color: THREE.Color }) {
  const ref = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({
    uCloudColor: { value: new THREE.Color() },
    uCover: { value: new THREE.Vector3() },
    uOffset: { value: 0 },
    uTopOpacity: { value: 0.52 },
  }), []);

  useFrame((_, delta) => {
    if (!ref.current) return;
    const { uCloudColor, uCover, uOffset, uTopOpacity } = ref.current.uniforms;
    uCloudColor.value.copy(color);
    uCover.value.set(...COVER[weather.condition]);
    uTopOpacity.value = weather.condition === 'SNOW' ? 0.34 : 0.52;
    uOffset.value += Math.min(delta, 0.1) * (CLOUD_SPEED[weather.wind] ?? CLOUD_SPEED.BREEZE);
  });

  return (
    <mesh position={[0, CLOUD_BASE_HEIGHT, 0]} rotation-x={-Math.PI / 2} raycast={() => null} renderOrder={5}>
      <planeGeometry args={[CLOUD_SIZE, CLOUD_SIZE]} />
      <shaderMaterial
        ref={ref}
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        side={THREE.DoubleSide}
        transparent
        depthWrite={false}
      />
    </mesh>
  );
}
