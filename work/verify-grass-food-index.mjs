import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const directory = await mkdtemp(join(tmpdir(), 'grass-index-'));
try {
  const entry = join(directory, 'entry.mjs');
  const output = join(directory, 'model.mjs');
  await writeFile(entry, `export { getNearbyGrass } from ${JSON.stringify(resolve('src/simulation/systems/grassFoodIndex.ts'))};`);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  await bundle.write({ file: output, format: 'esm' });
  await bundle.close();
  const { getNearbyGrass } = await import(pathToFileURL(output));
  const blades = [];
  for (let x = -40; x <= 40; x += 5) {
    for (let z = -40; z <= 40; z += 5) blades.push({ id: `${x},${z}`, position: { x, z } });
  }
  const positions = [
    { x: 0, z: 0 }, { x: -10, z: -10 }, { x: 9.999, z: -0.001 },
    { x: 30, z: 30 }, { x: -40, z: 40 }, { x: 50, z: 0 },
  ];
  for (const position of positions) {
    const inSight = blade => Math.hypot(blade.position.x - position.x, blade.position.z - position.z) <= 10;
    assert.deepEqual(getNearbyGrass(blades, position).filter(inSight), blades.filter(inSight));
    const remaining = blades.filter((_, index) => index % 3 !== 0);
    assert.deepEqual(getNearbyGrass(remaining, position).filter(inSight), remaining.filter(inSight));
  }
  console.log('Grass index matches full scan at negative coordinates, boundaries and after removal');
} finally {
  await rm(directory, { recursive: true, force: true });
}
