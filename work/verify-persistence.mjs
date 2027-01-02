import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const root = process.cwd();
const temporary = await mkdtemp('/private/tmp/hakoniwa-persistence-');
const bundle = await rolldown({
  input: 'test-entry', platform: 'node',
  plugins: [{
    name: 'persistence-fixture',
    resolveId(id) { if (id === 'test-entry') return '\0test-entry'; },
    load(id) {
      if (id === '\0test-entry') return `
        export { saveWorld, saveWorldWithHistory, loadOrCreateWorld } from '${root}/src/lib/worldPersistence.ts';
        export { createInitialWorld } from '${root}/src/simulation/createInitialWorld.ts';
        export { stepWorld } from '${root}/src/simulation/stepWorld.ts';
        export { ensureAnonymousSession } from '${root}/src/lib/auth.ts';
        export { supabase as testClient } from '${root}/src/lib/supabase.ts';
        export { formatError, WorldSaveConflict } from '${root}/src/lib/errors.ts';`;
      if (id === `${root}/src/lib/supabase.ts`) return `
        import { createClient } from '${root}/node_modules/@supabase/supabase-js/dist/index.mjs';
        export const supabaseConfigurationError = null;
        export const supabase = createClient('https://test.supabase.co', 'sb_publishable_test', {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { fetch: globalThis.persistenceTestFetch }
        });`;
    },
  }],
});

const calls = [];
let snapshots = [];
let sequence = 0;
let failInsert = false;
let signups = 0;
let historyEnabled = false;
const response = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' },
});

globalThis.persistenceTestFetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const table = url.pathname.split('/').at(-1);
  calls.push({ table, method: request.method, query: url.search, prefer: request.headers.get('prefer') });
  if (table === 'signup') {
    signups += 1;
    const user = { id: '00000000-0000-4000-8000-000000000007', aud: 'authenticated', role: 'authenticated', is_anonymous: true };
    const token = [Buffer.from('{}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'test'].join('.');
    return response({ access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'test', user });
  }
  if (table === 'logout') return new Response(null, { status: 204 });
  if (table === 'worlds') return response([{ id: 7, history_enabled: historyEnabled }]);
  if (table === 'begin_creature_history') {
    const input = await request.json();
    const snapshot = snapshots.find((entry) => entry.tick === input.p_tick);
    assert.ok(snapshot, 'migration uses an existing snapshot');
    snapshot.state = { ...snapshot.state, nextCreatureNumber: input.p_next_number };
    historyEnabled = true;
    return response(snapshot.state);
  }
  if (table === 'save_world_history') {
    if (failInsert) return response({ code: '42501', message: 'permission denied' }, 403);
    const input = await request.json();
    const latest = [...snapshots].sort((a, b) => b.tick - a.tick)[0];
    if (latest?.tick === input.p_state.time.tick && JSON.stringify(latest.state) === JSON.stringify(input.p_state)
      && JSON.stringify(latest.history_changes) === JSON.stringify(input.p_changes)) return response(null);
    if (!latest || latest.tick !== input.p_expected_tick) return response({ code: 'P0001', message: 'HISTORY_CONFLICT' }, 400);
    snapshots.push({ id: ++sequence, tick: input.p_state.time.tick, state: input.p_state, history_changes: input.p_changes });
    return response(null);
  }
  assert.equal(table, 'world_snapshots');
  if (request.method === 'POST') {
    if (failInsert) return response({ code: '42501', message: 'permission denied' }, 403);
    const row = await request.json();
    assert.equal(url.searchParams.get('on_conflict'), 'world_id,tick');
    assert.match(request.headers.get('prefer'), /resolution=ignore-duplicates/);
    if (snapshots.some((entry) => entry.tick === row.tick)) return response([]);
    const saved = { ...row, id: ++sequence };
    snapshots.push(saved);
    return response([{ id: saved.id }]);
  }
  if (request.method === 'DELETE') {
    assert.equal(url.searchParams.get('world_id'), 'eq.7');
    const ids = url.searchParams.get('id').match(/\d+/g).map(Number);
    snapshots = snapshots.filter((entry) => !ids.includes(entry.id));
    return response([]);
  }
  let rows = [...snapshots].sort((a, b) => b.tick - a.tick);
  const tick = url.searchParams.get('tick');
  if (tick) rows = rows.filter((row) => row.tick === Number(tick.slice(3)));
  const limit = Number(url.searchParams.get('limit') || rows.length);
  return response(rows.slice(0, limit));
};

await bundle.write({ file: `${temporary}/test.mjs`, format: 'esm' });
await bundle.close();
const { saveWorld, saveWorldWithHistory, loadOrCreateWorld, createInitialWorld, stepWorld, formatError, WorldSaveConflict, ensureAnonymousSession, testClient } = await import(pathToFileURL(`${temporary}/test.mjs`));
await Promise.all([ensureAnonymousSession(), ensureAnonymousSession()]);
assert.equal(signups, 1, 'parallel startup creates at most one anonymous session');
await ensureAnonymousSession();
assert.equal(signups, 1, 'existing session is reused');
await testClient.auth.signOut();
await ensureAnonymousSession();
assert.equal(signups, 2, 'a resolved user is not cached after logout');
const world = createInitialWorld();
assert.deepEqual(world.populationTotals, { births: 0, deaths: 0, startedDay: 0 });
const [female, male, dying] = world.creatures;
const populationFixture = {
  ...world,
  creatures: [
    { ...female, age: 800, partnerId: male.id, reproductionTimer: 0 },
    { ...male, age: 800, partnerId: female.id, position: female.position.clone(), reproductionTimer: 0 },
    { ...dying, age: dying.lifeExpectancy },
  ],
};
const originalRandom = Math.random;
try {
  Math.random = () => 0.1;
  const { world: next, deaths } = stepWorld(populationFixture, 0.1);
  assert.equal(next.creatures.length, 3, 'one birth and one death can leave the population unchanged');
  assert.equal(deaths.length, 1);
  assert.deepEqual(next.populationTotals, { births: 1, deaths: 1, startedDay: 0 });
  assert.equal(next.creatures.filter((creature) => creature.generation === 1).length, 1);
  world.populationTotals = next.populationTotals;
} finally {
  Math.random = originalRandom;
}
world.weather = { ...world.weather, condition: 'SNOW', temperature: -2, precipitation: 0.6 };
world.creatures[0].knownWaterSources = [{ sourceId: world.waterSources[0].id, learnedBy: 'SHARED' }];
world.creatures[0].familiarWaterSourceId = world.waterSources[0].id;
world.creatures[0].mealTimeRemaining = 0.5;
world.creatures[1].rainShelter = { treeId: world.trees[0].id, slot: 2 };
world.creatures[1].state = 'HEADING_TO_SHELTER';
world.creatures[0].cargo = 'WOOD';
world.growthSeconds = 280;
world.restAreas.push({ id: 'camp_0', x: 0, z: 0, roof: { x: 2, z: 0 },
  stock: { FOOD: 2, STONE: 0, WOOD: 0, BRANCH: 1 } });
world.time.tick = 10;
await saveWorld(7, world);
await saveWorld(7, world);
assert.equal(snapshots.length, 1, 'identical retry must not create another snapshot');
const changed = { ...world, weather: { ...world.weather, temperature: 99 } };
await assert.rejects(saveWorld(7, changed), WorldSaveConflict, 'same tick with different state must not overwrite');
assert.notEqual(snapshots[0].state.weather.temperature, 99);
await assert.rejects(saveWorld(7, { ...world, time: { ...world.time, tick: 9 } }), WorldSaveConflict);
for (let tick = 11; tick <= 17; tick++) await saveWorld(7, { ...world, time: { ...world.time, tick } });
assert.equal(snapshots.length, 5, 'retention keeps five highest ticks');
assert.deepEqual(snapshots.map((row) => row.tick), [13, 14, 15, 16, 17]);
const loaded = await loadOrCreateWorld({ id: 'test-user' }, () => { throw Error('must not reinitialize'); });
assert.equal(loaded.world.time.tick, 17);
assert.equal(loaded.world.creatures[0].cargo, 'WOOD');
assert.equal(loaded.world.growthSeconds, 280);
assert.deepEqual(loaded.world.resources, world.resources);
assert.deepEqual(loaded.world.weather, world.weather, 'snow weather survives save and reload');
assert.deepEqual(loaded.world.populationTotals, world.populationTotals, 'birth and death totals survive a reload');
assert.equal(loaded.world.creatures[0].reproductionTimer, world.creatures[0].reproductionTimer, 'reproduction countdown survives a reload');
assert.equal(loaded.world.creatures[0].age, world.creatures[0].age);
assert.equal(loaded.world.fieldLimit, world.fieldLimit, 'new worlds retain their field bounds');
assert.deepEqual(loaded.world.trees, world.trees, 'trees survive save and reload');
assert.deepEqual(loaded.world.creatures[1].rainShelter, world.creatures[1].rainShelter);
assert.equal(loaded.world.creatures[1].state, 'HEADING_TO_SHELTER');
assert.deepEqual(loaded.world.restAreas, world.restAreas, 'rest areas survive save and reload');
assert.deepEqual(loaded.world.creatures[0].knownWaterSources, world.creatures[0].knownWaterSources);
assert.equal(loaded.world.creatures[0].familiarWaterSourceId, world.creatures[0].familiarWaterSourceId);
assert.equal(loaded.world.creatures[0].mealTimeRemaining, 0.5);
assert.equal(typeof loaded.world.creatures[0].position.distanceTo, 'function', 'vectors survive round-trip');
const legacySnapshot = snapshots.find((snapshot) => snapshot.tick === 17).state;
delete legacySnapshot.nextCreatureNumber;
historyEnabled = false;
delete legacySnapshot.fieldLimit;
delete legacySnapshot.restAreas;
delete legacySnapshot.resources;
delete legacySnapshot.growthSeconds;
delete legacySnapshot.soilMoisture;
delete legacySnapshot.trees;
delete legacySnapshot.populationTotals;
legacySnapshot.time = { ...legacySnapshot.time, day: 4, elapsedSeconds: 4 * 24 * 60 / legacySnapshot.time.speed };
for (const creature of legacySnapshot.creatures) {
  delete creature.traits;
  delete creature.cargo;
  delete creature.knownWaterSources;
  delete creature.familiarWaterSourceId;
  delete creature.mealTimeRemaining;
  delete creature.rainShelter;
}
legacySnapshot.creatures[1].state = 'WANDERING';
const legacy = await loadOrCreateWorld({ id: 'test-user' }, () => { throw Error('must not reinitialize'); });
assert.equal(legacy.world.fieldLimit, undefined, 'old snapshots load without field bounds');
assert.equal(legacy.world.restAreas, undefined, 'old snapshots load without rest areas');
assert.equal(legacy.world.creatures[0].knownWaterSources, undefined, 'old snapshots load without water knowledge');
assert.equal(legacy.world.time.tick, 17);
assert.equal(legacy.world.populationTotals, undefined, 'old saves have no preceding totals');
assert.deepEqual(stepWorld({ ...legacy.world, creatures: [] }, 0.1).world.populationTotals,
  { births: 0, deaths: 0, startedDay: 4 }, 'legacy totals start at the saved day');
for (const populationTotals of [null, { births: -1, deaths: 0, startedDay: 4 }, { births: 0, deaths: 0, startedDay: 5 }]) {
  snapshots = [{ id: 90, tick: 18, state: { ...legacySnapshot, populationTotals } }];
  await assert.rejects(loadOrCreateWorld({ id: 'test-user' }, createInitialWorld), /形式が不正/);
}
for (const tampering of [{ mealTimeRemaining: 3600 }, { mealTimeRemaining: -1 }, { familiarWaterSourceId: {} }]) {
  const invalidState = structuredClone(legacySnapshot);
  Object.assign(invalidState.creatures[0], tampering);
  snapshots = [{ id: 90, tick: 18, state: invalidState }];
  const beforeLoad = calls.length;
  await assert.rejects(loadOrCreateWorld({ id: 'test-user' }, () => { throw Error('must not reinitialize'); }), /形式が不正/);
  assert.ok(calls.slice(beforeLoad).every(({ method }) => method === 'GET'), 'invalid fields do not trigger writes');
}
const invalidRestAreas = [
  [{ id: 'rest_area_0', x: 100, z: 0 }],
  [{ id: 'rest_area_0', x: 0, z: 0 }, { id: 'rest_area_0', x: 9, z: 0 }],
  Array.from({ length: 5 }, (_, index) => ({ id: `rest_area_${index}`, x: 0, z: 0 })),
];
for (const restAreas of invalidRestAreas) {
  snapshots = [{ id: 90, tick: 18, state: { ...legacySnapshot, restAreas } }];
  const beforeLoad = calls.length;
  await assert.rejects(loadOrCreateWorld({ id: 'test-user' }, () => { throw Error('must not reinitialize'); }), /形式が不正/);
  assert.ok(calls.slice(beforeLoad).every(({ method }) => method === 'GET'), 'invalid rest areas do not trigger writes');
}
snapshots = [{ id: 90, tick: 18, state: { creatures: [] } }];
await assert.rejects(loadOrCreateWorld({ id: 'test-user' }, createInitialWorld), /形式が不正/);
assert.equal(snapshots.length, 1, 'invalid save is preserved');
snapshots = [];
failInsert = true;
const before = calls.length;
await assert.rejects(saveWorld(7, world), (error) => error.code === '42501');
assert.equal(calls.slice(before).some((call) => call.method === 'PATCH'), false, 'summary is not updated when snapshot fails');
assert.match(formatError({ code: '23505', message: 'duplicate key' }), /duplicate key.*23505/);
failInsert = false;
const historyWorld = { ...world, nextCreatureNumber: 100, time: { ...world.time, tick: 20 } };
snapshots = [{ id: 200, tick: 19, state: { ...historyWorld, time: { ...historyWorld.time, tick: 19 } } }];
const changes = [{ kind: 'death', simulationId: 'creature_0', time: historyWorld.time, causes: ['OLD_AGE'] }];
await saveWorldWithHistory(7, 19, historyWorld, changes);
await saveWorldWithHistory(7, 19, historyWorld, changes);
assert.equal(snapshots.length, 2, 'a retried history transaction is not duplicated');
await assert.rejects(saveWorldWithHistory(7, 19, { ...historyWorld, weather: { ...historyWorld.weather, temperature: 99 } }, changes), WorldSaveConflict);
failInsert = true;
await assert.rejects(saveWorldWithHistory(7, 20, { ...historyWorld, time: { ...historyWorld.time, tick: 21 } }, []), (error) => error.code === '42501');
console.log(JSON.stringify({ result: 'PASS', checks: ['parallel auth', 'existing session reuse', 'logout clears cached user', 'exact retry', 'different-state conflict', 'stale writer', 'five-snapshot retention', 'read round-trip', 'new and legacy field bounds and rest areas', 'invalid-save protection', 'failure ordering', 'structured errors'] }));
