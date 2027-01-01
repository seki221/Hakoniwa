import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const directory = await mkdtemp(join(tmpdir(), 'grass-benchmark-'));
try {
  const entry = join(directory, 'entry.mjs'), output = join(directory, 'model.mjs');
  const path = name => JSON.stringify(resolve('src/simulation/' + name + '.ts'));
  await writeFile(entry, `
    export { createPlantExperiment } from ${path('createInitialWorld')};
    export { randomStream, withRandomSource } from ${path('random')};
    export { getNearbyGrass } from ${path('systems/grassFoodIndex')};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  await bundle.write({ file: output, format: 'esm' });
  await bundle.close();
  const { createPlantExperiment, randomStream, withRandomSource, getNearbyGrass } = await import(pathToFileURL(output));
  const world = withRandomSource(randomStream(97), createPlantExperiment);
  const blades = world.grassBlades;
  const positions = world.creatures.map(creature => creature.position);
  function nearest(position, candidates) {
    let best = null, distance = Infinity;
    for (const blade of candidates) {
      if (!blade.isEdible) continue;
      const dx = position.x - blade.position.x, dz = position.z - blade.position.z;
      const next = Math.sqrt(dx * dx + dz * dz);
      if (next > 10 || next >= distance) continue;
      distance = next;
      best = blade.id;
    }
    return best;
  }
  for (const position of positions) assert.equal(nearest(position, blades), nearest(position, getNearbyGrass(blades, position)));
  const full = [], indexed = [];
  for (let round = 0; round < 150; round++) {
    let start = performance.now();
    for (const position of positions) nearest(position, blades);
    full.push(performance.now() - start);
    start = performance.now();
    for (const position of positions) nearest(position, getNearbyGrass(blades, position));
    indexed.push(performance.now() - start);
  }
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  console.log(JSON.stringify({ grass: blades.length, positions: positions.length, rounds: full.length,
    fullMedianMs: median(full), indexedMedianMs: median(indexed) }));
} finally {
  await rm(directory, { recursive: true, force: true });
}
