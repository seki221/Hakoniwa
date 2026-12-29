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
    export { stepWorld } from ${JSON.stringify(resolve('src/simulation/stepWorld.ts'))};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  const model = join(temp, 'model.mjs');
  await bundle.write({ file: model, format: 'esm' });
  await bundle.close();
  const { createInitialWorld, createPlantExperiment, stepWorld } = await import(pathToFileURL(model));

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
  const consumed = stepWorld({
    ...initial, grassBlades: [], creatures: [{ ...eater, hunger: 35 }],
    plantFoods: [{
      id: 'ripe-fruit', position: eater.position.clone(), nutrition: 55, color: '#e28b32',
      isAvailable: true, regrowsAt: 0,
      fruit: { parentId: initial.trees[0].id, generation: 1, dropsAt: 0, decaysAt: 180 },
    }],
  }, 0.1).world;
  assert.equal(consumed.creatures[0].state, 'EATING');
  assert.deepEqual(consumed.plantFoods, []);

  const legacy = createInitialWorld();
  const upgradedLegacy = stepWorld({ ...legacy, trees: undefined, restAreas: undefined, resources: undefined }, 0.1).world;
  assert.ok(upgradedLegacy.trees.length > 0 && upgradedLegacy.restAreas.length > 0 && upgradedLegacy.resources.length > 0);
  assert.equal(upgradedLegacy.plantEcology, undefined);

  let world = { ...initial, creatures: [] };
  const attached = new Set();
  const fallen = new Set();
  const seeds = new Set();
  const seedlings = new Set();
  let maturedDescendants = false;
  let replacedFounders = false;
  for (let i = 0; i < 5_500; i++) {
    world = stepWorld(world, 0.1).world;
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

  const empty = stepWorld({ ...initial, trees: undefined, restAreas: undefined, resources: undefined }, 0.1).world;
  assert.deepEqual([empty.trees, empty.restAreas, empty.resources], [[], [], []]);
  console.log(JSON.stringify({ result: 'PASS', firstGeneration: firstGeneration.size, attached: attached.size,
    fallen: fallen.size, seeds: seeds.size, seedlings: seedlings.size, germinations: world.plantEcology.germinations,
    deaths: world.plantEcology.deaths, replacedFounders, inhabitedSurvivors: inhabited.creatures.length }));
} finally {
  await rm(temp, { recursive: true, force: true });
}
