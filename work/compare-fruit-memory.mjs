// node work/compare-fruit-memory.mjs [replicates] > comparison.json
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { rolldown } from 'rolldown';

import { returnPlugin, traceReturns } from './trace-fruit-returns.mjs';

const DAY = 1440;
const HORIZON = 108 * DAY;
const plugin = {
  name: 'fruit-comparison',
  transform(code, id) {
    if (!id.endsWith('/fruitInteractions.ts')) return;
    const pick = 'world.plantFoods = world.plantFoods.filter';
    const eat = 'const meal = rememberTaste';
    assert.equal(code.split(pick).length, 2);
    assert.equal(code.split(eat).length, 2);
    return code.replace(pick, 'globalThis.fruitComparison.pick(creature, food);\n' + pick)
      .replace(eat, 'globalThis.fruitComparison.eat(creature, food);\n' + eat);
  },
};

async function run({ url, seed, replicate, mode }) {
  const { randomStream, withRandomSource, createPlantExperiment, stepWorld, updateWeather } = await import(url);
  let world = withRandomSource(randomStream(seed), createPlantExperiment);
  const initial = createHash('sha256').update(JSON.stringify(world)).digest('hex');
  const sky = randomStream(seed + 1);
  // Replicate zero reproduces the earlier experiment.
  const actions = randomStream(seed + 2 + replicate * 10000);
  const weather = createHash('sha256');
  let tick = 0, encounters = 0, meals = 0, returns = 0, exposure = 0, births = 0, lifeMinutes = 0;
  let deaths = 0, lastBirth = 0, maxGen = 0, extinct = null;
  const living = new Map();
  const trace = process.env.FRUIT_RETURN_DIR && traceReturns(process.env.FRUIT_RETURN_DIR,replicate,mode);
  if (process.env.GRASS_RECALL_TRACE) trace?.initialGrass(world.grassBlades);
  function register(creature) {
    trace?.register(creature,tick);
    living.set(creature.id, { birth: tick, inside: new Set(), visited: new Set(), ate: new Set() });
  }
  world.creatures.forEach(register);
  globalThis.fruitComparison = {
    pick(creature, food) {
      // An expired item is not an encounter with edible fruit.
      if (tick < food.fruit.decaysAt) encounters++;
    },
    eat(creature, food) {
      meals++;
      living.get(creature.id)?.ate.add(food.fruit.parentId);
    },
  };
  for (tick = 1; tick <= HORIZON; tick++) {
    const nextWeather = withRandomSource(sky, () => updateWeather(world.weather, 1));
    weather.update(JSON.stringify(nextWeather));
    if (extinct !== null) { world.weather = nextWeather; continue; }
    if (tick % (10 * DAY) === 0) console.error(seed, replicate, mode, 'day', tick / DAY);
    trace?.begin(tick);
    exposure += world.creatures.length;
    const result = withRandomSource(actions, () => stepWorld(world, 0.1, nextWeather, mode));
    world = result.world;
    for (const { creature, causes } of result.deaths) {
      const life = living.get(creature.id);
      assert(life);
      trace?.death(creature, causes);
      trace?.path(creature);
      lifeMinutes += tick - life.birth;
      deaths++;
      living.delete(creature.id);
    }
    const trees = new Map(world.trees.map(tree => [tree.id, tree]));
    const cells = new Map();
    for (const tree of world.trees) {
      const key = Math.floor(tree.x / 10) + ',' + Math.floor(tree.z / 10);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(tree);
    }
    for (const creature of world.creatures) {
      if (creature.age === 0) {
        register(creature);
        births++;
        lastBirth = tick;
        maxGen = Math.max(maxGen, creature.generation);
      }
      const life = living.get(creature.id);
      assert(life);
      if (process.env.FRUIT_RECALL_TRACE) trace?.follow(creature,world);
      if (trace && (tick % 30 === 0 || creature.age === 0)) trace.path(creature);
      const x = creature.position.x, z = creature.position.z;
      for (const id of life.inside) {
        const tree = trees.get(id);
        if (!tree || Math.hypot(x - tree.x, z - tree.z) > 10) {
          trace?.exit(creature, id);
          life.inside.delete(id);
        }
      }
      const cellX = Math.floor(x / 10), cellZ = Math.floor(z / 10);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        for (const tree of cells.get((cellX + dx) + ',' + (cellZ + dz)) ?? []) {
          if (life.inside.has(tree.id) || (x - tree.x) ** 2 + (z - tree.z) ** 2 > 64) continue;
          if (life.visited.has(tree.id) && life.ate.has(tree.id)) {
            returns++;
            trace?.entry(creature, tree);
          }
          life.visited.add(tree.id);
          life.inside.add(tree.id);
        }
      }
    }
    if (!world.creatures.length) extinct = tick;
  }
  assert.equal(births + 20 - deaths, world.creatures.length);
  assert.equal(world.populationTotals.births, births);
  assert.equal(world.populationTotals.deaths, deaths);
  const result = { seed, replicate, mode, initial, weather: weather.digest('hex'),
    encounters, meals, returns, exposure, births, deaths, lifeMinutes, lastBirth, maxGen,
    alive: world.creatures.length, extinct };
  await trace?.finish(result,world);
  await writeFile(join(tmpdir(), 'fruit-memory-' + seed + '-' + replicate + '-' + mode + '.json'), JSON.stringify(result));
  return result;
}

if (!isMainThread) {
  parentPort.postMessage(await run(workerData));
} else {
  const replicates = Number(process.argv[2] ?? 5);
  assert(Number.isSafeInteger(replicates) && replicates > 0);
  const directory = await mkdtemp(join(tmpdir(), 'fruit-memory-'));
  try {
    const input = join(directory, 'index.mjs'), output = join(directory, 'model.mjs');
    const source = name => JSON.stringify(resolve('src/simulation/' + name + '.ts'));
    await writeFile(input, `
      export { createPlantExperiment } from ${source('createInitialWorld')};
      export { stepWorld } from ${source('stepWorld')};
      export { updateWeather } from ${source('systems/Weather')};
      export { randomStream, withRandomSource } from ${source('random')};
    `);
    const bundle = await rolldown({ input, platform: 'node', plugins: process.env.FRUIT_RETURN_DIR ? [returnPlugin,plugin] : [plugin] });
    await bundle.write({ file: output, format: 'esm' });
    await bundle.close();
    const layouts = process.env.FRUIT_RETURN_DIR ? [97] : [97,173];
    const requested = process.env.FRUIT_TRIALS?.split(',');
    assert(!requested || (requested.length > 0 && requested.every(value => /^\d+$/.test(value))));
    const trials = requested
      ? requested.map(Number)
      : Array.from({ length: replicates }, (_, index) => process.env.FRUIT_RETURN_DIR ? index+1 : index);
    assert(trials.every(Number.isSafeInteger) && new Set(trials).size === trials.length);
    const modes = process.env.FRUIT_RECALL_ONLY ? ['recall'] : ['record', 'recall'];
    const jobs = layouts.flatMap(seed => trials.map(replicate =>
      modes.map(mode => ({ seed, replicate, mode, url: pathToFileURL(output).href }))).flat());
    const results = [];
    let nextJob = 0;
    async function execute() {
      while (nextJob < jobs.length) {
        const index = nextJob++;
        results[index] = await new Promise((resolveWorker, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: jobs[index] });
          worker.once('message', resolveWorker);
          worker.once('error', reject);
          worker.once('exit', code => { if (code) reject(new Error('worker exit ' + code)); });
        });
        const result = results[index];
        console.error(result.seed, result.replicate, result.mode, 'extinct', result.extinct);
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, availableParallelism()) }, execute));
    if (modes.length === 2) for (let index = 0; index < results.length; index += 2) {
      assert.equal(results[index].initial, results[index + 1].initial);
      assert.equal(results[index].weather, results[index + 1].weather);
    }
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
