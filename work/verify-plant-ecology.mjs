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
    export { stepWorld, stepPlantComparison } from ${JSON.stringify(resolve('src/simulation/stepWorld.ts'))};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  const model = join(temp, 'model.mjs');
  await bundle.write({ file: model, format: 'esm' });
  await bundle.close();
  const { createInitialWorld, createPlantExperiment, stepWorld, stepPlantComparison } = await import(pathToFileURL(model));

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

  let consumed = stepWorld(fruitFixture(35), 0.1).world;
  assert.equal(consumed.creatures[0].state, 'EATING');
  assert.deepEqual(consumed.plantFoods, []);
  assert.equal(consumed.creatures[0].gutSeeds[0].id, 'ripe-fruit');
  for (let i = 0; i < 122; i++) consumed = stepWorld(consumed, 0.1).world;
  const released = consumed.plantEcology.seeds.find((seed) => seed.id === 'ripe-fruit');
  assert.equal(released?.route, 'EATEN');
  assert.ok(released.x > 5, 'ingested seed is released along the walking route');
  assert.equal(consumed.creatures[0].gutSeeds.length, 0);
  consumed = { ...consumed, creatures: [] };
  for (let i = 0; i < 40; i++) consumed = stepWorld(consumed, 0.1).world;
  const eatenSite = consumed.plantEcology.germinationSites.find((site) => site.id === 'ripe-fruit');
  assert.equal(eatenSite?.route, 'EATEN');
  assert.equal(eatenSite.x, released.x);

  let carrying = stepWorld(fruitFixture(80), 0.1).world;
  assert.equal(carrying.creatures[0].carriedFruit.food.id, 'ripe-fruit');
  assert.deepEqual(carrying.plantFoods, []);
  for (let i = 0; i < 90; i++) carrying = stepWorld(carrying, 0.1).world;
  assert.equal(carrying.creatures[0].carriedFruit, undefined);
  assert.equal(carrying.plantFoods[0].id, 'ripe-fruit');
  assert.ok(carrying.plantFoods[0].position.x > 5, 'dropped fruit keeps its identity and moves with the animal');
  assert.equal(carrying.plantFoods[0].fruit.decaysAt, fruitLife.decaysAt);
  carrying = { ...carrying, creatures: [] };
  for (let i = 0; i < 160; i++) carrying = stepWorld(carrying, 0.1).world;
  const carriedSite = carrying.plantEcology.germinationSites.find((site) => site.id === 'ripe-fruit');
  assert.equal(carriedSite?.route, 'CARRIED');
  assert.ok(carriedSite.distanceFromParent > 5);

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
    for (const creature of trial.creatures) if (creature.carriedFruit) picked.add(creature.carriedFruit.food.id);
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
