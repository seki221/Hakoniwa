import { memo, useEffect, useMemo, useRef, type Ref, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  getTerrainGroundColor,
  getTerrainVertexHeightAtPosition,
  sampleEnvironmentAt,
  TERRAIN_CELL_SIZE,
  TERRAIN_SIZE,
} from '../simulation/systems/environment';
import type { WaterBasin } from '../types/waterSource';
import { applyGroundWetness } from '../scene/groundWetness';

const FIELD_EDGE = TERRAIN_SIZE / 2;
const EDGE_SEGMENTS = TERRAIN_SIZE / TERRAIN_CELL_SIZE;
const PERIMETER_SEGMENTS = EDGE_SEGMENTS * 4;
const RING_DISTANCES = [
  0, 1, ...Array.from({ length: 19 }, (_, i) => 2 + i * 2),
  48, 60, 80, 100, 125, 150, 175, 200, 230, 260,
  295, 330, 370, 415, 465, 525, 600, 750, 950, 1300,
];
const HILL_COLOR = new THREE.Color('#657553');
const MOUNTAIN_COLOR = new THREE.Color('#597171');
const HAZE_COLOR = new THREE.Color('#758d9b');

function getMountainHeight(x: number, z: number) {
  const angle = Math.atan2(z, x);
  const distance = Math.hypot(x, z);
  const foothills = 5 + 3 * Math.sin(x * 0.052 + z * 0.018)
    + 2 * Math.cos(z * 0.064 - x * 0.032);
  const ridge = 305 + 53 * Math.sin(3 * angle + 0.8) + 25 * Math.cos(5 * angle);
  const peak = 32 + 20 * Math.sin(4 * angle + 2) ** 2 + 13 * Math.cos(9 * angle) ** 2;
  const mountains = peak * Math.exp(-(((distance - ridge) / 57) ** 2));
  const farRidge = 490 + 70 * Math.cos(3 * angle - 0.8);
  const farMountains = (68 + 24 * Math.sin(7 * angle + 1))
    * Math.exp(-(((distance - farRidge) / 86) ** 2));
  const detail = 5 * Math.sin(x * 0.043 - z * 0.037) * Math.cos(z * 0.058 + x * 0.016);

  return foothills + mountains + farMountains + detail * THREE.MathUtils.smoothstep(distance, 180, 310);
}

function createDistantTerrain(waterBasins: WaterBasin[]) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const boundary = Array.from({ length: PERIMETER_SEGMENTS }, (_, index) => {
    const side = Math.floor(index / EDGE_SEGMENTS);
    const along = index % EDGE_SEGMENTS * TERRAIN_CELL_SIZE - FIELD_EDGE;
    const [x, z] = [
      [along, -FIELD_EDGE], [FIELD_EDGE, along], [-along, FIELD_EDGE], [-FIELD_EDGE, -along],
    ][side];
    return {
      x,
      z,
      color: getTerrainGroundColor(sampleEnvironmentAt(x, z, waterBasins)),
    };
  });

  for (const [ring, distance] of RING_DISTANCES.entries()) {
    const scale = (FIELD_EDGE + distance) / FIELD_EDGE;
    const blend = THREE.MathUtils.smoothstep(distance, 0, 32);
    const colorBlend = THREE.MathUtils.smoothstep(distance, 3, 48);
    const haze = THREE.MathUtils.smoothstep(distance, 180, 650) * 0.78;

    for (const [index, edge] of boundary.entries()) {
      const x = edge.x * scale;
      const z = edge.z * scale;
      const groundHeight = blend < 1 ? getTerrainVertexHeightAtPosition(x, z, waterBasins) : 0;
      const height = THREE.MathUtils.lerp(groundHeight, getMountainHeight(x, z), blend);
      const color = HILL_COLOR.clone()
        .lerp(MOUNTAIN_COLOR, THREE.MathUtils.smoothstep(height, 5, 54))
        .lerp(HAZE_COLOR, haze);
      const vegetation = Math.sin(x * 0.082 + z * 0.045) * Math.cos(z * 0.097 - x * 0.024);
      color.offsetHSL(0, 0, vegetation * 0.035 * (1 - haze));
      if (colorBlend < 1) {
        const groundColor = distance === 0 ? edge.color
          : getTerrainGroundColor(sampleEnvironmentAt(x, z, waterBasins, { size: TERRAIN_SIZE + 100 }));
        color.lerp(groundColor, 1 - colorBlend);
      }
      positions.push(x, height, z);
      colors.push(color.r, color.g, color.b);

      if (ring > 0) {
        const outer = ring * PERIMETER_SEGMENTS + index;
        const nextOuter = ring * PERIMETER_SEGMENTS + (index + 1) % PERIMETER_SEGMENTS;
        const inner = outer - PERIMETER_SEGMENTS;
        const nextInner = nextOuter - PERIMETER_SEGMENTS;
        indices.push(inner, nextInner, outer, outer, nextInner, nextOuter);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.Uint16BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  return geometry;
}

type DistantTerrainProps = {
  waterBasins: WaterBasin[];
  wetness: RefObject<number>;
  ref?: Ref<THREE.Mesh>;
};

const DistantTerrain = memo(function DistantTerrain({ waterBasins, wetness, ref }: DistantTerrainProps) {
  const geometry = useMemo(() => createDistantTerrain(waterBasins), [waterBasins]);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    if (material.current) applyGroundWetness(material.current, wetness.current, 1);
  });

  return (
    <mesh ref={ref} geometry={geometry} receiveShadow raycast={() => null}>
      <meshStandardMaterial ref={material} vertexColors roughness={1} />
    </mesh>
  );
});

export default DistantTerrain;
