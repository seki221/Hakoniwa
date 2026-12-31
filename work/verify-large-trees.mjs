import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const directory = await mkdtemp(join(tmpdir(), 'large-trees-'));
try {
  const entry = join(directory, 'entry.mjs');
  const source = name => JSON.stringify(resolve('src/simulation/' + name + '.ts'));
  await writeFile(entry, `
    export { createPlantExperiment } from ${source('createInitialWorld')};
    export { stepWorld } from ${source('stepWorld')};
    export { updateWeather } from ${source('systems/Weather')};
    export { randomStream, withRandomSource } from ${source('random')};
    export { getTreeLifespan, getTreeSize, ORDINARY_TREE_LIFESPAN } from ${source('systems/treeGrowth')};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  const file = join(directory, 'model.mjs');
  await bundle.write({ file, format: 'esm' });
  await bundle.close();
  const { createPlantExperiment, stepWorld, updateWeather, randomStream, withRandomSource,
    getTreeLifespan, getTreeSize, ORDINARY_TREE_LIFESPAN } = await import(pathToFileURL(file));
  let world = withRandomSource(randomStream(97), createPlantExperiment);
  const weather = randomStream(98), actions = randomStream(99);
  const firstAppearance = new Map(), observations = new Map();
  let ordinaryFound = false, longFound = false;
  for (let minute = 1; minute <= 20 * 1440; minute++) {
    const sky = withRandomSource(weather, () => updateWeather(world.weather, 1));
    world = withRandomSource(actions, () => stepWorld(world, 0.1, sky, 'recall')).world;
    for (const tree of world.trees) {
      assert.equal(getTreeLifespan(tree), getTreeLifespan(JSON.parse(JSON.stringify(tree))));
      if (getTreeLifespan(tree) === ORDINARY_TREE_LIFESPAN) ordinaryFound = true;
      else longFound = true;
      if (getTreeSize(tree).crown <= 1.3) continue;
      if (!firstAppearance.has(tree.id)) firstAppearance.set(tree.id, minute);
      const radius = 2 * getTreeSize(tree).crown;
      const record = observations.get(tree.id) ?? { nearMinutes: 0, rainMinutes: 0, states: {} };
      for (const creature of world.creatures) {
        if (Math.hypot(creature.position.x - tree.x, creature.position.z - tree.z) > radius) continue;
        record.nearMinutes++;
        if (sky.condition === 'RAIN') record.rainMinutes++;
        record.states[creature.state] = (record.states[creature.state] ?? 0) + 1;
      }
      observations.set(tree.id, record);
    }
  }
  assert(ordinaryFound && longFound && firstAppearance.size > 0);
  console.log(JSON.stringify({ seed: 97, mode: 'recall', days: 20,
    trees: [...firstAppearance].map(([id, minute]) => ({ id, firstDay: minute / 1440, ...observations.get(id) })) }, null, 2));
} finally {
  await rm(directory, { recursive: true, force: true });
}
