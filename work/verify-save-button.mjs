import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const root = process.cwd();
const tmp = await mkdtemp('/private/tmp/hakoniwa-button-');
const bundle = await rolldown({ input: 'entry', platform: 'node', plugins: [{
  name: 'save-button-fixture',
  resolveId(id) { if (id === 'entry') return '\0entry'; },
  load(id) { if (id === '\0entry') return `
    import React from '${root}/node_modules/react/index.js';
    import { renderToStaticMarkup } from '${root}/node_modules/react-dom/server.node.js';
    import { ConnectionOverlay } from '${root}/src/components/ConnectionOverlay.tsx';
    export const render = (ready) => renderToStaticMarkup(React.createElement(ConnectionOverlay,
      { status: 'READY', pauseReady: ready, onPauseSave: () => {} }));`; },
}] });
await bundle.write({ file: `${tmp}/button.mjs`, format: 'esm' });
await bundle.close();
const { render } = await import(pathToFileURL(`${tmp}/button.mjs`));
const preparing = render(false);
const ready = render(true);
assert.match(preparing, /<button[^>]*disabled=""[^>]*>保存して一時停止<\/button>/);
assert.match(preparing, /保存操作を準備中/);
assert.doesNotMatch(ready, /<button[^>]*disabled/);
assert.doesNotMatch(ready, /保存操作を準備中/);
console.log('PASS: pause button is disabled until the save coordinator is ready');
