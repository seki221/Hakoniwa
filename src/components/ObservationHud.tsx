import { useSyncExternalStore } from 'react';
import { ConnectionOverlay, type ConnectionStatus } from './ConnectionOverlay';
import { formatWorldTime, type ObservationEvent, type WorldObserver } from '../simulation/observation';

const WEATHER_LABELS = { SUNNY: '晴れ', CLOUDY: '曇り', RAIN: '雨', FOG: '霧' };

export function EventList({ events }: { events: ObservationEvent[] }) {
  return events.length ? (
    <ol className="observation-events">
      {events.map((event) => (
        <li key={event.id}>
          <span className={`event-kind event-kind--${event.kind.toLowerCase()}`}>
            {event.kind === 'BIRTH' ? '出生' : '死亡'}
          </span>
          <time>{formatWorldTime(event.time)}</time>
          <strong>{event.subject.creature.name}</strong>
          <span>{event.subject.creature.id} · 第{event.subject.creature.generation}世代</span>
          {event.kind === 'BIRTH' && <span>親: {event.subject.creature.parentIds.join(' / ') || '不明'}</span>}
          {event.kind === 'DEATH' && <span>最終観察時の状態: {event.subject.creature.state}（死因は未記録）</span>}
        </li>
      ))}
    </ol>
  ) : <p className="observation-note">観察開始後の記録はまだありません。</p>;
}

type ObservationHudProps = {
  observer: WorldObserver;
  status: ConnectionStatus;
  errorMessage?: string;
  onSelect: (key: string) => void;
};

export default function ObservationHud({ observer, status, errorMessage, onSelect }: ObservationHudProps) {
  const { world, creatures, events, births, deaths } = useSyncExternalStore(observer.subscribe, observer.getSnapshot);
  return (
    <aside className="observation-hud" aria-label="箱庭の観察">
      <div className="observation-hud__heading"><span>HAKONIWA</span><span>観察</span></div>
      <div className="observation-hud__time">{formatWorldTime(world.time)}</div>
      <div className="observation-hud__summary">
        <span>生存 <strong>{creatures.length}</strong>体</span>
        <span>出生 +{births} / 死亡 {deaths}</span>
      </div>
      <div className="observation-weather">
        <strong>{WEATHER_LABELS[world.weather.condition]}</strong>
        <span>次の切替まで {Math.max(0, Math.ceil(world.weather.remainingMinutes))} ゲーム分</span>
        <span>雨量 {world.weather.precipitation.toFixed(2)} · {world.weather.temperature}℃ · 湿度 {Math.round(world.weather.humidity * 100)}%</span>
      </div>
      <ConnectionOverlay status={status} errorMessage={errorMessage} />
      <details className="observation-disclosure">
        <summary>個体一覧 <span>{creatures.length}</span></summary>
        <div className="observation-scroll observation-roster">
          {creatures.map(({ key, creature }) => (
            <button type="button" key={key} onClick={() => onSelect(key)}>
              <span>{creature.name}</span><small>{creature.state}</small>
            </button>
          ))}
        </div>
      </details>
      <details className="observation-disclosure">
        <summary>出生・死亡履歴 <span>{events.length}</span></summary>
        <div className="observation-scroll"><EventList events={events} /></div>
        <p className="observation-note">この起動中の最新100件。初期個体は出生に数えません。</p>
      </details>
      <p className="observation-note">個体にカーソルで詳細 · クリックで固定 · Escで閉じる</p>
    </aside>
  );
}
