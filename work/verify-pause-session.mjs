import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';
const tmp = await mkdtemp('/private/tmp/hakoniwa-pause-session-');
const bundle = await rolldown({ input: 'src/lib/pauseSession.ts', platform: 'node' });
await bundle.write({ file: `${tmp}/pause-session.mjs`, format: 'esm' });
await bundle.close();
const values = new Map();
globalThis.window = { sessionStorage: {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
  removeItem: (key) => values.delete(key),
} };
const { readPauseSession, writePauseSession } = await import(pathToFileURL(`${tmp}/pause-session.mjs`));
assert.equal(readPauseSession(1), false, 'legacy tabs start normally');
writePauseSession(1, true);
assert.equal(readPauseSession(1), true);
assert.equal(readPauseSession(2), false, 'different worlds do not share markers');
writePauseSession(1, false);
assert.equal(readPauseSession(1), false);
values.set('hakoniwa:paused:1', 'invalid');
assert.throws(() => readPauseSession(1), /停止状態を読み込めません/, 'invalid markers do not silently resume');
window.sessionStorage.getItem = () => { throw Error('blocked'); };
assert.throws(() => readPauseSession(1), /停止状態を読み込めません/);
window.sessionStorage.setItem = () => { throw Error('blocked'); };
assert.throws(() => writePauseSession(1, true), /停止状態を記録できません/);
console.log('PASS: world-specific session pause and storage errors');
