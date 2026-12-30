import type * as THREE from 'three';

export type GrassLife = {
  generation: number;
  growthRate: number;
  reserves: number;
  expiresAt: number;
  localMoisture: number;
};

export type GrassSeed = {
  id: number;
  x: number;
  z: number;
  generation: number;
  growthRate: number;
  expiresAt: number;
};

export type GrassPopulation = {
  nextUpdateAt: number;
  nextSeedId: number;
  seeds: GrassSeed[];
  germinations: number;
  grazed: number;
  maxGeneration: number;
};

export type GrassBlade = {
  life?: GrassLife;
  id: string;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  height: number;
  width: number;
  rotationY: number;
  lean: number;
  color: string;
  swayPhase: number;
  swayStrength: number;
  isEdible: boolean;
  regrowsAt: number;
};

export type PlantFood = {
  id: string;
  position: THREE.Vector3;
  color: string;
  nutrition: number;
  weight?: number;
  isAvailable: boolean;
  regrowsAt: number;
  fruit?: FruitLineage & { dropsAt: number; decaysAt: number; carried?: true };
};

export type FruitLineage = {
  parentId: string;
  generation: number;
  parentX: number;
  parentZ: number;
  growthRate?: number;
  seedReserves?: number;
};
export type SeedRoute = 'FALLEN' | 'CARRIED' | 'EATEN';
export type PlantSeed = FruitLineage & { id: string; x: number; z: number; expiresAt: number; route: SeedRoute };
export type GerminationSite = Pick<PlantSeed, 'id' | 'x' | 'z' | 'route'> & { distanceFromParent: number };

export type Tree = {
  id: string;
  x: number;
  z: number;
  life?: { growth: number; reserves: number; age: number; generation: number; growthRate?: number; parentId?: string };
};

export type PlantEcology = {
  nextUpdateAt: number;
  nextId: number;
  seeds: PlantSeed[];
  germinations: number;
  deaths: number;
  germinationSites: GerminationSite[];
};
