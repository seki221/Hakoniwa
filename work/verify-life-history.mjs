import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const root = process.cwd();
const dir = await mkdtemp('/private/tmp/hakoniwa-life-history-');
const bundle = await rolldown({ input: 'src/lib/lifeHistory.ts', platform: 'node', plugins: [{
  name: 'test-client',
  load(id) {
    if (id === `${root}/src/lib/supabase.ts`) return `
      import { createClient } from '${root}/node_modules/@supabase/supabase-js/dist/index.mjs';
      export const supabase = createClient('https://test.supabase.co', 'sb_publishable_test', {
        auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: globalThis.lifeHistoryFetch }
      });`;
  },
}] });
await bundle.write({ file: `${dir}/test.mjs`, format: 'esm' });
await bundle.close();
const time = (tick) => ({ tick, day: 1, hour: 2, minute: 3, speed: 10, elapsedSeconds: tick });
const row = (id, birth, death) => ({ id, simulation_id: `creature_${id}`, name: `creature_${id}`,
  generation: 1, parent_simulation_ids: ['creature_0'], birth_time: birth && time(birth),
  death_time: death && time(death), death_causes: death ? ['OLD_AGE'] : null });
const rows = [row(1, 5, 10), row(2, 8, null), row(3, 6, null), row(4, null, null)];
let fail = false;
globalThis.lifeHistoryFetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  assert.equal(url.hostname, 'test.supabase.co');
  assert.equal(url.searchParams.get('world_id'), 'eq.36');
  if (fail) return new Response(JSON.stringify({ message: 'offline' }), { status: 500, headers: { 'content-type': 'application/json' } });
  const field = url.searchParams.has('birth_time') ? 'birth_time' : 'death_time';
  assert.equal(url.searchParams.get('order'), `${field}->tick.desc,id.desc`);
  const offset = Number(url.searchParams.get('offset') ?? 0);
  const limit = Number(url.searchParams.get('limit'));
  const data = rows.filter((item) => item[field]).sort((a, b) => b[field].tick - a[field].tick || b.id - a.id).slice(offset, offset + limit);
  return new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
};
const { loadLifeHistory } = await import(pathToFileURL(`${dir}/test.mjs`));
const first = await loadLifeHistory(36, 2);
assert.deepEqual(first.events.map(({ kind, time: t }) => [kind, t.tick]), [['DEATH', 10], ['BIRTH', 8]]);
assert.equal(first.more, true);
const all = await loadLifeHistory(36, 10);
assert.deepEqual(all.events.map(({ time: t }) => t.tick), [10, 8, 6, 5]);
assert.equal(all.more, false);
fail = true;
await assert.rejects(loadLifeHistory(36, 2));
console.log('PASS: saved life events, merge order, unknown birth, pagination and read failure');
