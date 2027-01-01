import type { GrassBlade } from '../../types/vegetation';
import { SIGHT_DISTANCE } from './perception';

type IndexedGrass = { index: number; blade: GrassBlade };
type GrassGrid = {
  cells: Map<string, IndexedGrass[]>;
  neighborhoods: Map<string, GrassBlade[]>;
};
const grids = new WeakMap<GrassBlade[], GrassGrid>();

// Grass arrays are replaced when plants grow or are eaten.
export function getNearbyGrass(blades: GrassBlade[], position: { x: number; z: number }): GrassBlade[] {
  let grid = grids.get(blades);
  if (!grid) {
    grid = { cells: new Map(), neighborhoods: new Map() };
    const cells = grid.cells;
    blades.forEach((blade, index) => {
      const x = Math.floor(blade.position.x / SIGHT_DISTANCE);
      const z = Math.floor(blade.position.z / SIGHT_DISTANCE);
      const key = `${x},${z}`;
      const cell = cells.get(key);
      if (cell) cell.push({ index, blade });
      else cells.set(key, [{ index, blade }]);
    });
    grids.set(blades, grid);
  }
  const x = Math.floor(position.x / SIGHT_DISTANCE);
  const z = Math.floor(position.z / SIGHT_DISTANCE);
  const key = `${x},${z}`;
  const cached = grid.neighborhoods.get(key);
  if (cached) return cached;
  const candidates: IndexedGrass[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const cell = grid.cells.get(`${x + dx},${z + dz}`);
      if (cell) candidates.push(...cell);
    }
  }
  // Preserve the original order, including ties and target preference.
  candidates.sort((a, b) => a.index - b.index);
  const result = candidates.map(({ blade }) => blade);
  grid.neighborhoods.set(key, result);
  return result;
}
