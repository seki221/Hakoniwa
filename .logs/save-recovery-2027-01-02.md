# 保存失敗時の復旧

- 世界状態を送信前に複製し、保存中の変化と分ける。
- 出生・死亡時は保存を要求し、進行中の送信後に残りを保存する。
- エラー時は一時停止し、失敗した内容を再送してから残りを保存。成功後は手動で再開する。
- `npm run lint`, `npm run build`, `npm run test:persistence`, `node work/verify-save-coordinator.mjs` は通過。
- Playwright の実行環境が利用できず、画面の実機確認は未実施。
- 個体履歴のDB記録、旧データの移行と保存の一括確定は未実装。DBへの変更は行っていない。
