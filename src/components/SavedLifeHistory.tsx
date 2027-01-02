import { useEffect, useState } from 'react';
import { loadLifeHistory, type LifeHistoryEvent } from '../lib/lifeHistory';
import { formatError } from '../lib/errors';
import { DEATH_CAUSE_LABELS, formatWorldTime } from '../simulation/observation';
import type { CreatureDeathCause } from '../simulation/systems/lifeCycle';
import type { ConnectionStatus } from './ConnectionOverlay';

export default function SavedLifeHistory({ worldId, status }: { worldId: number; status: ConnectionStatus }) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(100);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{ events: LifeHistoryEvent[]; more: boolean } | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!open) return;
    let active = true;
    loadLifeHistory(worldId, limit).then((value) => {
      if (active) { setResult(value); setError(undefined); }
    }).catch((reason: unknown) => { if (active) setError(formatError(reason)); });
    return () => { active = false; };
  }, [worldId, limit, reload, open, status]);
  return <details className="observation-disclosure" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>出生・死亡履歴 <span>{result?.events.length ?? '—'}</span></summary>
    <p className="observation-note">保存済みの記録です。記録開始前の出生など、時刻が不明な出来事は表示されません。</p>
    {error ? <p role="alert">履歴を読み込めませんでした: {error} <button type="button" onClick={() => setReload((value) => value + 1)}>再読み込み</button></p>
      : !result ? <p className="observation-note">履歴を読み込み中…</p>
        : result.events.length === 0 ? <p className="observation-note">保存された履歴はまだありません。</p>
          : <div className="observation-scroll"><ol className="observation-events">
            {result.events.map((event) => <li key={`${event.kind}-${event.id}`}>
              <span className={`event-kind event-kind--${event.kind.toLowerCase()}`}>{event.kind === 'BIRTH' ? '出生' : '死亡'}</span>
              <time>{formatWorldTime(event.time)}</time><strong>{event.name}</strong>
              <span>{event.simulationId} · 第{event.generation}世代</span>
              {event.kind === 'BIRTH' ? <span>親: {event.parents.join(' / ') || '不明'}</span>
                : <span>死因: {event.causes?.map((cause) => DEATH_CAUSE_LABELS[cause as CreatureDeathCause] ?? cause).join('・') || '未記録'}</span>}
            </li>)}
          </ol></div>}
    {!error && result?.more && <button type="button" onClick={() => setLimit((value) => value + 100)}>続きを読み込む</button>}
  </details>;
}
