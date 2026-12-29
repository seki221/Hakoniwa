import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const root = process.cwd();
const temp = await mkdtemp('/private/tmp/hakoniwa-shelter-');
const bundle = await rolldown({
  input: 'shelter-test',
  platform: 'node',
  plugins: [{
    name: 'shelter-test',
    resolveId(id) { if (id === 'shelter-test') return '\0test'; },
    load(id) {
      if (id === '\0test') return `
        export { createInitialWorld, createPlantExperiment } from '${root}/src/simulation/createInitialWorld.ts';
        export { stepWorld } from '${root}/src/simulation/stepWorld.ts';
        export { createWorldObserver, getRestAppearance, getShelterUsage } from '${root}/src/simulation/observation.ts';
        export { getWaterBasinInteractionDistance } from '${root}/src/simulation/systems/space.ts';
        export { getShelterPosition } from '${root}/src/simulation/systems/rainShelter.ts';
      `;
    },
  }],
});
try {
  await bundle.write({ file: `${temp}/model.mjs`, format: 'esm' });
  const {
    createInitialWorld, createPlantExperiment, stepWorld, getShelterPosition, getWaterBasinInteractionDistance,
    createWorldObserver, getRestAppearance, getShelterUsage,
  } = await import(pathToFileURL(`${temp}/model.mjs`));
  let seed = 42;
  Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const initial = createInitialWorld();
  assert.ok(initial.trees.length > 1);
  const tree = { id: 'tree_0', x: 0, z: 0 };
  const Vector = initial.creatures[0].position.constructor;
  const fixture = {
    ...initial, trees: [tree], resources: [], restAreas: [], waterBasins: [], waterSources: [], grassBlades: [], plantFoods: [],
    time: { ...initial.time, speed: 1 },
    weather: { ...initial.weather, condition: 'RAIN', precipitation: 0.8 },
    creatures: [{
      ...initial.creatures[0], age: 800, position: new Vector(6, 0.6, 0), velocity: new Vector(),
      wanderDirection: new Vector(0, 0, 1), wanderTimer: 100, thirst: 0, hunger: 100,
    }],
  };
  const advance = (source, seconds) => {
    let world = source;
    const states = new Set();
    for (let i = 0; i < seconds * 30; i++) {
      world = stepWorld(world, 1 / 30).world;
      states.add(world.creatures[0].state);
    }
    return { world, states };
  };
  const sheltered = advance(fixture, 6);
  const exposed = advance({ ...fixture, trees: [] }, 6);
  assert.deepEqual([...sheltered.states], ['HEADING_TO_SHELTER', 'SHELTERING']);
  assert.deepEqual([...exposed.states], ['WANDERING']);
  const staying = advance(sheltered.world, 2).world;
  const visitor = staying.creatures[0];
  const overlappingHome = [{ id: visitor.homeid, x: tree.x, z: tree.z }];
  const sleeper = { ...visitor, state: 'RESTING', rainShelter: undefined };
  assert.equal(getRestAppearance(visitor, overlappingHome).label, '木の下で雨宿り');
  assert.equal(getRestAppearance(sleeper, overlappingHome).label, '巣で休息');
  assert.equal(getRestAppearance(sleeper, []).label, '休息');
  const incoming = {
    ...fixture.creatures[0], id: 'incoming', state: 'HEADING_TO_SHELTER', rainShelter: { treeId: tree.id, slot: 1 },
  };
  const passing = { ...sleeper, id: 'passing', position: getShelterPosition(tree, 2) };
  assert.deepEqual(getShelterUsage(tree, [visitor, incoming, passing]),
    { sheltering: 1, reserved: 1, blocked: 1, available: 0 });
  assert.equal(getShelterUsage(tree, [visitor, incoming]).available, 1);
  assert.deepEqual(staying.creatures[0].position, sheltered.world.creatures[0].position);
  assert.equal(advance({ ...staying, weather: initial.weather }, 1).world.creatures[0].rainShelter, undefined);
  const thirsty = { ...staying, creatures: [{ ...staying.creatures[0], thirst: 20 }] };
  assert.equal(advance(thirsty, 1).world.creatures[0].rainShelter, undefined);

  const positions = [0, 1, 2].map((slot) => getShelterPosition(tree, slot).multiplyScalar(4));
  positions.push(new Vector(0, 0, 6));
  const group = { ...fixture, creatures: positions.map((position, index) => ({
    ...fixture.creatures[0], id: `creature_${index}`, position,
  })) };
  const filled = advance(group, 8).world;
  const occupants = filled.creatures.filter(({ state }) => state === 'SHELTERING');
  assert.equal(occupants.length, 3, JSON.stringify(filled.creatures.map(({ state, position, rainShelter }) => ({ state, position, rainShelter }))));
  assert.deepEqual(getShelterUsage(tree, filled.creatures),
    { sheltering: 3, reserved: 0, blocked: 0, available: 0 });
  assert.equal(new Set(occupants.map(({ rainShelter }) => rainShelter.slot)).size, 3);
  assert.equal(filled.creatures.find(({ state }) => state !== 'SHELTERING').rainShelter, undefined);
  assert.ok(advance({ ...fixture, trees: undefined }, 0.1).world.trees.length > 1);
  // Learn by walking into the canopy. Replay the next rain with the same body and position.
  const plantWorld = createPlantExperiment();
  const leftTree = { ...plantWorld.trees[0], id: 'west', x: -6, z: 0 };
  const rightTree = { ...leftTree, id: 'east', x: 6 };
  const adult = {
    ...plantWorld.creatures[0], age: 800, hunger: 95, thirst: 0, wanderTimer: 100,
    position: new Vector(0, 0.6, 0), velocity: new Vector(), wanderDirection: new Vector(0, 0, 1),
  };
  const rain = {
    ...fixture, plantEcology: plantWorld.plantEcology, trees: [leftTree, rightTree], creatures: [adult],
    weather: { ...fixture.weather, remainingMinutes: 1_000 },
  };
  const open = advance(rain, 1).world.creatures[0];
  assert.equal(open.rainExperience.exposure, 1);
  assert.ok(open.rainExperience.wetness > 0);
  assert.equal(open.rainRestTarget, undefined, 'nearby trees alone do not supply a target');
  assert.deepEqual(open.knownTreeIds, []);

  function learnAt(side) {
    const training = {
      ...rain,
      creatures: [{ ...adult, position: new Vector(side * 3.5, 0.6, 0), wanderDirection: new Vector(side, 0, 0) }],
    };
    const learned = advance(training, 2).world;
    assert.equal(learned.creatures[0].state, 'SHELTERING');
    assert.equal(learned.creatures[0].rainExperience.exposure, 0.08);
    assert.ok(learned.creatures[0].rainExperience.places.some(({ exposure }) => exposure === 1));
    const dried = advance({ ...learned, weather: initial.weather }, 2).world.creatures[0];
    assert.equal(dried.rainRestTarget, undefined);
    assert.equal(dried.rainExperience.wetness, 0);
    assert.deepEqual(dried.rainExperience.places, learned.creatures[0].rainExperience.places);
    return dried.rainExperience;
  }
  const west = learnAt(-1);
  const east = learnAt(1);
  function nextRain(rainExperience) {
    return {
      ...rain,
      time: { ...rain.time, elapsedSeconds: 24 * 60, day: 1 },
      plantEcology: { ...rain.plantEcology, nextUpdateAt: 24 * 60 + 30 },
      creatures: [{ ...adult, rainExperience }],
    };
  }
  const westTrial = nextRain(west);
  const eastTrial = nextRain(east);
  const westChoice = advance(westTrial, 0.1).world.creatures[0];
  const eastChoice = advance(eastTrial, 0.1).world.creatures[0];
  assert.ok(westChoice.rainRestTarget.x < -4 && eastChoice.rainRestTarget.x > 4);
  const westRest = advance(westTrial, 6).world.creatures[0];
  const eastRest = advance(eastTrial, 6).world.creatures[0];
  assert.equal(westRest.state, 'SHELTERING');
  assert.equal(eastRest.state, 'SHELTERING');
  assert.ok(westRest.position.x < -4 && eastRest.position.x > 4);
  assert.equal(getRestAppearance(westRest, []).label, '雨宿り中');
  const driedByTree = advance(westTrial, 10).world.creatures[0];
  const stayedOutside = advance(nextRain(undefined), 10).world.creatures[0];
  assert.ok(driedByTree.rainExperience.wetness < stayedOutside.rainExperience.wetness);

  const missingTree = { ...westTrial, trees: [rightTree] };
  assert.equal(advance(missingTree, 0.1).world.creatures[0].rainRestTarget.id, westChoice.rainRestTarget.id);
  const lostCanopy = advance(missingTree, 8).world.creatures[0];
  assert.equal(lostCanopy.rainRestTarget, undefined);
  assert.equal(lostCanopy.rainExperience.places.find(({ id }) => id === westChoice.rainRestTarget.id).exposure, 1);
  const thirstyExperiment = advance({ ...westTrial, creatures: [{ ...westRest, thirst: 20 }] }, 0.1).world.creatures[0];
  assert.equal(thirstyExperiment.rainRestTarget, undefined);
  const observer = createWorldObserver(westTrial);
  let observedRain = westTrial;
  for (let frame = 0; frame < 180; frame++) {
    observedRain = stepWorld(observedRain, 1 / 30).world;
    observer.record(observedRain);
  }
  const [lastStop] = observer.getSnapshot().creatures[0].rainStops;
  assert.equal(lastStop.time.day, 1);
  assert.ok(lastStop.x < -4);
  const forceRest = (wetness) => advance({
    ...rain, weather: initial.weather,
    creatures: [{ ...adult, stamina: 10, rainExperience: { places: [], wetness } }],
  }, 1).world.creatures[0].stamina;
  assert.ok(forceRest(1) < forceRest(0), 'a wet creature recovers stamina more slowly');
  console.log('Learned rain rest:', westRest.position.x.toFixed(2), eastRest.position.x.toFixed(2),
    'wetness:', driedByTree.rainExperience.wetness.toFixed(2), stayedOutside.rainExperience.wetness.toFixed(2));

  const tracked = initial.creatures[0];
  let observed = initial;
  let state;
  const trace = [];
  for (let frame = 0; frame < 85 * 30; frame++) {
    observed = stepWorld(observed, 1 / 30).world;
    const current = observed.creatures.find(({ id }) => id === tracked.id);
    if (!current) break;
    const goal = current.targetWaterSourceId ?? current.targetFoodId ?? current.rainShelter?.treeId
      ?? (current.state === 'RETURNING_TO_REST_AREA' ? current.homeid : null);
    const key = JSON.stringify([current.state, goal]);
    if (key === state && frame % 150 !== 0) continue;
    state = key;
    const basin = observed.waterBasins.find(({ id }) =>
      id === observed.waterSources.find(({ id }) => id === goal)?.basinId);
    const target = basin?.position
      ?? observed.grassBlades.find(({ id }) => id === goal)?.position
      ?? observed.plantFoods.find(({ id }) => id === goal)?.position
      ?? observed.restAreas.find(({ id }) => id === goal);
    const round = (number) => Number(number.toFixed(2));
    const { x, z } = current.position;
    trace.push({
      second: round(frame / 30), state: current.state, goal, x: round(x), z: round(z),
      remaining: target ? round(Math.max(0, Math.hypot(x - target.x, z - target.z)
        - (basin ? getWaterBasinInteractionDistance(basin) : 0))) : null,
      thirst: round(current.thirst), satiety: round(current.hunger), stamina: round(current.stamina),
    });
  }
  console.table(trace);

  const sunny = { ...fixture, weather: initial.weather, trees: [] };
  const food = { ...initial.plantFoods[0], isAvailable: true, position: new Vector(3, 0, 0) };
  const eater = { ...fixture.creatures[0], position: new Vector(0, 0.6, 0), hunger: 50 };
  const feeding = advance({ ...sunny, creatures: [eater], plantFoods: [food] }, 4);
  assert.ok(feeding.states.has('HEADING_TO_FOOD') && feeding.states.has('EATING'));
  assert.equal(feeding.world.plantFoods[0].isAvailable, false);
  const home = { id: 'rest_area_0', x: 5, z: 0 };
  const returning = advance({ ...sunny, restAreas: [home],
    creatures: [{ ...eater, homeid: home.id, hunger: 100, stamina: 37 }] }, 4);
  assert.ok(returning.states.has('RETURNING_TO_REST_AREA') && returning.states.has('RESTING'));
  assert.ok(Math.hypot(returning.world.creatures[0].position.x - home.x, returning.world.creatures[0].position.z) <= 2.5);

  const water = initial.waterSources.find(({ state }) => state === 'CLEAN');
  const basin = initial.waterBasins.find(({ id }) => id === water.basinId);
  const shoreDistance = getWaterBasinInteractionDistance(basin);
  const drinker = { ...eater, hunger: 100, thirst: 20,
    position: basin.position.clone().add(new Vector(shoreDistance + 2, 0.6, 0)) };
  const drinking = advance({ ...sunny, creatures: [drinker], waterSources: [water], waterBasins: [basin] }, 4);
  assert.ok(drinking.states.has('HEADING_TO_WATER') && drinking.states.has('DRINKING'));
  assert.ok(drinking.world.creatures[0].thirst < 1);
  const dry = advance({ ...sunny, creatures: [drinker], waterSources: [{ ...water, amount: 0, state: 'DRY' }], waterBasins: [basin] }, 4);
  assert.deepEqual([...dry.states], ['WANDERING']);
  assert.ok(dry.world.creatures[0].thirst >= drinker.thirst);

  const tiredDrinker = { ...drinker, stamina: 15.2, hunger: 100, thirst: 85 };
  const fallbackBasin = {
    ...basin, id: 'fallback_basin',
    position: basin.position.clone().add(new Vector(0, 0, 2 * shoreDistance + 8)),
  };
  const fallbackWater = { ...water, id: 'fallback_water', basinId: fallbackBasin.id };
  const waterTrip = { ...sunny, creatures: [tiredDrinker],
    waterSources: [water, fallbackWater], waterBasins: [basin, fallbackBasin] };
  const stopped = advance(waterTrip, 1).world;
  assert.equal(stopped.creatures[0].state, 'RESTING');
  assert.equal(stopped.creatures[0].targetWaterSourceId, water.id);
  const resting = advance(stopped, 1).world;
  assert.equal(resting.creatures[0].state, 'RESTING');
  assert.deepEqual(resting.creatures[0].position, stopped.creatures[0].position);
  assert.ok(resting.creatures[0].stamina > stopped.creatures[0].stamina);

  // Make the other pond closer during the rest so the choice cannot be explained by distance.
  const closerBasin = { ...fallbackBasin, position: tiredDrinker.position.clone().add(new Vector(0, 0, shoreDistance + 0.5)) };
  const resume = { ...resting, waterBasins: [basin, closerBasin] };
  const resumed = advance(resume, 3).world;
  assert.equal(resumed.creatures[0].state, 'HEADING_TO_WATER');
  assert.equal(resumed.creatures[0].targetWaterSourceId, water.id);
  for (const state of ['DRY', 'POLLUTED']) {
    const changedWater = { ...water, state, amount: state === 'DRY' ? 0 : water.amount };
    const redirected = advance({ ...resume, waterSources: [changedWater, fallbackWater] }, 3).world;
    assert.equal(redirected.creatures[0].targetWaterSourceId, fallbackWater.id);
  }
  console.log('Water trip verified: target retained during rest, same pond resumed, dry or polluted pond replaced');

  console.log('Rain shelter verified: seek, arrive, stay, leave, capacity, control without trees, legacy generation');
} finally {
  await bundle.close();
  await rm(temp, { recursive: true, force: true });
}
