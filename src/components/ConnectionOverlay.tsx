export type ConnectionStatus =
  | 'CONNECTING'
  | 'READY'
  | 'SAVING'
  | 'PAUSING'
  | 'SAVED'
  | 'SAVE_ERROR'
  | 'SAVE_CONFLICT'
  | 'PAUSED_SAVED'
  | 'ERROR';

type ConnectionOverlayProps = {
  status: ConnectionStatus;
  errorMessage?: string;
  onRetry?: () => void;
  onResume?: () => void;
  onPauseSave?: () => void;
  pauseReady?: boolean;
};

const statusLabels: Record<ConnectionStatus, string> = {
  CONNECTING: '箱庭を読み込み中…',
  READY: 'オンライン保存に接続済み',
  SAVING: '保存中…',
  PAUSING: '一時停止中 · 保存しています…',
  SAVED: '保存しました',
  SAVE_ERROR: '保存に失敗したため一時停止しました',
  SAVE_CONFLICT: '保存が競合したため一時停止しました',
  PAUSED_SAVED: '保存しました · 一時停止中',
  ERROR: '箱庭を読み込めませんでした',
};

export function ConnectionOverlay({
  status,
  errorMessage,
  onRetry,
  onResume,
  onPauseSave,
  pauseReady = false,
}: ConnectionOverlayProps) {
  return (
    <aside className={`connection-overlay connection-overlay--${status.toLowerCase()}`}>
      <span className="connection-overlay__indicator" aria-hidden="true" />
      <div>
        <div className="connection-overlay__label">{statusLabels[status]}</div>
        {errorMessage && (
          <div className="connection-overlay__error">{errorMessage}</div>
        )}
        {(status === 'SAVE_ERROR' || status === 'SAVE_CONFLICT') && <div>未保存の変化は、この画面を閉じると失われる可能性があります。</div>}
        {status === 'PAUSED_SAVED' && <div>このタブでは再読み込み後も一時停止します。</div>}
        {(status === 'READY' || status === 'SAVING' || status === 'SAVED') && onPauseSave && <button type="button" disabled={!pauseReady} onClick={onPauseSave}>保存して一時停止</button>}
        {status === 'READY' && onPauseSave && !pauseReady && <div>保存操作を準備中…</div>}
        {status === 'SAVE_ERROR' && <button type="button" onClick={onRetry}>保存を再試行</button>}
        {status === 'PAUSED_SAVED' && <button type="button" disabled={!pauseReady} onClick={onResume}>世界を再開</button>}
      </div>
    </aside>
  );
}
