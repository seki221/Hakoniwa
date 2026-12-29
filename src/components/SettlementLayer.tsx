import { memo } from 'react';
import { getTerrainHeightAtPosition } from '../simulation/systems/environment';
import { ROOF_HEIGHT, TREE_CANOPY_RADIUS } from '../simulation/systems/rainShelter';
import { getXZDistance } from '../simulation/systems/space';
import type { ResourceKind, RestArea } from '../types/restArea';
import type { WaterBasin } from '../types/waterSource';
import type { WorldState } from '../types/world';

export const ResourceModel = memo(function ResourceModel({ kind }: { kind: ResourceKind }) {
  if (kind === 'STONE') {
    return (
      <mesh position={[0, 0.19, 0]} scale={[1, 0.82, 0.94]} castShadow receiveShadow raycast={() => null}>
        <dodecahedronGeometry args={[0.5, 0]} />
        <meshStandardMaterial color="#8a8b82" flatShading />
      </mesh>
    );
  }
  if (kind === 'FOOD') {
    return (
      <mesh position={[0, 0.21, 0]} scale={[1, 0.92, 1]} castShadow raycast={() => null}>
        <icosahedronGeometry args={[0.25, 1]} />
        <meshStandardMaterial color="#e5983c" flatShading />
      </mesh>
    );
  }
  const branch = kind === 'BRANCH';
  const radius = branch ? 0.08 : 0.2;
  return (
    <group position={[0, radius, 0]}>
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow raycast={() => null}>
        <cylinderGeometry args={[radius, radius, 1.05, 8]} />
        <meshStandardMaterial color={branch ? '#b08656' : '#92502e'} flatShading />
      </mesh>
      {branch && (
        <mesh position={[0.1, 0.05, 0.14]} rotation={[1.25, 0.8, 0]} castShadow raycast={() => null}>
          <cylinderGeometry args={[0.04, 0.06, 0.52, 6]} />
          <meshStandardMaterial color="#b08656" />
        </mesh>
      )}
    </group>
  );
});

const GroundResources = memo(function GroundResources({ resources, waterBasins }: Pick<WorldState, 'resources' | 'waterBasins'>) {
  return resources?.map(({ id, x, z, kind }) => (
    <group key={id} position={[x, getTerrainHeightAtPosition(x, z, waterBasins), z]} rotation={[0, x + z, 0]}>
      <ResourceModel kind={kind} />
    </group>
  ));
});

const roofPosts = [Math.PI / 3, Math.PI, 5 * Math.PI / 3];
const ThatchedRoof = memo(function ThatchedRoof({ roof, waterBasins }: {
  roof: NonNullable<RestArea['roof']>; waterBasins: WaterBasin[];
}) {
  const { x, z } = roof;
  const height = getTerrainHeightAtPosition(x, z, waterBasins) + ROOF_HEIGHT;
  return (
    <group position={[x, height, z]}>
      {roofPosts.map((angle) => {
        const dx = Math.cos(angle) * 1.6;
        const dz = Math.sin(angle) * 1.6;
        const length = height - getTerrainHeightAtPosition(x + dx, z + dz, waterBasins) + 0.12;
        return (
          <mesh key={angle} position={[dx, -length / 2, dz]} castShadow raycast={() => null}>
            <cylinderGeometry args={[0.085, 0.11, length, 7]} />
            <meshStandardMaterial color="#785037" />
          </mesh>
        );
      })}
      <mesh castShadow receiveShadow raycast={() => null}>
        <cylinderGeometry args={[1.18, TREE_CANOPY_RADIUS, 0.44, 16]} />
        <meshStandardMaterial flatShading color="#b18346" />
      </mesh>
      <mesh position={[0, 0.47, 0]} castShadow receiveShadow raycast={() => null}>
        <coneGeometry args={[1.42, 0.72, 16]} />
        <meshStandardMaterial flatShading color="#d6a556" />
      </mesh>
    </group>
  );
});

const stockKinds: ResourceKind[] = ['FOOD', 'STONE', 'WOOD', 'BRANCH'];
const Stockpile = memo(function Stockpile({ area, trees, waterBasins }: Pick<WorldState, 'trees' | 'waterBasins'> & {
  area: RestArea;
}) {
  const stock = area.stock;
  if (!stock || !stockKinds.some((kind) => stock[kind] > 0)) return null;
  const offsets = [-1.5, 1.5, 0];
  const x = offsets.map((dx) => area.x + dx)
    .find((x) => !trees?.some((tree) => getXZDistance({ x, z: area.z }, tree) < 1)) ?? area.x;
  return stockKinds.map((kind, index) => {
    if (!stock[kind]) return null;
    const z = area.z + (index - 1.5) * 0.5;
    const y = getTerrainHeightAtPosition(x, z, waterBasins);
    return (
      <group key={kind} position={[x, y, z]} scale={0.55}>
        {Array.from({ length: Math.min(stock[kind], 4) }, (_, layer) => (
          <group key={layer} position={[0, layer * (kind === 'BRANCH' ? 0.16 : 0.42), 0]}>
            <ResourceModel kind={kind} />
          </group>
        ))}
      </group>
    );
  });
});

type SettlementProps = Pick<WorldState, 'resources' | 'restAreas' | 'trees' | 'waterBasins'>;

export default function SettlementLayer({ resources, restAreas, trees, waterBasins }: SettlementProps) {
  return (
    <>
      <GroundResources resources={resources} waterBasins={waterBasins} />
      {restAreas?.map((area) => (
        <group key={area.id}>
          {area.roof && <ThatchedRoof roof={area.roof} waterBasins={waterBasins} />}
          <Stockpile area={area} trees={trees} waterBasins={waterBasins} />
        </group>
      ))}
    </>
  );
}
