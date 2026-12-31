import { memo } from 'react';
import { getTreeSize } from '../simulation/systems/treeGrowth';
import { getTerrainHeightAtPosition } from '../simulation/systems/environment';
import type { PlantFood, PlantSeed, Tree } from '../types/vegetation';
import type { WaterBasin } from '../types/waterSource';

type PlantFoodLayerProps = {
  plantFoods: PlantFood[];
  trees?: Tree[];
  seeds?: PlantSeed[];
  waterBasins: WaterBasin[];
};

export default memo(function PlantFoodLayer({ plantFoods, trees, seeds, waterBasins }: PlantFoodLayerProps) {
  return (
    <group>
      {plantFoods.map((food) => {
        const parent = !food.isAvailable && food.fruit && trees?.find((tree) => tree.id === food.fruit?.parentId);
        if (!food.isAvailable && !parent) return null;
        const size = parent && getTreeSize(parent);
        const position = parent && size
          ? [
            parent.x + Math.sign(food.position.x - parent.x) * 1.35 * size.crown,
            getTerrainHeightAtPosition(parent.x, parent.z, waterBasins) + 2.72 * size.height,
            parent.z + Math.sign(food.position.z - parent.z) * 0.6 * size.crown,
          ] as const
          : food.position;
        return (
          <mesh key={food.id} position={position}>
            <sphereGeometry args={[food.fruit ? 0.18 : 0.13, 8, 6]} />
            <meshStandardMaterial color={food.color} roughness={0.8} />
          </mesh>
        );
      })}
      {seeds?.map(({ id, x, z }) => (
        <mesh key={id} position={[x, getTerrainHeightAtPosition(x, z, waterBasins) + 0.07, z]}>
          <sphereGeometry args={[0.09, 6, 4]} />
          <meshStandardMaterial color="#b28c52" roughness={1} />
        </mesh>
      ))}
    </group>
  );
});
