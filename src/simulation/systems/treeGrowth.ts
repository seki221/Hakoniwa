import type { Tree } from '../../types/vegetation';
import { getDeterministicUnitValue } from './environment';

export const ORDINARY_TREE_LIFESPAN = 4_320;
const LARGE_TREE_LIFESPAN = 17_280;
const LARGE_TREE_CHANCE = 0.03;

// The same tree keeps its lifetime after a save and reload without storing another trait.
export function getTreeLifespan(tree: Tree): number {
  if (!tree.life) return ORDINARY_TREE_LIFESPAN;
  const roll = getDeterministicUnitValue(tree.x, tree.z, 7349 + tree.life.generation * 47);
  return roll < LARGE_TREE_CHANCE ? LARGE_TREE_LIFESPAN : ORDINARY_TREE_LIFESPAN;
}

export function getTreeSize(tree: Tree) {
  if (!tree.life) return { crown: 1, crownHeight: 1, height: 1, trunk: 1 };
  const extra = Math.max(0, Math.min(1, (tree.life.age - ORDINARY_TREE_LIFESPAN) / 8_640));
  return { crown: 1 + extra * 1.4, crownHeight: 1 + extra * 0.8, height: 1 + extra * 0.45, trunk: 1 + extra * 1.8 };
}
