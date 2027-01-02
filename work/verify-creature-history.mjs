import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const root = process.cwd();
const tmp = await mkdtemp('/private/tmp/hakoniwa-history-');
const bundle = await rolldown({ input: 'entry', platform: 'node', plugins: [{
  name: 'fixture', resolveId(id) { if (id === 'entry') return '\0entry'; },
  load(id) { if (id === '\0entry') return `
    export { createInitialWorld } from '${root}/src/simulation/createInitialWorld.ts';
    export { prepareCreatureHistory, collectCreatureHistory } from '${root}/src/simulation/creatureHistory.ts';
    export { updateCreatureLifeCycles } from '${root}/src/simulation/systems/lifeCycle.ts';`; },
}] });
await bundle.write({ file: `${tmp}/fixture.mjs`, format: 'esm' });
await bundle.close();
const { createInitialWorld, prepareCreatureHistory, collectCreatureHistory, updateCreatureLifeCycles } = await import(pathToFileURL(`${tmp}/fixture.mjs`));
const old = createInitialWorld();
old.creatures[0].parentIds = ['creature_700', 'creature_701'];
const prepared = prepareCreatureHistory(old);
assert.equal(prepared.world.nextCreatureNumber, 702);
assert.equal(prepared.records[0].birthTime, null);
assert.equal(prepared.records[0].parentIds, null);
assert.deepEqual(prepared.records[0].legacyParentIds, ['creature_700', 'creature_701']);
assert.equal(old.nextCreatureNumber, undefined, 'preparing does not mutate the old world');
const [mother, father] = prepared.world.creatures;
const parents = [
  { ...mother, sex: 'FEMALE', age: 800, partnerId: father.id, reproductionTimer: 0 },
  { ...father, sex: 'MALE', age: 800, partnerId: mother.id, position: mother.position.clone(), reproductionTimer: 0 },
];
const previousRandom = Math.random;
try {
  Math.random = () => 0;
  const first = updateCreatureLifeCycles(parents, [], [], 100, 0.1, false, 702);
  assert.equal(first.creatures.at(-1).id, 'creature_702');
  assert.equal(first.nextCreatureNumber, 703);
  const second = updateCreatureLifeCycles(parents, [], [], 100, 0.1, false, first.nextCreatureNumber);
  assert.equal(second.creatures.at(-1).id, 'creature_703', 'a departed child number is never reused');
  const child = first.creatures.at(-1);
  const before = { ...prepared.world, creatures: parents };
  const after = { ...before, creatures: first.creatures };
  const changes = collectCreatureHistory(before, after, [{ creature: father, causes: ['OLD_AGE', 'DEHYDRATION'] }]);
  assert.deepEqual(changes[0].record.parentIds, [mother.id, father.id]);
  assert.deepEqual(changes[1].causes, ['OLD_AGE', 'DEHYDRATION']);
  assert.equal(child.generation, 1);
} finally { Math.random = previousRandom; }
console.log('PASS: legacy baseline, unique next number, birth, parents and multiple death causes');
