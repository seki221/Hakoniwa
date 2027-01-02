/** The marker belongs to this tab, not to the shared world or another device. */
const keyForWorld = (worldId: number) => `hakoniwa:paused:${worldId}`;

export function readPauseSession(worldId: number): boolean {
  try {
    const value = window.sessionStorage.getItem(keyForWorld(worldId));
    if (value !== null && value !== '1') throw new Error('invalid pause marker');
    return value === '1';
  } catch {
    throw new Error('このタブの停止状態を読み込めません。ブラウザの保存設定を確認してください。');
  }
}

export function writePauseSession(worldId: number, paused: boolean): void {
  try {
    if (paused) window.sessionStorage.setItem(keyForWorld(worldId), '1');
    else window.sessionStorage.removeItem(keyForWorld(worldId));
  } catch {
    throw new Error('このタブの停止状態を記録できません。ブラウザの保存設定を確認してください。');
  }
}
