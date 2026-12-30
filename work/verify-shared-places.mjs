import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const dir = await mkdtemp(join(tmpdir(), 'shared-places-'));
try {
  const entry = join(dir, 'entry.mjs');
  const source = name => JSON.stringify(resolve('src/simulation/' + name + '.ts'));
  await writeFile(entry, `
    export * from ${source('systems/sharedExperience')};
    export { updateWanderingCreature } from ${source('systems/movement')};
    export { createPlantReplay } from ${source('plantReplay')};
    export { stepWorld } from ${source('stepWorld')};
    export { withRandomSource } from ${source('random')};
  `);
  const bundle = await rolldown({ input: entry, platform: 'node' });
  const file = join(dir, 'runner.mjs');
  await bundle.write({ file, format: 'esm' });
  await bundle.close();
  const { rememberSharedTime, recallSharedPlace, updateWanderingCreature, createPlantReplay,
    stepWorld, withRandomSource } = await import(pathToFileURL(file));
  const replay = createPlantReplay(42);
  const base = replay.initial;
  const [a, b] = base.creatures;
  const c = { ...a, partnerId: b.id, age: 900, hunger: 80, thirst: 12, stamina: 90,
    wanderTimer: 0, wanderDirection: a.position.clone().set(0, 0, 1) };
  const fed = { ...c, hunger: 100 };
  assert.equal(rememberSharedTime(c, fed, 902, false), undefined);
  const partial = rememberSharedTime(c, fed, 901, true);
  assert.equal(partial.places.length, 0);
  assert.equal(rememberSharedTime(c, { ...c, sharedExperience: partial }, 902, false).sample, undefined);
  const memory = rememberSharedTime(c, fed, 902, true);
  assert.equal(memory.places[0].food, 20);
  assert.equal(memory.companionId, b.id);
  const away = { ...fed, age: 903, position: c.position.clone(), sharedExperience: memory };
  away.position.x -= 10;
  assert.equal(recallSharedPlace(away), undefined);
  away.sharedExperience = rememberSharedTime(away, away, 904, false);
  assert.equal(memory.places[0].left, undefined);
  const recall = recallSharedPlace(away);
  assert.equal(recall.place.x, c.position.x);
  assert.equal(recallSharedPlace({ ...away, partnerId: 'other' }), undefined);
  assert.equal(recallSharedPlace({ ...away, age: 1400 }), undefined);
  const back = rememberSharedTime(away, { ...away, position: c.position }, 905, false);
  assert.equal(back.places[0].returnedAt, 905);
  assert.equal(recallSharedPlace({ ...away, sharedExperience: back }), undefined);
  const noGain = { ...away, sharedExperience: { ...memory, places: [{ ...recall.place, food: -1 }] } };
  assert.equal(recallSharedPlace(noGain), undefined);

  // Partner on opposite sides, outside sensory range. Same draws and same decision.
  const walk = (animal, dx, enabled) => withRandomSource(() => 0.75, () =>
    updateWanderingCreature(animal, [{ ...b, position: animal.position.clone().setX(animal.position.x + dx) }],
      [], [], 100, 0.1, undefined, enabled));
  const left = walk(away, -25, true);
  assert.deepEqual(left.wanderDirection, walk(away, 25, true).wanderDirection);
  assert(left.wanderDirection.x > walk(noGain, -25, true).wanderDirection.x);
  assert.deepEqual(walk(noGain, -25, true).wanderDirection, walk(away, -25, false).wanderDirection);
  const partner = { ...b, partnerId: away.id, position: b.position.clone().setX(away.position.x + 15) };
  const trial = { ...base, creatures: [away, partner], plantFoods: [], grassBlades: [] };
  const run = world => withRandomSource(() => 0.75, () => stepWorld(world, 0.1).world.creatures[0]);
  assert(run(trial).sharedExperience.lastRecall);
  assert.equal(run({ ...trial, plantEcology: undefined }).sharedExperience.lastRecall, undefined);
  for (const need of [{ thirst: 70 }, { hunger: 15 }, { stamina: 0 }]) {
    assert.equal(run({ ...trial, creatures: [{ ...away, ...need }, partner] }).sharedExperience.lastRecall, undefined);
  }
  assert.equal(run({ ...trial, creatures: [away, { ...partner, lifeExpectancy: 0 }] }).sharedExperience, undefined);
  console.log('PASS: individual outcomes, discontinuity, departure, return, expiry, partner change, needs and legacy mode.');
} finally {
  await rm(dir, { recursive: true, force: true });
}
