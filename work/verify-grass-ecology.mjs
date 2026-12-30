import assert from 'node:assert/strict';
import records from './fruit-carry-replay.json' with { type: 'json' };
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const temp = await mkdtemp(join(tmpdir(), 'hakoniwa-grass-'));
try {
  const entry = join(temp, 'entry.mjs');
  await writeFile(entry, `
    export { createPlantExperiment, createInitialWorld } from ${JSON.stringify(resolve('src/simulation/createInitialWorld.ts'))};
    export { stepWorld } from ${JSON.stringify(resolve('src/simulation/stepWorld.ts'))};
    export { createPlantReplay, STEPS_PER_DAY } from ${JSON.stringify(resolve('src/simulation/plantReplay.ts'))};
    export { createWorldObserver } from ${JSON.stringify(resolve('src/simulation/observation.ts'))};
    export { countShoreGrass } from ${JSON.stringify(resolve('src/simulation/shoreGrass.ts'))};
    export { updateWeather } from ${JSON.stringify(resolve('src/simulation/systems/Weather.ts'))};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  const file = join(temp, 'model.mjs');
  await bundle.write({ file, format: 'esm' });
  await bundle.close();
  const { createPlantExperiment, createInitialWorld, stepWorld, updateWeather, createPlantReplay,
    STEPS_PER_DAY, countShoreGrass, createWorldObserver } = await import(pathToFileURL(file));

  function randomStream(seed) {
    return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  }

  Math.random = randomStream(42);
  const initial = createPlantExperiment();
  const founder = initial.grassBlades[0];
  const hungry = { ...initial.creatures[0], position: founder.position.clone(), hunger: 30 };
  const plot = { ...initial, trees: [], plantFoods: [], grassBlades: [founder], creatures: [hungry] };
  const eaten = stepWorld(plot, 0.1).world;
  assert.equal(eaten.creatures[0].tasteMemory.GRASS.lastGain, 35);
  assert.deepEqual(eaten.grassBlades, []);
  assert.equal(eaten.grassPopulation.grazed, 1);
  assert.equal(plot.grassBlades.length, 1);
  assert.equal(initial.grassPopulation.grazed, 0);
  let bare = { ...eaten, creatures: [], growthSeconds: 100_000 };
  for (let i = 0; i < 72; i++) bare = stepWorld(bare, 12).world;
  assert.deepEqual(bare.grassBlades, []);
  assert.deepEqual(bare.grassPopulation.seeds, []);

  // A well-fed parent releases seeds; its existing seeds survive removal of the parent.
  const fertile = { ...plot, creatures: [], soilMoisture: 0.85, grassBlades: [
    { ...founder, life: { ...founder.life, reserves: 1, expiresAt: 5000 } },
  ] };
  const seeded = stepWorld(fertile, 12, initial.weather).world;
  assert.ok(seeded.grassPopulation.seeds.length > 0);
  assert.ok(seeded.grassBlades[0].life.reserves < 1);
  assert.equal(seeded.grassPopulation.germinations, 0);
  const seed = seeded.grassPopulation.seeds[0];
  assert.ok(seed.generation === 1 && Math.abs(seed.growthRate - founder.life.growthRate) <= 0.05);
  assert.ok(Math.hypot(seed.x - founder.position.x, seed.z - founder.position.z) >= 0.99);

  // Use a known land site to isolate moisture, expiry, and competition for the same cell.
  const site = initial.grassBlades.find((blade) => blade.life.localMoisture < 0.6 && blade.id !== founder.id);
  const landed = { ...seed, x: site.position.x, z: site.position.z };
  const seedBed = { ...seeded, grassBlades: [], grassPopulation: { ...seeded.grassPopulation,
    seeds: [landed, { ...landed, id: landed.id + 1 }] } };
  const germinated = stepWorld(seedBed, 12, initial.weather).world;
  assert.equal(germinated.grassBlades.length, 1);
  assert.equal(germinated.grassPopulation.seeds.length, 1);
  assert.equal(germinated.grassPopulation.germinations, 1);
  assert.equal(germinated.grassPopulation.maxGeneration, 1);
  assert.deepEqual(germinated.grassBlades[0].life.growthRate, seed.growthRate);
  assert.equal(germinated.grassBlades[0].position.x, landed.x);
  assert.notEqual(germinated.grassBlades[0].id, founder.id);
  const dry = stepWorld({ ...seedBed, soilMoisture: 0 }, 12, initial.weather).world;
  assert.equal(dry.grassBlades.length, 0);
  assert.equal(dry.grassPopulation.seeds.length, 2);
  const expired = stepWorld({ ...seedBed, grassPopulation: { ...seedBed.grassPopulation,
    seeds: [{ ...landed, expiresAt: 240 }] } }, 12, initial.weather).world;
  assert.equal(expired.grassPopulation.seeds.length, 0);
  assert.equal(expired.grassBlades.length, 0);

  const classic = createInitialWorld();
  const classicBlade = classic.grassBlades[0];
  const regrown = stepWorld({ ...classic, creatures: [], growthSeconds: 1000,
    grassBlades: [{ ...classicBlade, isEdible: false, regrowsAt: 999 }] }, 0.1).world;
  assert.equal(regrown.grassPopulation, undefined);
  assert.equal(regrown.grassBlades[0].id, classicBlade.id);
  assert.equal(regrown.grassBlades[0].isEdible, true);
  console.log('PASS: grazing, seed budget, dispersal, dormancy, germination, local crowding, expiry and legacy regrowth.');

  // Interleave independent runs and unrelated random draws, as happens during rendering.
  for (const seed of [97, 42]) {
    // The fruit-carry fixture predates shared-place memory.
    const mode = process.argv.includes('--replay') ? 'off' : 'recall';
    const replay = createPlantReplay(seed, mode);
    const twin = createPlantReplay(seed, mode);
    let world = replay.initial;
    let control = { ...world, creatures: [] };
    const observer = createWorldObserver(world);
    let notifications = 0;
    observer.subscribe(() => { notifications++; });
    let other = twin.initial;
    let otherControl = { ...other, creatures: [] };
    assert.equal(world.grassBlades.length, seed === 97 ? 2742 : 2751);
    for (let i = 0; i < 20; i++) {
      const step = replay.step(world, control);
      ({ world, control } = step);
      observer.record(world, step.deaths, control.plantEcology, i === 19 ? 'end' : 'batch');
      Math.random();
      ({ world: other, control: otherControl } = twin.step(other, otherControl));
      assert.deepEqual(world.weather, control.weather);
    }
    assert.equal(notifications, 0);
    observer.publish();
    assert.equal(notifications, 1);
    assert.equal(observer.getSnapshot().world.time.tick, 20);
    assert.deepEqual(world, other);
    assert.deepEqual(control, otherControl);
    if (!process.argv.includes('--replay')) continue;

    const checkpoints = [36 * STEPS_PER_DAY, 38 * STEPS_PER_DAY, 58512, 54 * STEPS_PER_DAY];
    const samples = [];
    const outcomes = { EATEN: 0, SPOILED: 0 };
    const seen = new WeakSet();
    const examples = {};
    let extinction;
    while (world.time.tick < 54 * STEPS_PER_DAY) {
      ({ world, control } = replay.step(world, control));
      for (const creature of world.creatures) {
        const last = creature.fruitCarryMemory?.last;
        if (last && !seen.has(last)) {
          seen.add(last);
          outcomes[last.outcome]++;
        }
        const decision = creature.lastFruitDecision;
        if (decision?.previous && !examples[decision.previous]) {
          examples[decision.previous] = { tick: world.time.tick, id: creature.id, ...decision };
        }
      }
      if (!world.creatures.length) extinction ??= world.time.tick;
      if (checkpoints.includes(world.time.tick)) {
        const shores = countShoreGrass(world).map(({ plants, seeds }) => [plants, seeds]);
        samples.push({ tick: world.time.tick, alive: world.creatures.length, shores });
        console.log('Sample', seed, JSON.stringify(samples.at(-1)));
      }
    }
    console.log('First subsequent decisions', seed, examples);
    assert.deepEqual(Object.keys(examples).sort(), ['EATEN', 'SPOILED']);
    assert.deepEqual(outcomes, records[seed].outcomes);
    assert.deepEqual(samples, records[seed].samples);
    assert.equal(extinction, undefined);
    assert.deepEqual([world.creatures.length, world.grassBlades.length, world.grassPopulation.seeds.length,
      world.populationTotals.births, world.populationTotals.deaths],
      records[seed].final);
    console.log('PASS: 54 days', seed);
  }
  console.log('PASS: independent replay streams and shared control weather.');

  if (process.argv.includes('--compare')) {
    // Even the youngest founder reaches its maximum lifespan within 50 days.
    const days = 54;
    const delta = 0.1;
    for (const seed of [42, 97, 173]) {
      Math.random = randomStream(seed);
      const initial = createPlantExperiment();
      const minutes = delta * initial.time.speed;
      Math.random = randomStream(seed + 1);
      let weather = initial.weather;
      const schedule = Array.from({ length: days * 1440 / minutes }, () => {
        weather = updateWeather(weather, minutes);
        return weather;
      });

      const startingState = JSON.stringify(initial);
      for (const soil of [null, 0.8, 0.02]) {
        Math.random = randomStream(seed + 2);
        let world = initial;
        const deaths = { STARVATION: 0, DEHYDRATION: 0, OLD_AGE: 0 };
        let highestAnimalGeneration = 0;
        let highestTreeGeneration = 0;
        let extinctionDay = null;
        let grassLostDay = null;
        let longestFoodGap = 0;
        let foodGap = 0;
        let lateGrassMeals = 0;
        let lateFruitMeals = 0;
        for (const [i, sharedWeather] of schedule.entries()) {
          // Hold plant soil moisture at the treatment value before each normal step.
          // Rain and sunshine still affect light, water sources and animals identically in each pair.
          const previous = world;
          const startOfStep = soil === null ? world : { ...world, soilMoisture: soil };
          const result = stepWorld(startOfStep, delta, sharedWeather);
          world = result.world;
          const day = (i + 1) * minutes / 1440;
          for (const death of result.deaths) for (const cause of death.causes) deaths[cause]++;
          for (const c of world.creatures) highestAnimalGeneration = Math.max(highestAnimalGeneration, c.generation);
          for (const t of world.trees) highestTreeGeneration = Math.max(highestTreeGeneration, t.life.generation);
          if (!world.creatures.length) extinctionDay ??= day;
          if (!world.grassBlades.length && !world.grassPopulation.seeds.length) grassLostDay ??= day;
          const foodAvailable = world.grassBlades.length || world.plantFoods.some((food) => food.isAvailable);
          foodGap = foodAvailable ? 0 : foodGap + minutes;
          longestFoodGap = Math.max(longestFoodGap, foodGap);
          if (day > days - 4) {
            lateGrassMeals += world.grassPopulation.grazed - previous.grassPopulation.grazed;
            for (const c of world.creatures) {
              if (c.state !== 'EATING' || c.tasteMemory?.FRUIT === undefined) continue;
              const before = previous.creatures.find(({ id }) => id === c.id);
              if (c.tasteMemory.FRUIT !== before?.tasteMemory?.FRUIT) lateFruitMeals++;
            }
          }
        }
        assert.equal(JSON.stringify(initial), startingState, 'comparison must preserve the shared founders');
        assert.ok(world.creatures.every((animal) => animal.generation > 0));
        const livingGenerations = [...new Set(world.creatures.map((animal) => animal.generation))].sort((a, b) => a - b);
        console.log(JSON.stringify({ seed, soil, days, livingGenerations, initialGrass: initial.grassBlades.length,
          initialTrees: initial.trees.length, initialAnimals: initial.creatures.length,
          grass: world.grassBlades.length, grassSeeds: world.grassPopulation.seeds.length,
          grassGeneration: world.grassPopulation.maxGeneration, grassLostDay, grazed: world.grassPopulation.grazed,
          trees: world.trees.length, highestTreeGeneration, animals: world.creatures.length, births: world.populationTotals.births,
          highestAnimalGeneration, extinctionDay, deaths, longestFoodGap, lateGrassMeals, lateFruitMeals }));
      }
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
