import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const temp = await mkdtemp(join(tmpdir(), 'hakoniwa-inheritance-'));
try {
  const entry = join(temp, 'entry.mjs');
  await writeFile(entry, `
    export { createPlantExperiment } from ${JSON.stringify(resolve('src/simulation/createInitialWorld.ts'))};
    export { updateCreatureLifeCycles, getCreatureLifeStage } from ${JSON.stringify(resolve('src/simulation/systems/lifeCycle.ts'))};
    export { updatePlantEcology, seedAt } from ${JSON.stringify(resolve('src/simulation/systems/plantEcology.ts'))};
    export { updateWeather } from ${JSON.stringify(resolve('src/simulation/systems/Weather.ts'))};
    export { updateWorldTime } from ${JSON.stringify(resolve('src/simulation/systems/time.ts'))};
    export { createWorldObserver } from ${JSON.stringify(resolve('src/simulation/observation.ts'))};
    export { stepWorld } from ${JSON.stringify(resolve('src/simulation/stepWorld.ts'))};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  const file = join(temp, 'model.mjs');
  await bundle.write({ file, format: 'esm' });
  await bundle.close();
  const {
    createPlantExperiment, updateCreatureLifeCycles, getCreatureLifeStage, updatePlantEcology, seedAt,
    updateWorldTime, updateWeather, createWorldObserver, stepWorld,
  } = await import(pathToFileURL(file));

  function setRandom(seed) {
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  }
  setRandom(42);
  const initial = createPlantExperiment();
  const [first, second] = initial.creatures;
  const makeParents = (motherEnergy, fatherEnergy) => [
    { ...first, position: first.position.clone(), sex: 'FEMALE', age: 1_000, reproductionTimer: 0,
      hunger: motherEnergy, metabolism: 0.9, partnerId: second.id, tasteMemory: { GRASS: { count: 1, meanGain: 30, lastGain: 30 } } },
    { ...second, position: first.position.clone().addScalar(0.5), sex: 'MALE', age: 1_000, reproductionTimer: 0,
      hunger: fatherEnergy, metabolism: 1.1, partnerId: first.id },
  ];
  const reproduce = (parents, experimental = true) =>
    updateCreatureLifeCycles(parents, [], [], initial.fieldLimit, 0.1, experimental);
  for (const energies of [[80, 64], [64, 80]]) {
    Math.random = () => 0.1;
    const result = reproduce(makeParents(...energies));
    assert.equal(result.births, 0);
    assert.deepEqual(result.creatures.map(({ hunger }) => hunger), energies);
  }
  Math.random = () => 0.9;
  const failed = reproduce(makeParents(80, 80));
  assert.equal(failed.births, 0);
  assert.deepEqual(failed.creatures.map(({ hunger }) => hunger), [80, 80]);
  Math.random = () => 0.1;
  const parents = makeParents(80, 80);
  const born = reproduce(parents);
  assert.equal(born.births, 1);
  const [mother, father, child] = born.creatures;
  assert.equal(mother.hunger + father.hunger + child.hunger, 160);
  assert.deepEqual(parents.map(({ hunger }) => hunger), [80, 80]);
  assert.deepEqual([mother.hunger, father.hunger, child.hunger], [52, 64, 44]);
  assert.ok(child.metabolism > 0.95 && child.metabolism < 1);
  assert.deepEqual(child.parentIds, parents.map(({ id }) => id));
  assert.equal(child.generation, 1);
  assert.equal(child.tasteMemory, undefined);
  assert.equal(child.rainExperience, undefined);
  assert.equal(getCreatureLifeStage({ ...child, metabolism: 0.9, age: 720 }), 'CHILD');
  assert.equal(getCreatureLifeStage({ ...child, metabolism: 1.1, age: 720 }), 'ADULT');
  assert.equal(reproduce(makeParents(50, 50), false).creatures[2].hunger, 100);

  const ancestor = { ...initial.trees[0], x: 0, z: 0, life: { ...initial.trees[0].life, reserves: 1.3, growthRate: 1.1 } };
  const noon = { ...initial.time, hour: 12, elapsedSeconds: 24 };
  const sample = { ...initial, waterBasins: [], trees: [ancestor], plantFoods: [], time: noon, soilMoisture: 0.8 };
  const underfunded = { ...sample, trees: [{ ...ancestor, life: { ...ancestor.life, reserves: 0.1 } }] };
  updatePlantEcology(underfunded);
  assert.equal(underfunded.plantFoods.length, 0);
  updatePlantEcology(sample);
  assert.equal(sample.plantFoods.length, 1);
  const lineage = sample.plantFoods[0].fruit;
  assert.ok(sample.trees[0].life.reserves < ancestor.life.reserves);
  assert.ok(lineage.growthRate >= 1.05 && lineage.growthRate <= 1.15);
  assert.equal(lineage.seedReserves, 0.55);
  for (const route of ['FALLEN', 'CARRIED', 'EATEN']) {
    const seed = seedAt('s', lineage, { x: 6, z: 0 }, 240, route);
    const germinating = { ...sample, trees: [], plantFoods: [], plantEcology: { ...sample.plantEcology, seeds: [seed] } };
    updatePlantEcology(germinating);
    assert.equal(germinating.trees[0].life.growthRate, lineage.growthRate);
    assert.equal(germinating.trees[0].life.reserves, lineage.seedReserves);
    assert.equal(germinating.trees[0].life.generation, ancestor.life.generation + 1);
  }

  const observer = createWorldObserver({ ...initial, creatures: parents, trees: [] });
  const withChild = { ...initial, time: updateWorldTime(initial.time, 0.5), creatures: born.creatures, trees: [] };
  observer.record(withChild);
  const observed = observer.getSnapshot().generations.creatures;
  assert.equal(observed[1].living.count, 1);
  observer.record({ ...withChild, creatures: [mother, father] });
  const afterDeath = observer.getSnapshot().generations.creatures;
  assert.equal(afterDeath[1].appeared.count, 1);
  assert.equal(afterDeath[1].living, undefined);
  console.log('PASS: reserves, parent-to-child rates, maturation, seed routes, and cohort retention.');

  if (process.argv.includes('--compare')) {
    const summarize = (rates) => ({
      count: rates.length,
      mean: rates.length ? Number((rates.reduce((sum, value) => sum + value, 0) / rates.length).toFixed(3)) : null,
    });
    const summarizeGenerations = (alive, generation, rate) => Object.fromEntries(
      [...new Set(alive.map(generation))].sort((a, b) => a - b)
        .map((n) => [n, summarize(alive.filter((item) => generation(item) === n).map(rate))]),
    );
    const plantTotals = new Map([[0.3, []], [0.8, []]]);
    for (const seed of [42, 97, 173]) {
      setRandom(seed);
      const start = createPlantExperiment();
      for (const moisture of [0.3, 0.8]) {
        let world = { ...start, creatures: [], soilMoisture: moisture };
        for (let i = 0; i < 12 * 48; i++) {
          world = { ...world, time: updateWorldTime(world.time, 3) };
          updatePlantEcology(world);
        }
        plantTotals.get(moisture).push(...world.trees.map(({ life }) => life.growthRate));
        console.log(JSON.stringify({ seed, moisture,
          plants: summarizeGenerations(world.trees, (tree) => tree.life.generation, (tree) => tree.life.growthRate),
          germinations: world.plantEcology.germinations }));
      }
      setRandom(seed);
      let weather = start.weather;
      const weatherSchedule = Array.from({ length: 20_160 }, () => {
        weather = updateWeather(weather, 1);
        return weather;
      });
      for (const grassEvery of [1, 5]) {
        setRandom(seed);
        let world = { ...start, grassBlades: start.grassBlades.filter((_, index) => index % grassEvery === 0) };
        for (const sharedWeather of weatherSchedule) {
          if (!world.creatures.length) break;
          world = stepWorld(world, 0.1, sharedWeather).world;
        }
        console.log(JSON.stringify({ seed, grassEvery, day: world.time.day + 1,
          creatures: summarizeGenerations(world.creatures, (creature) => creature.generation, (creature) => creature.metabolism),
          births: world.populationTotals.births }));
      }
    }
    console.log(JSON.stringify({ pooledPlants: Object.fromEntries([...plantTotals].map(([moisture, rates]) =>
      [moisture, summarize(rates)])) }));
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
