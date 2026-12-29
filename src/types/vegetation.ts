import type * as THREE from 'three';

export type GrassBlade = {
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
  isAvailable: boolean;
  regrowsAt: number;
  fruit?: { parentId: string; generation: number; dropsAt: number; decaysAt: number };
};

export type Tree = {
  id: string;
  x: number;
  z: number;
  life?: { growth: number; reserves: number; age: number; generation: number; parentId?: string };
};

export type PlantSeed = { id: string; x: number; z: number; expiresAt: number; parentId: string; generation: number };

export type PlantEcology = {
  nextUpdateAt: number;
  nextId: number;
  seeds: PlantSeed[];
  germinations: number;
  deaths: number;
};
