import { simulationRandom } from '../random';
import * as THREE from 'three';
import { inheritedTraits } from './perception';
import { inheritRate } from './inheritance';
import { getMaturityAge, type CreatureState } from '../../types/creature';
import { createInitialStaminaProfile } from './fatigue';
import { createInitialWanderDirection, createInitialWanderTimer } from './movement';
import { getCreatureHeightAtPosition } from './space';
import type { WaterBasin, WaterSource } from '../../types/waterSource';

export type CreatureLifeStage = 'CHILD' | 'ADULT' | 'OLD';
export type CreatureDeathCause = 'OLD_AGE' | 'STARVATION' | 'DEHYDRATION';
export type CreatureDeath = {
  creature: CreatureState;
  causes: CreatureDeathCause[];
};

const OLD_AGE_RATIO = 0.75;
const OFFSPRING_DISTANCE = 2.2;
export const BIRTH_ENERGY = { minimum: 65, mother: 28, father: 16 } as const;

export const REPRODUCTION_PROFILE = {
  maxCreatures: 60,
  mateSearchRadius: 6,
  pairFormationChancePerSecond: 0.08,
  birthProximity: 8,
  birthAttemptInterval: 144,
  birthAttemptJitter: 72,
  birthChancePerAttempt: 0.35,
} as const;

export const getCreatureLifeStage = (creature: CreatureState): CreatureLifeStage => {
  if (creature.age < getMaturityAge(creature)) return 'CHILD';
  if (creature.age >= creature.lifeExpectancy * OLD_AGE_RATIO) return 'OLD';
  return 'ADULT';
};

export const getCreatureScale = (creature: CreatureState): number => {
  if (getCreatureLifeStage(creature) === 'CHILD') {
    return 0.45 + 0.55 * (creature.age / getMaturityAge(creature));
  }

  return getCreatureLifeStage(creature) === 'OLD' ? 0.88 : 1;
};

const nextReproductionTimer = (): number =>
  REPRODUCTION_PROFILE.birthAttemptInterval
  + simulationRandom() * REPRODUCTION_PROFILE.birthAttemptJitter;

const createOffspring = (
  parent: CreatureState,
  partner: CreatureState,
  serial: number,
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  experimental: boolean,
): CreatureState => {
  const angle = simulationRandom() * Math.PI * 2;
  const distance = OFFSPRING_DISTANCE + simulationRandom() * OFFSPRING_DISTANCE;
  const position = parent.position.clone().add(new THREE.Vector3(
    Math.cos(angle) * distance,
    0,
    Math.sin(angle) * distance,
  ));
  position.x = THREE.MathUtils.clamp(position.x, -fieldLimit, fieldLimit);
  position.z = THREE.MathUtils.clamp(position.z, -fieldLimit, fieldLimit);
  position.y = getCreatureHeightAtPosition(position, waterBasins, waterSources);
  const staminaProfile = createInitialStaminaProfile(serial);
  const id = `creature_${serial}`;

  return {
    type: 'CREATURE',
    affiliation: parent.affiliation,
    homeid: parent.homeid,
    settlementid: parent.settlementid,
    traits: inheritedTraits(parent, partner),
    hp: 100,
    id,
    name: id,
    position,
    velocity: new THREE.Vector3(),
    wanderDirection: createInitialWanderDirection(),
    wanderTimer: createInitialWanderTimer(),
    rainShelter: undefined,
    targetWaterSourceId: null,
    knownWaterSources: [],
    familiarWaterSourceId: null,
    targetFoodId: null,
    mealTimeRemaining: 0,
    stamina: staminaProfile.maxStamina,
    staminaProfile,
    thirst: 0,
    hunger: experimental ? BIRTH_ENERGY.mother + BIRTH_ENERGY.father : 100,
    ...(experimental && {
      metabolism: inheritRate(((parent.metabolism ?? 1) + (partner.metabolism ?? 1)) / 2, simulationRandom()),
    }),
    state: 'WANDERING',
    age: 0,
    lifeExpectancy: 4_320 + simulationRandom() * 2_880,
    generation: Math.max(parent.generation, partner.generation) + 1,
    parentIds: [parent.id, partner.id],
    sex: simulationRandom() < 0.5 ? 'FEMALE' : 'MALE',
    partnerId: null,
    reproductionTimer: nextReproductionTimer(),
  };
};

const pairEligibleCreatures = (
  creatures: CreatureState[],
  delta: number,
): CreatureState[] => {
  const livingIds = new Set(creatures.map((creature) => creature.id));
  const pairedCreatures = creatures.map((creature) => ({
    ...creature,
    partnerId: creature.partnerId && livingIds.has(creature.partnerId)
      ? creature.partnerId
      : null,
  }));
  const pairedIds = new Set(
    pairedCreatures
      .filter((creature) => creature.partnerId)
      .map((creature) => creature.id),
  );

  for (const creature of pairedCreatures) {
    if (pairedIds.has(creature.id) || getCreatureLifeStage(creature) !== 'ADULT') {
      continue;
    }

    const mate = pairedCreatures
      .filter((candidate) =>
        candidate.id !== creature.id
        && !pairedIds.has(candidate.id)
        && candidate.sex !== creature.sex
        && getCreatureLifeStage(candidate) === 'ADULT'
        && candidate.position.distanceTo(creature.position)
          <= REPRODUCTION_PROFILE.mateSearchRadius)
      .sort((left, right) =>
        left.position.distanceTo(creature.position)
        - right.position.distanceTo(creature.position))[0];

    if (
      mate
      && simulationRandom()
        < REPRODUCTION_PROFILE.pairFormationChancePerSecond * delta
    ) {
      creature.partnerId = mate.id;
      mate.partnerId = creature.id;
      pairedIds.add(creature.id);
      pairedIds.add(mate.id);
    }
  }

  return pairedCreatures;
};

export const updateCreatureLifeCycles = (
  creatures: CreatureState[],
  waterBasins: WaterBasin[],
  waterSources: WaterSource[],
  fieldLimit: number,
  delta: number,
  experimental = false,
  nextCreatureNumber?: number,
): { creatures: CreatureState[]; deaths: CreatureDeath[]; births: number; nextCreatureNumber?: number } => {
  const livingCreatures: CreatureState[] = [];
  const deaths: CreatureDeath[] = [];
  for (const creature of creatures) {
    const updatedCreature = {
      ...creature,
      age: creature.age + delta,
      reproductionTimer: creature.reproductionTimer - delta,
    };
    const reachedLifeExpectancy = updatedCreature.age >= updatedCreature.lifeExpectancy;
    const starved = updatedCreature.hunger <= 0;
    const dehydrated = updatedCreature.thirst >= 100;

    if (!reachedLifeExpectancy && !starved && !dehydrated) {
      livingCreatures.push(updatedCreature);
      continue;
    }

    const causes: CreatureDeathCause[] = [];
    if (reachedLifeExpectancy) causes.push('OLD_AGE');
    if (starved) causes.push('STARVATION');
    if (dehydrated) causes.push('DEHYDRATION');
    deaths.push({ creature: updatedCreature, causes });
  }
  const pairedCreatures = pairEligibleCreatures(livingCreatures, delta);
  const availableSlots = REPRODUCTION_PROFILE.maxCreatures - pairedCreatures.length;
  if (availableSlots <= 0) return { creatures: pairedCreatures, deaths, births: 0, nextCreatureNumber };

  const usedIds = new Set(creatures.flatMap((creature) => [creature.id, ...creature.parentIds]));
  let serial = nextCreatureNumber ?? 0;
  while (usedIds.has(`creature_${serial}`)) serial += 1;
  if (!Number.isSafeInteger(serial)) throw new Error('個体番号が上限に達しました。');
  const offspring: CreatureState[] = [];
  const byId = new Map(pairedCreatures.map((creature) => [creature.id, creature]));
  for (const creature of pairedCreatures) {
    if (
      offspring.length >= availableSlots
      || creature.sex !== 'FEMALE'
      || getCreatureLifeStage(creature) !== 'ADULT'
      || creature.reproductionTimer > 0
      || !creature.partnerId
    ) {
      continue;
    }

    const partner = byId.get(creature.partnerId);
    const canAttemptBirth = partner
      && getCreatureLifeStage(partner) === 'ADULT'
      && partner.position.distanceTo(creature.position)
        <= REPRODUCTION_PROFILE.birthProximity;

    if (!canAttemptBirth) continue;
    if (experimental && Math.min(creature.hunger, partner.hunger) < BIRTH_ENERGY.minimum) continue;

    creature.reproductionTimer = nextReproductionTimer();
    if (simulationRandom() >= REPRODUCTION_PROFILE.birthChancePerAttempt) continue;

    offspring.push(createOffspring(
      creature,
      partner,
      serial,
      waterBasins,
      waterSources,
      fieldLimit,
      experimental,
    ));
    usedIds.add(`creature_${serial}`);
    do {
      serial += 1;
    } while (usedIds.has(`creature_${serial}`));
    if (!Number.isSafeInteger(serial)) throw new Error('個体番号が上限に達しました。');
    if (experimental) {
      creature.hunger -= BIRTH_ENERGY.mother;
      partner.hunger -= BIRTH_ENERGY.father;
    }
  }

  return { creatures: [...pairedCreatures, ...offspring], deaths, births: offspring.length,
    nextCreatureNumber: nextCreatureNumber === undefined ? undefined : serial };
};
