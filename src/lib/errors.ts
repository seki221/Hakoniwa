export function formatError(error: unknown): string {
  if (error && typeof error === 'object') {
    const fields = error as { message?: unknown; code?: unknown };
    if (typeof fields.message === 'string') {
      return typeof fields.code === 'string'
        ? `${fields.message} (${fields.code})`
        : fields.message;
    }
  }
  return typeof error === 'string' ? error : '原因を取得できないエラーです。';
}

export class WorldSaveConflict extends Error {
  constructor() {
    super('別の画面で保存された箱庭と競合しました。この画面の自動保存を停止しました。続ける画面を1つにして再読み込みしてください。');
    this.name = 'WorldSaveConflict';
  }
}
