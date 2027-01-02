import assert from 'node:assert/strict';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  let failing = false;
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname.endsWith('.supabase.co')) {
      if (failing) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"offline"}' });
      const birth = url.searchParams.has('birth_time');
      const row = { id: birth ? 2 : 1, simulation_id: birth ? 'creature_2' : 'creature_1',
        name: birth ? 'creature_2' : 'creature_1', generation: 0, parent_simulation_ids: ['creature_0'],
        birth_time: birth ? { tick: 2, day: 0, hour: 8, minute: 2 } : null,
        death_time: birth ? null : { tick: 3, day: 0, hour: 8, minute: 3 }, death_causes: birth ? null : ['OLD_AGE'] };
      const offset = Number(url.searchParams.get('offset') ?? 0);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(offset ? [] : [row]) });
    }
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html><div id="root"></div>
      <script type="module">import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => (type) => type; window.__vite_plugin_react_preamble_installed__ = true;</script>
      <script type="module" src="/work/life-history-fixture.tsx"></script>` });
    return route.continue();
  });
  await page.goto('http://127.0.0.1:5173/');
  await page.locator('summary').click();
  await page.getByText('creature_1', { exact: true }).waitFor();
  const items = await page.locator('.observation-events li').allTextContents();
  assert.match(items[0], /死亡.*creature_1.*寿命/s);
  assert.match(items[1], /出生.*creature_2.*creature_0/s);
  await page.reload();
  await page.locator('summary').click();
  await page.getByText('creature_1', { exact: true }).waitFor();
  failing = true;
  await page.reload();
  await page.locator('summary').click();
  await page.getByRole('alert').waitFor();
  assert.match(await page.getByRole('alert').innerText(), /履歴を読み込めませんでした/);
  failing = false;
  await page.getByRole('button', { name: '再読み込み' }).click();
  await page.getByText('creature_1', { exact: true }).waitFor();
  console.log('PASS: saved life history, reload, read failure and retry in browser');
} finally { await browser.close(); }
