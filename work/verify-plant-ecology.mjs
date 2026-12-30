import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const temp = await mkdtemp(join(tmpdir(), 'hakoniwa-plants-'));
try {
  const entry = join(temp, 'entry.mjs');
  await writeFile(entry, `
    export { createInitialWorld, createPlantExperiment } from ${JSON.stringify(resolve('src/simulation/createInitialWorld.ts'))};
    export { updateFruitTransport } from ${JSON.stringify(resolve('src/simulation/systems/fruitInteractions.ts'))};
    export { stepWorld, stepPlantComparison } from ${JSON.stringify(resolve('src/simulation/stepWorld.ts'))};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  const model = join(temp, 'model.mjs');
  await bundle.write({ file: model, format: 'esm' });
  await bundle.close();
  const { createInitialWorld, createPlantExperiment, stepWorld, stepPlantComparison, updateFruitTransport } = await import(pathToFileURL(model));

  let randomState = 42;
  Math.random = () => ((randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const initial = createPlantExperiment();
  const firstGeneration = new Set(initial.trees.map(({ id }) => id));
  assert.ok(firstGeneration.size > 0);
  assert.equal(initial.plantFoods.length, 0);
  assert.ok(initial.creatures.length > 0);
  let inhabited = initial;
  const behaviors = new Set();
  for (let i = 0; i < 900; i++) {
    inhabited = stepWorld(inhabited, 0.1).world;
    for (const creature of inhabited.creatures) behaviors.add(creature.state);
    assert.ok(inhabited.creatures.every((creature) => !creature.homeid && !creature.cargo));
  }
  assert.ok(inhabited.creatures.length > 0);
  assert.ok(behaviors.has('DRINKING') && behaviors.has('EATING') && behaviors.has('RESTING'));
  assert.deepEqual(inhabited.restAreas, []);
  assert.deepEqual(inhabited.resources, []);

  const eater = initial.creatures[0];
  const fruitLife = { parentId: initial.trees[0].id, generation: 1, parentX: 0, parentZ: 0, dropsAt: 0, decaysAt: 180 };
  const Vector = eater.position.constructor;
  const fruitFixture = (hunger) => ({
    ...initial, waterBasins: [], waterSources: [], grassBlades: [], trees: [],
    soilMoisture: 0.85, weather: { ...initial.weather, remainingMinutes: 1000 },
    creatures: [{
      ...eater, hunger, position: new Vector(0, 0.6, 0), wanderDirection: new Vector(1, 0, 0), wanderTimer: 100,
    }],
    plantFoods: [{
      id: 'ripe-fruit', position: new Vector(0, 0.14, 0), nutrition: 55, color: '#e28b32',
      isAvailable: true, regrowsAt: 0, fruit: fruitLife,
    }],
  });

  randomState = 42;
  let consumed = stepWorld(fruitFixture(35), 0.1).world;
  assert.equal(consumed.creatures[0].state, 'EATING');
  assert.deepEqual(consumed.plantFoods, []);
  assert.equal(consumed.creatures[0].gutSeeds[0].id, 'ripe-fruit');
  for (let i = 0; i < 122; i++) consumed = stepWorld(consumed, 0.1).world;
  const released = consumed.plantEcology.seeds.find((seed) => seed.id === 'ripe-fruit');
  assert.equal(released?.route, 'EATEN');
  assert.ok(Math.hypot(released.x, released.z) > 5, 'ingested seed is released along the walking route');
  assert.equal(consumed.creatures[0].gutSeeds.length, 0);
  consumed = { ...consumed, creatures: [] };
  for (let i = 0; i < 40; i++) consumed = stepWorld(consumed, 0.1).world;
  const eatenSite = consumed.plantEcology.germinationSites.find((site) => site.id === 'ripe-fruit');
  assert.equal(eatenSite?.route, 'EATEN');
  assert.equal(eatenSite.x, released.x);

  let carrying = stepWorld(fruitFixture(80), 0.1).world;
  assert.equal(carrying.creatures[0].heldItem.item.id, 'ripe-fruit');
  assert.deepEqual(carrying.plantFoods, []);
  for (let i = 0; i < 90; i++) carrying = stepWorld(carrying, 0.1).world;
  assert.equal(carrying.creatures[0].heldItem, undefined);
  assert.equal(carrying.creatures[0].fruitCarryMemory, undefined, 'putting down a fresh fruit is neutral');
  assert.equal(carrying.plantFoods[0].id, 'ripe-fruit');
  assert.ok(carrying.plantFoods[0].position.x > 5, 'dropped fruit keeps its identity and moves with the animal');
  assert.equal(carrying.plantFoods[0].fruit.decaysAt, fruitLife.decaysAt);
  carrying = { ...carrying, creatures: [] };
  for (let i = 0; i < 160; i++) carrying = stepWorld(carrying, 0.1).world;
  const carriedSite = carrying.plantEcology.germinationSites.find((site) => site.id === 'ripe-fruit');
  assert.equal(carriedSite?.route, 'CARRIED');
  assert.ok(carriedSite.distanceFromParent > 5);

  // Use identical bodies, hunger, location and a fresh pair of targets. Only personal meal history differs.
  const grassAt = (x, id) => ({ ...initial.grassBlades[0], id, position: new Vector(x, 0, 0) });
  const training = fruitFixture(30);
  const grassMeal = stepWorld({ ...training, plantFoods: [], grassBlades: [grassAt(0, 'first-grass')] }, 0.1).world.creatures[0];
  const fruitMeal = stepWorld(training, 0.1).world.creatures[0];
  for (const [memory, kind, gain] of [[grassMeal.tasteMemory, 'GRASS', 35], [fruitMeal.tasteMemory, 'FRUIT', 55]]) {
    assert.deepEqual(Object.keys(memory), [kind]);
    assert.equal(memory[kind].count, 1);
    assert.ok(Math.abs(memory[kind].meanGain - gain) < 1e-8);
  }
  const choiceWorld = {
    ...training, grassBlades: [grassAt(-2, 'new-grass')],
    plantFoods: [{ ...training.plantFoods[0], id: 'new-fruit', position: new Vector(2, 0, 0) }],
  };
  const nextChoice = (memory) => stepWorld({
    ...choiceWorld, creatures: [{ ...training.creatures[0], tasteMemory: memory }],
  }, 0.1).world.creatures[0];
  const afterGrass = nextChoice(grassMeal.tasteMemory);
  const afterFruit = nextChoice(fruitMeal.tasteMemory);
  assert.equal(afterGrass.targetFoodId, 'new-grass');
  assert.equal(afterFruit.targetFoodId, 'new-fruit');
  assert.equal(afterGrass.lastForageChoice.unfamiliar, false);
  assert.equal(afterFruit.lastForageChoice.unfamiliar, false);
  assert.equal(nextChoice(undefined).tasteMemory, undefined, 'seeing both targets does not teach their effects');
  // An identical-looking fruit can give a different payoff. Nutrition is only observed after ingestion.
  const emptyFruit = { ...training.plantFoods[0], nutrition: 0 };
  const failedFruit = stepWorld({ ...training, plantFoods: [emptyFruit] }, 0.1).world.creatures[0];
  assert.equal(failedFruit.tasteMemory.FRUIT.lastGain, 0);
  assert.equal(nextChoice(failedFruit.tasteMemory).targetFoodId, 'new-grass');
  const repeated = stepWorld({
    ...training, plantFoods: [emptyFruit], creatures: [{ ...training.creatures[0], tasteMemory: fruitMeal.tasteMemory }],
  }, 0.1).world.creatures[0];
  assert.equal(repeated.tasteMemory.FRUIT.count, 2);
  assert.ok(Math.abs(repeated.tasteMemory.FRUIT.meanGain - 27.5) < 1e-8);
  const hardSeed = { ...fruitLife, id: 'loose-seed', x: 0, z: 0, expiresAt: 200, route: 'FALLEN' };
  const seedWorld = {
    ...choiceWorld, plantEcology: { ...choiceWorld.plantEcology, seeds: [hardSeed] },
  };
  const seedTrial = stepWorld(seedWorld, 0.1).world;
  const seedTaster = seedTrial.creatures[0];
  assert.equal(seedTaster.lastForageChoice.appearance, 'SEED', 'nearest unfamiliar object is tried');
  assert.deepEqual(seedTaster.tasteMemory.SEED, { count: 1, meanGain: 0, lastGain: 0 });
  assert.equal(seedTrial.plantEcology.seeds.length, 1);
  const retry = stepWorld({
    ...seedWorld, creatures: [{ ...training.creatures[0], tasteMemory: seedTaster.tasteMemory }],
  }, 0.1).world.creatures[0];
  assert.notEqual(retry.lastForageChoice.appearance, 'SEED');
  let heldMeal = stepWorld(fruitFixture(60), 0.1).world;
  assert.ok(heldMeal.creatures[0].heldItem);
  assert.equal(heldMeal.creatures[0].tasteMemory, undefined, 'pickup alone is not a meal');
  for (let i = 0; i < 90; i++) heldMeal = stepWorld(heldMeal, 0.1).world;
  assert.equal(heldMeal.creatures[0].tasteMemory.FRUIT.count, 1);
  assert.ok(heldMeal.creatures[0].tasteMemory.FRUIT.meanGain < 55, 'memory measures actual satiety gain at the cap');
  // One actual meal after walking, one fruit that expires along the way.
  const saved = heldMeal.creatures[0].fruitCarryMemory;
  assert.equal(saved.meals, 1);
  assert.equal(saved.last.gain, heldMeal.creatures[0].tasteMemory.FRUIT.lastGain);
  assert.ok(saved.last.extraCost > 0 && Math.abs(saved.last.minutes - 80) < 1e-6);
  let old = fruitFixture(60);
  old.plantFoods[0].fruit = { ...fruitLife, dropsAt: -140, decaysAt: 40 };
  for (let i = 0; i < 50 && !old.creatures[0].fruitCarryMemory; i++) old = stepWorld(old, 0.1).world;
  const lost = old.creatures[0].fruitCarryMemory;
  assert.equal(lost.spoiled, 1);
  assert.equal(lost.meals, 0);
  assert.equal(lost.last.gain, 0);
  assert.ok(lost.last.extraCost > 0);
  assert.equal(old.creatures[0].heldItem, undefined);
  assert.equal(old.creatures[0].tasteMemory, undefined);
  assert.deepEqual(old.plantEcology.seeds.map(s => [s.id, s.route]), [['ripe-fruit', 'CARRIED']]);

  // Reset every other difference including taste, thirst, position, age and fruit freshness.
  const tryAgain = (memory, hunger = 60) => {
    const scene = fruitFixture(hunger);
    scene.creatures[0].fruitCarryMemory = memory;
    scene.plantFoods[0].id = 'second-fruit';
    return stepWorld(scene, 0.1).world.creatures[0];
  };
  const helped = tryAgain(saved);
  const spoiled = tryAgain(lost);
  assert.equal(helped.heldItem.item.id, 'second-fruit');
  assert.ok(helped.lastFruitDecision.minutes > 80);
  assert.equal(tryAgain(undefined).lastFruitDecision.minutes, 80);
  assert.equal(spoiled.state, 'EATING');
  assert.equal(spoiled.heldItem, undefined);
  assert.equal(spoiled.fruitCarryMemory, lost, 'immediate meals do not reward carrying');
  assert.equal(spoiled.tasteMemory.FRUIT.count, 1);
  assert.equal(helped.lastFruitDecision.satiety, spoiled.lastFruitDecision.satiety);
  assert.equal(tryAgain(saved, 20).state, 'EATING');
  const shorter = tryAgain(lost, 78);
  assert.ok(shorter.heldItem && shorter.lastFruitDecision.minutes > 0 && shorter.lastFruitDecision.minutes < 80);
  const expired = fruitFixture(60);
  expired.plantFoods[0].fruit = { ...fruitLife, dropsAt: -179, decaysAt: 1 };
  const tooLate = stepWorld(expired, 0.1).world;
  assert.equal(tooLate.creatures[0].heldItem, undefined);
  assert.equal(tooLate.creatures[0].fruitCarryMemory, undefined);
  assert.equal(tooLate.creatures[0].tasteMemory, undefined);
  assert.equal(tooLate.plantEcology.seeds[0].route, 'FALLEN');
  const light = tryAgain(undefined);
  const loadTest = fruitFixture(60);
  loadTest.plantFoods[0].weight = 2;
  const heavy = stepWorld(loadTest, 0.1).world.creatures[0];
  const walk = c => stepWorld({ ...loadTest, plantFoods: [], creatures: [c] }, 0.1).world.creatures[0];
  assert.equal(heavy.heldItem.extraCost, 0);
  assert.ok(walk(heavy).hunger < walk(light).hunger);
  assert.equal(walk(heavy).heldItem.extraCost, 2 * walk(light).heldItem.extraCost);
  const drinkingWorld = { ...loadTest, plantFoods: [] };
  const dropped = updateFruitTransport({ ...light, state: 'DRINKING' }, drinkingWorld);
  assert.equal(dropped.heldItem, undefined);
  assert.equal(dropped.fruitCarryMemory, undefined);
  assert.equal(drinkingWorld.plantFoods.length, 1);
  assert.equal(drinkingWorld.plantFoods[0].fruit.decaysAt, fruitLife.decaysAt);
  console.log('Same fresh fruit after different outcomes:', JSON.stringify({
    saved: saved.last, lost: lost.last, nextAfterMeal: helped.lastFruitDecision,
    nextAfterSpoilage: spoiled.lastFruitDecision, afterSpoilageAt78: shorter.lastFruitDecision,
  }));

  console.log('Matched food choice:', afterGrass.targetFoodId, '/', afterFruit.targetFoodId, '; hard seed gain: 0');

  const legacy = createInitialWorld();
  const upgradedLegacy = stepWorld({ ...legacy, trees: undefined, restAreas: undefined, resources: undefined }, 0.1).world;
  assert.ok(upgradedLegacy.trees.length > 0 && upgradedLegacy.restAreas.length > 0 && upgradedLegacy.resources.length > 0);
  assert.equal(upgradedLegacy.plantEcology, undefined);

  randomState = 42;
  let world = { ...initial, creatures: [] };
  let trial = initial;
  const picked = new Set();
  const dispersed = new Set();
  const attached = new Set();
  const fallen = new Set();
  const seeds = new Set();
  const seedlings = new Set();
  let maturedDescendants = false;
  let replacedFounders = false;
  for (let i = 0; i < 5_500; i++) {
    const next = stepPlantComparison(trial, world, 0.1);
    trial = next.world;
    world = next.control;
    for (const creature of trial.creatures) if (creature.heldItem) picked.add(creature.heldItem.item.id);
    for (const seed of trial.plantEcology.seeds) if (seed.route !== 'FALLEN') dispersed.add(seed.id);
    for (const food of world.plantFoods) {
      if (!food.isAvailable) attached.add(food.id);
      else if (attached.has(food.id)) fallen.add(food.id);
    }
    for (const seed of world.plantEcology.seeds) {
      if (fallen.has(seed.id)) seeds.add(seed.id);
    }
    for (const tree of world.trees) {
      if (tree.life.generation === 0) continue;
      if (tree.life.growth < 1) seedlings.add(tree.id);
      if (tree.life.growth === 1 && seedlings.has(tree.id)) maturedDescendants = true;
    }
    if (world.trees.some((tree) => tree.life.generation > 0)
      && world.trees.every((tree) => !firstGeneration.has(tree.id))) replacedFounders = true;
  }
  assert.ok(attached.size && fallen.size && seeds.size && seedlings.size);
  assert.ok(maturedDescendants, 'a seedling grows into an adult');
  assert.ok(replacedFounders, 'descendants remain after all founders die');
  assert.ok(world.plantEcology.deaths >= firstGeneration.size);

  assert.deepEqual(trial.weather, world.weather);
  assert.equal(trial.soilMoisture, world.soilMoisture);
  const sites = (state) => state.plantEcology.germinationSites.map(({ x, z }) => [x, z]);
  const byRoute = (state) => Object.fromEntries(['FALLEN', 'CARRIED', 'EATEN'].map((route) => [
    route, state.plantEcology.germinationSites.filter((site) => site.route === route).length,
  ]));
  assert.notDeepEqual(sites(trial), sites(world), 'locations differ between the two worlds');
  assert.ok(trial.plantEcology.germinationSites.some((site) => site.route !== 'FALLEN'));
  assert.ok(world.plantEcology.germinationSites.every((site) => site.route === 'FALLEN'));
  const maxDistance = (state) => Number(Math.max(...state.plantEcology.germinationSites.map((site) =>
    site.distanceFromParent)).toFixed(1));
  console.log(JSON.stringify({
    trial: byRoute(trial), control: byRoute(world), picked: picked.size, dispersed: dispersed.size,
    maxDistance: { trial: maxDistance(trial), control: maxDistance(world) },
  }));
  const empty = stepWorld({ ...initial, trees: undefined, restAreas: undefined, resources: undefined }, 0.1).world;
  assert.deepEqual([empty.trees, empty.restAreas, empty.resources], [[], [], []]);
  console.log(JSON.stringify({ result: 'PASS', firstGeneration: firstGeneration.size, attached: attached.size,
    fallen: fallen.size, seeds: seeds.size, seedlings: seedlings.size, germinations: world.plantEcology.germinations,
    deaths: world.plantEcology.deaths, replacedFounders, inhabitedSurvivors: inhabited.creatures.length }));
} finally {
  await rm(temp, { recursive: true, force: true });
}
