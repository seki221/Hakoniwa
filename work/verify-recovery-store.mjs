// Isolated browser profile and localhost origin; never connects to the production database.
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');

const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
await server.listen();
const port = server.httpServer.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Recovery test</title>' });
    return route.continue();
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  const result = await page.evaluate(async () => {
    const { putRecovery, listRecovery, removeRecovery } = await import('/src/lib/recoveryStore.ts');
    const record = (tabId, revision, value, ownerId = 'owner', worldId = 1) => ({ ownerId, worldId, tabId, revision, payload: { value } });
    const first = await putRecovery(record('a', 1, 'first'));
    const second = await putRecovery(record('a', 2, 'second'));
    const staleWrite = await putRecovery(record('a', 1, 'stale'));
    await putRecovery(record('b', 1, 'other tab'));
    await putRecovery(record('a', 1, 'other world', 'owner', 2));
    await putRecovery(record('a', 1, 'other owner', 'other', 1));
    const staleRemove = await removeRecovery('owner', 1, 'a', 1);
    return { first, second, staleWrite, staleRemove, records: await listRecovery('owner', 1) };
  });
  assert.equal(result.first, true);
  assert.equal(result.second, true);
  assert.equal(result.staleWrite, false);
  assert.equal(result.staleRemove, false);
  assert.deepEqual(result.records.map(({ tabId, payload }) => [tabId, payload.value]), [['a', 'second'], ['b', 'other tab']]);
  await page.reload();
  const restored = await page.evaluate(async () => {
    const store = await import('/src/lib/recoveryStore.ts');
    const records = await store.listRecovery('owner', 1);
    const removed = await store.removeRecovery('owner', 1, 'a', 2);
    return { records, removed, remaining: await store.listRecovery('owner', 1) };
  });
  assert.equal(restored.records.length, 2);
  assert.equal(restored.removed, true);
  assert.deepEqual(restored.remaining.map(({ tabId }) => tabId), ['b']);
  console.log('PASS: durable recovery store, reload, owner/world/tab isolation, stale writes and removal');
} finally {
  await browser.close();
  await server.close();
}
