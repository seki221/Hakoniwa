import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const tmp = await mkdtemp('/private/tmp/hakoniwa-save-');
const bundle = await rolldown({ input: 'src/lib/saveCoordinator.ts', platform: 'node' });
await bundle.write({ file: `${tmp}/coordinator.mjs`, format: 'esm' });
await bundle.close();
const { createSaveCoordinator } = await import(pathToFileURL(`${tmp}/coordinator.mjs`));
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));
let current = { tick: 0, value: 'initial' };
const calls = [];
const phases = [];
let rejectFirst;
let resolveNext;
let count = 0;
const controller = createSaveCoordinator({
  current: () => current,
  version: (world) => world.tick,
  snapshot: (world) => structuredClone(world),
  changed: (phase) => phases.push(phase),
  save: (world) => {
    calls.push(world);
    count++;
    if (count === 1) return new Promise((_, reject) => { rejectFirst = reject; });
    if (count === 2) return new Promise((resolve) => { resolveNext = resolve; });
    return Promise.resolve();
  },
});
current = { tick: 1, value: 'birth' };
controller.request();
current = { tick: 2, value: 'death' };
controller.request();
rejectFirst(new Error('offline'));
await turn();
assert.equal(controller.isPaused(), true);
assert.equal(phases.at(-1), 'failed');
assert.equal(controller.resume(), false);
controller.retry();
assert.deepEqual(calls[1], calls[0], 'retry sends exactly the failed request');
resolveNext();
await turn();
assert.equal(calls[2].tick, 2, 'retry also saves changes made in flight');
assert.equal(phases.at(-1), 'paused-saved');
assert.equal(controller.isPaused(), true);
assert.equal(controller.resume(), true);
assert.equal(controller.isPaused(), false);
assert.equal(phases.at(-1), 'saved');
console.log('PASS: failure, exact retry, in-flight changes, manual resume');


let scene = { tick: 10, events: [] };
let journal = [];
let finishFirst;
const batches = [];
const journalCoordinator = createSaveCoordinator({
  current: () => ({ world: scene, events: journal }),
  version: ({ world }) => world.tick,
  snapshot: (value) => structuredClone(value),
  changed: () => {},
  save: async (value) => {
    batches.push(value);
    if (batches.length === 1) await new Promise((resolve) => { finishFirst = resolve; });
    journal.splice(0, value.events.length);
  },
});
scene = { tick: 11 }; journal.push({ kind: 'birth', id: 'a' }); journalCoordinator.request();
scene = { tick: 12 }; journal.push({ kind: 'death', id: 'a' }); journalCoordinator.request();
finishFirst();
await turn();
assert.deepEqual(batches.map((batch) => batch.events.map((event) => event.kind)), [['birth'], ['death']], 'events created during a save are flushed once in order');
assert.deepEqual(journal, []);
console.log('PASS: in-flight birth and death batches');
