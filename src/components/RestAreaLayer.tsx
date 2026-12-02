import { memo, useMemo } from 'react';
import { DoubleSide } from 'three';
import { getTerrainHeightAtPosition } from '../simulation/systems/environment';
import { REST_AREA_RADIUS } from '../simulation/systems/restAreas';
import type { RestArea } from '../types/restArea';
import type { WaterBasin } from '../types/waterSource';

const RING_SEGMENTS = 48;
const RING_WIDTH = 0.22;
const RING_CLEARANCE = 0.035;
const ringIndices = new Uint16Array(Array.from({ length: RING_SEGMENTS }, (_, index) => {
  const inner = index * 2;
  const next = ((index + 1) % RING_SEGMENTS) * 2;
  return [inner, next, inner + 1, inner + 1, next, next + 1];
}).flat());

const RestAreaMarker = memo(function RestAreaMarker({ area, waterBasins }: {
  area: RestArea;
  waterBasins: WaterBasin[];
}) {
  const positions = useMemo(() => {
    const values = new Float32Array(RING_SEGMENTS * 6);
    for (let index = 0; index < RING_SEGMENTS; index++) {
      const angle = index * 2 * Math.PI / RING_SEGMENTS;
      const directionX = Math.cos(angle);
      const directionZ = Math.sin(angle);
      for (const [side, radius] of [REST_AREA_RADIUS - RING_WIDTH, REST_AREA_RADIUS].entries()) {
        const x = area.x + directionX * radius;
        const z = area.z + directionZ * radius;
        const y = getTerrainHeightAtPosition(x, z, waterBasins) + RING_CLEARANCE;
        values.set([x, y, z], index * 6 + side * 3);
      }
    }
    return values;
  }, [area, waterBasins]);

  return (
    <mesh raycast={() => null}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="index" args={[ringIndices, 1]} />
      </bufferGeometry>
      <meshBasicMaterial color="#e4c58b" side={DoubleSide} />
    </mesh>
  );
});

export default function RestAreaLayer({ areas, waterBasins }: { areas: RestArea[]; waterBasins: WaterBasin[] }) {
  return areas.map((area) => <RestAreaMarker key={area.id} area={area} waterBasins={waterBasins} />);
}
