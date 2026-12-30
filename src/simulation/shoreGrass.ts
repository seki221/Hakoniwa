import type { WorldState } from '../types/world';

const shores = [
  ['waterbasin_pond_1', '北西の池'],
  ['waterbasin_lake_0', '中央の湖'],
  ['waterbasin_pond_0', '南西の池'],
] as const;

// Use the fixed terrain rim so changing water levels don't move the study area.
export function countShoreGrass(world: WorldState) {
  return shores.flatMap(([id, name]) => {
    const basin = world.waterBasins.find((b) => b.id === id);
    if (!basin) return [];
    const radius = Math.max(...basin.size) / 2;
    const onShore = ({ x, z }: { x: number; z: number }) => {
      const distance = Math.hypot(x - basin.position.x, z - basin.position.z) - radius;
      return distance >= 0 && distance <= 10;
    };
    const plants = world.grassBlades.filter(({ position }) => onShore(position)).length;
    const seeds = world.grassPopulation?.seeds.filter(onShore).length ?? 0;
    return [{ id, name, plants, seeds }];
  });
}
