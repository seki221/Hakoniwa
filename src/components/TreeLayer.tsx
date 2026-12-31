import { memo } from 'react';
import { getTerrainHeightAtPosition } from '../simulation/systems/environment';
import { TREE_CANOPY_RADIUS, TREE_CROWN_HEIGHT } from '../simulation/systems/rainShelter';
import { getTreeSize } from '../simulation/systems/treeGrowth';
import type { Tree } from '../types/vegetation';
import type { WaterBasin } from '../types/waterSource';

const foliage = [
  [0, 0.2, 0, 1.52, 1.05, 1.52, '#487541'],
  [-0.8, -0.11, -0.25, 1.13, 0.77, 1.16, '#386238'],
  [0.75, 0, -0.28, 1.19, 0.85, 1.12, '#416d3b'],
  [0.06, -0.18, 0.75, 1.29, 0.77, 1.13, '#3c683c'],
  [-0.22, 0.85, 0.06, 0.97, 0.8, 1.05, '#568147'],
] as const;

export default memo(function TreeLayer({ trees, waterBasins }: { trees: Tree[]; waterBasins: WaterBasin[] }) {
  return trees.map((tree, index) => {
    const size = getTreeSize(tree);
    return (
      <group key={tree.id} name={tree.id} position={[tree.x, getTerrainHeightAtPosition(tree.x, tree.z, waterBasins), tree.z]}
        scale={[(tree.life?.growth ?? 1), (tree.life?.growth ?? 1) * size.height, (tree.life?.growth ?? 1)]} rotation={[0, tree.life ? (tree.x + tree.z) * 0.35 : index * 2.4, 0]}>
        <mesh position={[0, 1.38, 0]} scale={[size.trunk, 1, size.trunk]} castShadow receiveShadow raycast={() => null}>
          <cylinderGeometry args={[0.14, 0.25, 2.8, 9]} />
          <meshStandardMaterial color="#624b37" roughness={1} />
        </mesh>
        <group position={[0, TREE_CROWN_HEIGHT, 0]} scale={[TREE_CANOPY_RADIUS * size.crown / 2, size.crownHeight, TREE_CANOPY_RADIUS * size.crown / 2]}>
          {foliage.map(([x, y, z, sx, sy, sz, color]) => (
            <mesh key={color} position={[x, y, z]} scale={[sx, sy, sz]} castShadow receiveShadow raycast={() => null}>
              <icosahedronGeometry args={[1, 2]} />
              <meshStandardMaterial color={color} roughness={0.95} flatShading />
            </mesh>
          ))}
        </group>
      </group>
    );
  });
});
