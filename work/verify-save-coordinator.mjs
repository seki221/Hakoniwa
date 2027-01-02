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

let pauseWorld = { tick: 0 };
let pauseState = [];
let pauseSaves = [];
let resolveFirstPause;
let rejectSecondPause;
let resolveRetryPause;
const pauseController = createSaveCoordinator({
  current: () => pauseWorld,
  version: (world) => world.tick,
  snapshot: (world) => structuredClone(world),
  changed: (phase) => pauseState.push(phase),
  save: (world) => {
    pauseSaves.push(world.tick);
    if (pauseSaves.length === 1) return new Promise((resolve) => { resolveFirstPause = resolve; });
    if (pauseSaves.length === 2) return new Promise((_, reject) => { rejectSecondPause = reject; });
    return new Promise((resolve) => { resolveRetryPause = resolve; });
  },
});
pauseController.pauseAndSave();
assert.equal(pauseController.isPaused(), true);
assert.equal(pauseState.at(-1), 'paused-saved', 'already saved world pauses without another request');
assert.deepEqual(pauseSaves, []);
assert.equal(pauseController.hasUnsavedChanges(), false);
assert.equal(pauseController.resume(), true);
pauseWorld = { tick: 1 };
pauseController.request();
pauseWorld = { tick: 2 };
pauseController.pauseAndSave();
assert.equal(pauseController.isPaused(), true, 'pause takes effect before the pending request finishes');
assert.equal(pauseState.at(-1), 'pausing');
assert.equal(pauseController.resume(), false);
resolveFirstPause();
await turn();
assert.deepEqual(pauseSaves, [1, 2], 'after in-flight save, the paused state is saved');
rejectSecondPause(new Error('offline'));
await turn();
assert.equal(pauseState.at(-1), 'failed');
assert.equal(pauseController.isPaused(), true);
assert.equal(pauseController.hasUnsavedChanges(), true);
pauseController.retry();
assert.deepEqual(pauseSaves, [1, 2, 2], 'failed pause save is retried unchanged');
resolveRetryPause();
await turn();
assert.equal(pauseState.at(-1), 'paused-saved');
assert.equal(pauseController.hasUnsavedChanges(), false);
assert.equal(pauseController.isPaused(), true, 'successful retry does not automatically resume');
assert.equal(pauseController.resume(), true);
console.log('PASS: pause while saving, catch up, failure, retry and manual resume');

let marker = false;
let markerError = false;
const markerPhases = [];
let markerWorld = { tick: 1 };
const persistent = createSaveCoordinator({
  current: () => markerWorld,
  version: (world) => world.tick,
  snapshot: (world) => structuredClone(world),
  save: async () => {},
  changed: (phase) => markerPhases.push(phase),
  persistPause: (value) => { if (markerError) throw Error('storage unavailable'); marker = value; },
});
persistent.pauseAndSave();
assert.equal(marker, true, 'an already-saved pause is retained');
assert.equal(markerPhases.at(-1), 'paused-saved');
const restored = createSaveCoordinator({
  current: () => markerWorld, version: (world) => world.tick, snapshot: structuredClone,
  save: async () => {}, changed: () => {}, initialPaused: marker,
  persistPause: (value) => { marker = value; },
});
assert.equal(restored.isPaused(), true, 'reload starts paused');
assert.equal(restored.resume(), true);
assert.equal(marker, false, 'manual resume clears the retained pause');
markerError = true;
assert.equal(persistent.resume(), false, 'storage failure never resumes silently');
assert.equal(persistent.isPaused(), true);
assert.equal(markerPhases.at(-1), 'failed');
assert.equal(persistent.hasUnsavedChanges(), true, 'unretained pause warns before navigation');
markerError = false;
persistent.retry();
assert.equal(markerPhases.at(-1), 'paused-saved');
assert.equal(persistent.resume(), true);
assert.equal(marker, false);
markerWorld = { tick: 2 };
markerError = true;
persistent.pauseAndSave();
await turn();
assert.equal(markerPhases.at(-1), 'failed', 'storage error after world save is visible');
assert.equal(persistent.isPaused(), true);
markerError = false;
persistent.retry();
assert.equal(markerPhases.at(-1), 'paused-saved', 'retry can finish retaining an already-saved pause');
console.log('PASS: reload pause marker, manual resume and storage failure recovery');
