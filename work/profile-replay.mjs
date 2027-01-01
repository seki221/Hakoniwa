import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const dir = await mkdtemp(join(tmpdir(), 'replay-profile-'));
try {
  const source = name => JSON.stringify(resolve('src/simulation/' + name + '.ts'));
  const entry = join(dir, 'entry.mjs');
  const file = join(dir, 'model.mjs');
  await writeFile(entry, `
    export { createPlantReplay } from ${source('plantReplay')};
    export { createWorldObserver } from ${source('observation')};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  await bundle.write({ file, format: 'esm' });
  await bundle.close();
  const { createPlantReplay, createWorldObserver } = await import(pathToFileURL(file));
  const replay = createPlantReplay(97);
  let world = replay.initial, control = { ...world, creatures: [] };
  const observer = createWorldObserver(world);
  const rows = [];
  let simulation = [], observation = [];
  const percentile = (arr, p) => [...arr].sort((a, b) => a - b)[Math.floor((arr.length - 1) * p)];
  for (let tick = 1; tick <= 20 * 1440; tick++) {
    const start = performance.now();
    const result = replay.step(world, control);
    const mid = performance.now();
    world = result.world;
    control = result.control;
    observer.record(world, result.deaths, control.plantEcology, 'batch');
    const end = performance.now();
    simulation.push(mid - start);
    observation.push(end - mid);
    if (tick % 1440 === 0) {
      rows.push({ day: tick / 1440, creatures: world.creatures.length, grass: world.grassBlades.length,
        seeds: world.grassPopulation.seeds.length, trees: world.trees.length,
        digest: createHash('sha256').update(JSON.stringify(world)).digest('hex'),
        controlDigest: createHash('sha256').update(JSON.stringify(control)).digest('hex'),
        simulationMedianMs: percentile(simulation, 0.5), simulationP95Ms: percentile(simulation, 0.95),
        simulationMaxMs: Math.max(...simulation), observerP95Ms: percentile(observation, 0.95) });
      simulation = [];
      observation = [];
      console.error('day', tick / 1440);
    }
  }
  console.log(JSON.stringify(rows, null, 2));
} finally {
  await rm(dir, { recursive: true, force: true });
}
