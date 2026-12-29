export type ResourceKind = 'FOOD' | 'STONE' | 'BRANCH' | 'WOOD';

export type RestArea = {
  id: string;
  x: number;
  z: number;
  stock?: Record<ResourceKind, number>;
  roof?: { x: number; z: number };
  shelterShortage?: number;
  buildProgress?: number;
};
