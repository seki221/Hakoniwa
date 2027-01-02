// Run with PLAYWRIGHT_MODULE_PATH pointing at Playwright if it is not installed locally.
// Supabase and remote textures are intercepted: this test never writes to the real DB.
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';
import { PerspectiveCamera, Vector3 } from 'three';

const root = process.cwd();
const artifacts = await mkdtemp('/private/tmp/hakoniwa-observation-');
const bundle = await rolldown({
  input: 'observation-test', platform: 'node',
  plugins: [{
    name: 'observation-test',
    resolveId(id) { if (id === 'observation-test') return '\0observation-test'; },
    load(id) {
      if (id === '\0observation-test') return `
        export { createInitialWorld } from '${root}/src/simulation/createInitialWorld.ts';
        export { createWorldObserver, describeCreatureBehavior } from '${root}/src/simulation/observation.ts';
        export { getTerrainHeightAtPosition } from '${root}/src/simulation/systems/environment.ts';
      `;
    },
  }],
});
await bundle.write({ file: `${artifacts}/model.mjs`, format: 'esm' });
await bundle.close();
const { createInitialWorld, createWorldObserver, describeCreatureBehavior, getTerrainHeightAtPosition } =
  await import(pathToFileURL(`${artifacts}/model.mjs`));

const initial = createInitialWorld();
const observer = createWorldObserver(initial);
assert.equal(observer.getSnapshot().events.length, 0, 'initial population is not a birth event');
const first = initial.creatures[0];
const originalKey = observer.getKey(first.id);
const nextWorld = (creatures, elapsedSeconds) => ({ ...initial, creatures, time: { ...initial.time, elapsedSeconds } });
let notifications = 0;
const unsubscribe = observer.subscribe(() => { notifications += 1; });
observer.record(nextWorld(initial.creatures, 0.1));
assert.equal(notifications, 0, 'DOM snapshots are throttled');
observer.record(nextWorld(initial.creatures.slice(1), 0.11));
assert.equal(observer.getSnapshot().events[0].kind, 'DEATH', 'death event publishes immediately');
observer.record(nextWorld([...initial.creatures.slice(1), { ...first, generation: 1, parentIds: [initial.creatures[1].id] }], 0.12));
assert.notEqual(observer.getKey(first.id), originalKey, 'reused simulation ID gets a distinct observation identity');
assert.equal(observer.getSnapshot().events[0].kind, 'BIRTH');
assert.equal(observer.getSnapshot().events[0].parentKeys[0], observer.getKey(initial.creatures[1].id));
for (let i = 0; i < 60; i += 1) {
  observer.record(nextWorld(initial.creatures.slice(1), i + 1));
  observer.record(nextWorld(initial.creatures, i + 1.1));
}
assert.equal(observer.getSnapshot().events.length, 100, 'history stays bounded');
unsubscribe();
assert.match(describeCreatureBehavior({ ...first, state: 'RESTING', thirst: 20, targetWaterSourceId: 'pond' }), /同じ水場へ/);
assert.match(describeCreatureBehavior({ ...first, state: 'EATING', hunger: 100 }), /その場に留まって/);
assert.match(describeCreatureBehavior({ ...first, state: 'WANDERING', thirst: 0, hunger: 100, wanderDirection: new first.position.constructor() }), /立ち止まり/);

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  // A reproducible visual fixture, including one death, loaded through the real read path.
  const fixture = createInitialWorld();
  delete fixture.trees;
  delete fixture.fieldLimit; // Use the original close-up camera for the hover fixture.
  delete fixture.restAreas; // The default world's areas do not fit the legacy field.
  fixture.waterBasins = [];
  fixture.waterSources = [];
  fixture.creatures = fixture.creatures.map((creature, index) => {
    const x = index ? 5 + (index % 5) * 2 : 0;
    const z = index ? -8 + Math.floor(index / 5) * 2 : 0;
    return { ...creature, position: new creature.position.constructor(x, getTerrainHeightAtPosition(x, z, []) + 0.62, z),
      velocity: new creature.velocity.constructor(), wanderDirection: new creature.wanderDirection.constructor(),
      hunger: 100, thirst: 0, wanderTimer: 9999, reproductionTimer: 9999, age: index === 19 ? creature.lifeExpectancy - 0.6 : creature.age };
  });
  const stored = JSON.parse(JSON.stringify(fixture));
  let savedSnapshots = [{ id: 1, tick: stored.time.tick, state: stored }];
  let failSave = false;
  let historyEnabled = false;
  const historyRequests = [];
  const loadedTicks = [];
  const loadedStates = [];
  let holdNextSave = false;
  let releaseHeldSave;
  let signalHeldSave;
  const heldSaveStarted = new Promise((resolve) => { signalHeldSave = resolve; });
  await page.addInitScript(() => {
    const interval = window.setInterval.bind(window);
    window.setInterval = (handler, timeout, ...args) => timeout === 30_000
      ? interval(() => { if (!window.blockHakoniwaTestAutoSave) handler(...args); }, 1_000)
      : interval(handler, timeout, ...args);
  });
  // A fresh page normally advances immediately. Freeze animation frames only
  // in this mocked test so the loaded individual can be inspected before a step.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('hakoniwa-test-freeze-frames') !== '1') return;
    const realRequest = window.requestAnimationFrame.bind(window);
    const realCancel = window.cancelAnimationFrame.bind(window);
    const queued = new Map();
    let nextId = -1;
    let frozen = true;
    window.requestAnimationFrame = (callback) => {
      if (!frozen) return realRequest(callback);
      const id = nextId--;
      queued.set(id, callback);
      return id;
    };
    window.cancelAnimationFrame = (id) => { if (id < 0) queued.delete(id); else realCancel(id); };
    window.releaseHakoniwaTestFrames = () => {
      frozen = false;
      sessionStorage.removeItem('hakoniwa-test-freeze-frames');
      for (const callback of queued.values()) realRequest(callback);
      queued.clear();
    };
  });
  const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', is_anonymous: true };
  const jwt = [Buffer.from('{}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url'), 'test'].join('.');
  const requests = [];
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname.endsWith('.supabase.co')) {
      requests.push({ method: request.method(), path: url.pathname });
      let result = null;
      if (url.pathname === '/auth/v1/signup') result = { access_token: jwt, token_type: 'bearer', expires_in: 3600, refresh_token: 'test-refresh', user };
      else if (url.pathname === '/rest/v1/worlds') result = { id: 1, history_enabled: historyEnabled };
      else if (url.pathname === '/rest/v1/rpc/begin_creature_history') {
        const input = request.postDataJSON();
        savedSnapshots[0].state = { ...savedSnapshots[0].state, nextCreatureNumber: input.p_next_number };
        historyEnabled = true;
        result = savedSnapshots[0].state;
      }
      else if (url.pathname === '/rest/v1/rpc/save_world_history') {
        const input = request.postDataJSON();
        historyRequests.push({ input, failed: failSave });
        if (failSave) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: '保存権限の検証用エラー' }) });
        if (holdNextSave) {
          holdNextSave = false;
          await new Promise((resolve) => { releaseHeldSave = resolve; signalHeldSave(); });
        }
        savedSnapshots.push({ id: input.p_state.time.tick + 10, tick: input.p_state.time.tick, state: input.p_state });
        result = null;
      }
      else if (url.pathname === '/rest/v1/world_snapshots') {
        if (request.method() === 'POST') {
          if (failSave) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: '保存権限の検証用エラー' }) });
          const row = request.postDataJSON();
          if (savedSnapshots.some((entry) => entry.tick === row.tick)) result = [];
          else {
            const entry = { id: row.tick + 10, tick: row.tick, state: row.state };
            savedSnapshots.push(entry);
            result = { id: entry.id };
          }
        } else if (request.method() === 'DELETE') {
          const ids = url.searchParams.get('id').match(/\d+/g).map(Number);
          savedSnapshots = savedSnapshots.filter((entry) => !ids.includes(entry.id));
          result = [];
        } else {
          const tick = url.searchParams.get('tick');
          const rows = savedSnapshots.filter((entry) => !tick || entry.tick === Number(tick.slice(3))).sort((a, b) => b.tick - a.tick);
          const select = url.searchParams.get('select');
          if (select === 'state' && rows[0]) {
            loadedTicks.push(rows[0].tick);
            loadedStates.push(structuredClone(rows[0].state));
          }
          result = select === 'id' ? rows.map(({ id }) => ({ id })) : select === 'tick' ? rows.slice(0, 1).map(({ tick }) => ({ tick })) : rows.slice(0, 1).map(({ state }) => ({ state }));
        }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
    }
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      if (url.pathname.endsWith('.png')) return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64') });
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(process.env.BASE_URL || 'http://127.0.0.1:5173/');
  await page.locator('.observation-hud').waitFor();
  await page.locator('.observation-hud').getByText('死亡 1', { exact: false }).waitFor().catch(async (error) => {
    console.error('HUD:', await page.locator('.observation-hud').innerText(), 'page errors:', errors);
    throw error;
  });
  assert.equal(await page.locator('canvas').count(), 1);
  await page.evaluate(() => {
    window.testCanvasWheels = 0;
    document.querySelector('canvas').addEventListener('wheel', () => { window.testCanvasWheels += 1; });
  });
  const camera = new PerspectiveCamera(50, 1280 / 800, 0.1, 2000);
  camera.position.set(5, 5, 5); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const v = fixture.creatures[0].position;
  const p = new Vector3(v.x, v.y, v.z).project(camera);
  await page.mouse.move((p.x + 1) * 640, (1 - p.y) * 400);
  await page.locator('.creature-inspector').waitFor();
  assert.match(await page.locator('.creature-inspector').innerText(), /短い立ち止まり/);
  const hoverBounds = await page.locator('.creature-inspector').boundingBox();
  const hudBounds = await page.locator('.observation-hud').boundingBox();
  assert.ok(hoverBounds.x + hoverBounds.width <= hudBounds.x, 'desktop hover popup avoids the HUD');
  await page.screenshot({ path: `${artifacts}/hover.png` });
  await page.mouse.move(10, 790);
  await page.locator('.creature-inspector').waitFor({ state: 'hidden' });
  await page.mouse.move((p.x + 1) * 640, (1 - p.y) * 400);
  await page.locator('.creature-inspector').waitFor();
  await page.mouse.click((p.x + 1) * 640, (1 - p.y) * 400);
  const panel = page.locator('.creature-inspector-pinned');
  await panel.waitFor();
  for (const summary of await panel.locator('summary').all()) await summary.click();
  const scroll = panel.locator('.creature-inspector__body');
  await scroll.hover();
  await page.mouse.wheel(0, 700);
  await page.waitForFunction(() => document.querySelector('.creature-inspector__body').scrollTop > 0);
  assert.equal(await page.evaluate(() => window.testCanvasWheels), 0, 'panel scroll does not zoom the camera');
  await page.screenshot({ path: `${artifacts}/pinned-scroll.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.creature-inspector-pinned').count(), 0);
  await page.getByText('個体一覧', { exact: false }).click();
  const roster = page.locator('.observation-roster');
  await roster.hover(); await page.mouse.wheel(0, 500);
  await page.waitForFunction(() => document.querySelector('.observation-roster').scrollTop > 0);
  await roster.getByRole('button').last().click();
  await panel.waitFor();
  await page.keyboard.press('Escape');
  await page.getByText('個体一覧', { exact: false }).click();
  await page.locator('.observation-hud summary').filter({ hasText: '出生・死亡履歴' }).click();
  assert.match(await page.locator('.observation-events').innerText(), /creature_19/);
  await page.screenshot({ path: `${artifacts}/desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.observation-hud summary').filter({ hasText: '出生・死亡履歴' }).click();
  await page.locator('.observation-hud summary').filter({ hasText: '個体一覧' }).click();
  await roster.getByRole('button').first().click();
  await panel.waitFor();
  const bounds = await panel.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 390, 'narrow layout stays within the viewport');
  await page.screenshot({ path: `${artifacts}/narrow.png` });
  await page.keyboard.press('Escape');
  holdNextSave = true;
  await Promise.race([heldSaveStarted, new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for save')), 15_000))]);
  const heldTick = historyRequests.at(-1).input.p_state.time.tick;
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: '保存して一時停止' }).click();
  await page.getByText('一時停止中 · 保存しています…', { exact: true }).waitFor();
  releaseHeldSave();
  await page.getByText('保存しました · 一時停止中', { exact: true }).waitFor();
  const pausedTime = await page.locator('.observation-hud__time').innerText();
  const pausedTick = Math.max(...savedSnapshots.map(({ tick }) => tick));
  assert.ok(pausedTick > heldTick, 'pause saves changes made during the preceding in-flight request');
  const pausedState = structuredClone(savedSnapshots.find(({ tick }) => tick === pausedTick).state);
  await page.screenshot({ path: `${artifacts}/paused.png` });
  await page.waitForTimeout(1200);
  assert.equal(await page.locator('.observation-hud__time').innerText(), pausedTime, 'world time stays stopped');
  assert.equal(Math.max(...savedSnapshots.map(({ tick }) => tick)), pausedTick, 'paused world does not keep saving');
  await roster.getByRole('button').first().click();
  const readIndividual = async () => ({
    state: await panel.locator('.creature-inspector__state').innerText(),
    meters: await panel.locator('meter').evaluateAll((elements) => elements.map((element) => ({ label: element.getAttribute('aria-label'), value: element.value }))),
    details: await panel.locator('.creature-properties').first().innerText(),
  });
  const beforeReload = await readIndividual();
  await page.keyboard.press('Escape');
  await page.evaluate(() => sessionStorage.setItem('hakoniwa-test-freeze-frames', '1'));
  await page.reload();
  await page.getByText('オンライン保存に接続済み', { exact: true }).waitFor();
  assert.equal(loadedTicks.at(-1), pausedTick, 'reload reads the exact paused snapshot');
  assert.deepEqual(loadedStates.at(-1), pausedState, 'complete saved world is returned without changes');
  assert.equal(await page.locator('.observation-hud__time').innerText(), pausedTime, 'reloaded time matches before the first simulation step');
  await page.getByText('個体一覧', { exact: false }).click();
  await roster.getByRole('button').first().click();
  assert.deepEqual(await readIndividual(), beforeReload, 'individual state and meters match before the first simulation step');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.blockHakoniwaTestAutoSave = true; window.releaseHakoniwaTestFrames(); });
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent === '保存して一時停止');
    return button && !button.disabled;
  });
  await page.waitForTimeout(250);
  failSave = true;
  await page.getByRole('button', { name: '保存して一時停止' }).click();
  await page.waitForFunction(() => document.querySelector('.connection-overlay__label').textContent === '保存に失敗したため一時停止しました');
  assert.match(await page.locator('.connection-overlay__error').innerText(), /保存権限の検証用エラー.*42501/);
  await page.screenshot({ path: `${artifacts}/save-error.png` });
  failSave = false;
  await page.getByRole('button', { name: '保存を再試行' }).click();
  await page.waitForFunction(() => document.querySelector('.connection-overlay__label').textContent === '保存しました · 一時停止中');
  await page.getByRole('button', { name: '世界を再開' }).click();
  await page.waitForFunction(() => document.querySelector('.connection-overlay__label').textContent === '保存しました');
  assert.ok(historyRequests.some(({ input }) => input.p_changes.some((change) => change.kind === 'death')), 'death is included in a history save');
  const failedIndex = historyRequests.findIndex(({ failed }) => failed);
  assert.ok(failedIndex >= 0);
  assert.deepEqual(historyRequests[failedIndex + 1].input, historyRequests[failedIndex].input, 'retry resends the exact failed transaction');
  assert.deepEqual(errors, [], 'no browser runtime errors');
  assert.ok(requests.some((request) => request.path.endsWith('/world_snapshots')), 'fixture went through snapshot deserialization');
  console.log(JSON.stringify({ result: 'PASS', checks: ['observation lifecycle and ID reuse', 'bounded history', 'hover and leave', 'popup avoids HUD', 'click to pin', 'popup and roster scrolling', 'Escape', 'death history', '390px layout', 'pause during an in-flight save', 'paused time stays fixed', 'reload preserves the whole world and individual values before the first step', 'manual pause save failure', 'retry recovery', 'no runtime errors'], artifacts, mockedApiRequests: requests.length }));
} finally { await browser.close(); }
