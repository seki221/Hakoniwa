import * as THREE from 'three';
import type { ResourceKind } from './restArea';
import type { FruitLineage, PlantFood } from './vegetation';

export const ADULT_AGE = 720;
export const getMaturityAge = ({ metabolism }: { metabolism?: number }) => ADULT_AGE / (metabolism ?? 1);
export type Traits = { curiosity: number; caution: number; sociability: number };
export type NavigationState = { targetId: string; bestDistance: number; stalledSeconds: number };

export type CreatureFaction = 'GREEN' | 'RED' | 'BLUE';
export type CreatureSex = 'FEMALE' | 'MALE';
export type CreatureBehaviorState =
  | 'WANDERING'
  | 'HEADING_TO_WATER'
  | 'DRINKING'
  | 'HEADING_TO_FOOD'
  | 'EATING'
  | 'RETURNING_TO_REST_AREA'
  | 'HEADING_TO_SHELTER'
  | 'SHELTERING'
  | 'FOLLOWING_PARENT'
  | 'GATHERING'
  | 'HAULING'
  | 'BUILDING'
  | 'MOVING_HOME'
  | 'RESTING';

export type CreatureStaminaProfile = {
  maxStamina: number;
  forcedRestRatio: number;
  restedRatio: number;
  daytimeDistanceCost: number;
  daytimeSpeedCost: number;
  nightRecoveryRate: number;
  restRecoveryRate: number;
};

export type HeldItem<T> = {
  item: T;
  weight: number;
  pickedUpAt: number;
  carryUntil: number;
  extraCost: number;
};

export type FruitCarryMemory = {
  meals: number;
  spoiled: number;
  totalNetGain: number;
  last: { outcome: 'EATEN' | 'SPOILED'; minutes: number; gain: number; extraCost: number };
};

export type FoodAppearance = 'GRASS' | 'FRUIT' | 'SEED';
export type TasteMemory = Partial<Record<FoodAppearance, { count: number; meanGain: number; lastGain: number }>>;
export type ForageChoice = { id: string; appearance: FoodAppearance; unfamiliar: boolean };
export type RainPlace = { id: string; x: number; z: number; exposure: number; sampledAt: number };
export type RainExperience = {
  wetness: number;
  places: RainPlace[];
  exposure?: number;
};

export type SharedPlace = {
  x: number;
  z: number;
  age: number;
  food: number;
  water: number;
  rest: number;
  left?: boolean;
  returnedAt?: number;
};

export type SharedExperience = {
  companionId: string;
  sample?: SharedPlace;
  places: SharedPlace[];
  lastRecall?: { age: number; place: SharedPlace };
};

export type KnownWaterSource = {
  sourceId: string;
  learnedBy: 'DISCOVERED' | 'SHARED';
};

export type CreatureState = {
  id: string;
  name: string;
  /*集落情報 */
  settlementid: string;
  homeid: string;
  traits?: Traits;
  knownTreeIds?: string[];
  knownFoodIds?: string[];
  knownHomeIds?: string[];
  lastMoveAge?: number;
  homeRestSeconds?: number;
  movingToHomeId?: string;
  cargo?: ResourceKind;
  heldItem?: HeldItem<PlantFood>;
  fruitCarryMemory?: FruitCarryMemory;
  lastFruitDecision?: { satiety: number; minutes: number; previous?: FruitCarryMemory['last']['outcome'] };
  gutSeeds?: { id: string; lineage: FruitLineage; releaseAt: number }[];
  targetResourceId?: string;
  followingParentId?: string;
  navigation?: NavigationState;
  avoidTarget?: { id: string; remaining: number };
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  wanderDirection: THREE.Vector3;
  wanderTimer: number;
  rainShelter?: { treeId: string; slot: number };
  rainExperience?: RainExperience;
  sharedExperience?: SharedExperience;
  rainRestTarget?: RainPlace;
  targetWaterSourceId: string | null;
  knownWaterSources?: KnownWaterSource[];
  familiarWaterSourceId?: string | null;
  targetFoodId: string | null;
  tasteMemory?: TasteMemory;
  lastForageChoice?: ForageChoice;
  mealTimeRemaining?: number;
  type: 'CREATURE';
  hp: number;
  stamina: number;
  staminaProfile: CreatureStaminaProfile;
  metabolism?: number;
  thirst: number;
  hunger: number;
  affiliation: CreatureFaction;
  state: CreatureBehaviorState;
  age: number;
  lifeExpectancy: number;
  generation: number;
  parentIds: string[];
  sex: CreatureSex;
  partnerId: string | null;
  reproductionTimer: number;
};

export type ResourceInformation = {
  id: string;
  resourceId: string;
  discoveredAt: number;
  expiresAt: number;
};
