import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { WeatherState } from '../types/Weather';

// The distant ridge is decorative: the simulated ground ends at 100 units.
function DistantRidge() {
  const geometry = useMemo(() => {
    const segments = 96;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segments; i += 1) {
      const angle = i / segments * Math.PI * 2;
      const height = 11 + 8 * Math.sin(angle * 5 + 1) ** 2 + 5 * Math.sin(angle * 11) ** 2;
      for (const [radius, y] of [[142, -2], [178, height], [225, -5]]) {
        positions.push(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      }
      if (i < segments) {
        for (let band = 0; band < 2; band += 1) {
          const a = i * 3 + band;
          indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
        }
      }
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    result.setIndex(indices);
    result.computeVertexNormals();
    return result;
  }, []);
  return <mesh geometry={geometry} raycast={() => null}><meshStandardMaterial color="#788c80" side={THREE.DoubleSide} roughness={1} /></mesh>;
}

const COUNT = 2400;
const WIDTH = 60;
const HEIGHT = 65;
const random = (i: number) => {
  const v = Math.sin(i * 127.1 + 19.19) * 43758.5453;
  return v - Math.floor(v);
};

function Precipitation({ weather }: { weather: WeatherState }) {
  const ref = useRef<THREE.Points>(null);
  const direction = useMemo(() => new THREE.Vector3(), []);
  const snow = weather.condition === 'SNOW';
  const positions = useMemo(() => {
    const values = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i += 1) {
      values[i * 3] = (random(i * 3) - 0.5) * WIDTH;
      values[i * 3 + 1] = random(i * 3 + 1) * HEIGHT;
      values[i * 3 + 2] = (random(i * 3 + 2) - 0.5) * WIDTH;
    }
    return values;
  }, []);
  const wind = { CALM: 0.2, BREEZE: 1, GALE: 2.5, STORM: 4 }[weather.wind];
  useFrame(({ camera }, delta) => {
    if (!ref.current) return;
    camera.getWorldDirection(direction);
    // Cover both the camera and the ground it faces when zoomed out.
    const distance = direction.y < -0.05 ? Math.min(250, Math.max(0, camera.position.y / -direction.y)) : 0;
    const groundX = camera.position.x + direction.x * distance;
    const groundZ = camera.position.z + direction.z * distance;
    ref.current.position.set((camera.position.x + groundX) / 2, 0, (camera.position.z + groundZ) / 2);
    const horizontalScale = Math.max(1, distance / WIDTH + 1);
    ref.current.scale.set(horizontalScale, Math.max(1, (camera.position.y + 35) / HEIGHT), horizontalScale);
    const attribute = ref.current.geometry.getAttribute('position') as THREE.BufferAttribute;
    const data = attribute.array as Float32Array;
    const dt = Math.min(delta, 0.1);
    for (let i = 0; i < COUNT; i += 1) {
      data[i * 3] += wind * dt;
      data[i * 3 + 1] -= (snow ? 2.5 : 17) * dt;
      if (data[i * 3] > WIDTH / 2) data[i * 3] -= WIDTH;
      if (data[i * 3 + 1] < 0) data[i * 3 + 1] += HEIGHT;
    }
    attribute.needsUpdate = true;
  });
  return (
    <points ref={ref} raycast={() => null} frustumCulled={false}>
      <bufferGeometry drawRange={{ start: 0, count: Math.max(100, Math.min(COUNT, Math.round(COUNT * weather.precipitation))) }}>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial color={snow ? '#f5f9ff' : '#c9e3f5'} size={snow ? 4 : 2} transparent opacity={snow ? 0.85 : 0.7} depthWrite={false} sizeAttenuation={false} />
    </points>
  );
}

export default function WeatherLandscape({ weather }: { weather: WeatherState }) {
  return <><DistantRidge />{(weather.condition === 'RAIN' || weather.condition === 'SNOW') && <Precipitation weather={weather} />}</>;
}
