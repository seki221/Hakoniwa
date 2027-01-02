import { useId, useState, useSyncExternalStore } from 'react';
import { getTreeSize } from '../simulation/systems/treeGrowth';
import type { CreatureState } from '../types/creature';
import type { RestArea } from '../types/restArea';
import { ConnectionOverlay, type ConnectionStatus } from './ConnectionOverlay';
import RainRestComparison from './RainRestComparison';
import FruitCarryComparison from './FruitCarryComparison';
import ForagingComparison from './ForagingComparison';
import GenerationComparison from './GenerationComparison';
import PlantReplayControls, { type PlaybackProps } from './PlantReplayControls';
import PlantComparison from './PlantComparison';
import TreeObservation from './TreeObservation';
import SavedLifeHistory from './SavedLifeHistory';
import type { Tree } from '../types/vegetation';
import {
  BEHAVIOR_LABELS, DEATH_CAUSE_LABELS, formatWorldTime, getRestAppearance, type ObservationEvent, type WorldObserver,
} from '../simulation/observation';

const WEATHER_LABELS = { SUNNY: '晴れ', CLOUDY: '曇り', RAIN: '雨', SNOW: '雪', FOG: '霧' };
const PRODUCTION_URL = 'https://hakoniwa-inky.vercel.app/';

export function BehaviorLabel({ creature, areas }: { creature: CreatureState; areas?: RestArea[] }) {
  const rest = getRestAppearance(creature, areas);
  if (!rest) return BEHAVIOR_LABELS[creature.state];
  return <><i className="rest-color" style={{ backgroundColor: rest.color }} aria-hidden="true" />{rest.label}</>;
}

export function EventList({ events }: { events: ObservationEvent[] }) {
  return events.length ? (
    <ol className="observation-events">
      {events.map((event) => {
        const { creature } = event.subject;
        return (
          <li key={event.id}>
            <span className={`event-kind event-kind--${event.kind.toLowerCase()}`}>
              {event.kind === 'BIRTH' ? '出生' : '死亡'}
            </span>
            <time>{formatWorldTime(event.time)}</time>
            <strong>{creature.name}</strong>
            <span>{creature.id} · 第{creature.generation}世代</span>
            {event.kind === 'BIRTH' && <span>親: {creature.parentIds.join(' / ') || '不明'}</span>}
            {event.kind === 'DEATH' && (
              <>
                <span>死因: {event.causes?.map((cause) => DEATH_CAUSE_LABELS[cause]).join('・') ?? '未記録'}</span>
                <span>{event.causes ? '死亡時' : '最終観察時'}の行動: <BehaviorLabel creature={creature} /></span>
                <span>渇き {creature.thirst.toFixed(1)} · 満腹度 {creature.hunger.toFixed(1)}</span>
                <span>スタミナ {creature.stamina.toFixed(1)} / {creature.staminaProfile.maxStamina}</span>
                <span>年齢 / 寿命 {creature.age.toFixed(1)} / {creature.lifeExpectancy.toFixed(1)} 秒（通常速度）</span>
              </>
            )}
          </li>
        );
      })}
    </ol>
  ) : <p className="observation-note">観察開始後の記録はまだありません。</p>;
}

type ObservationHudProps = PlaybackProps & {
  observer: WorldObserver;
  status: ConnectionStatus;
  errorMessage?: string;
  onRetrySave?: () => void;
  onResumeWorld?: () => void;
  onPauseSave?: () => void;
  saveReady: boolean;
  worldId: number | null;
  onSelect: (key: string) => void;
  onFocusTree: (tree: Tree) => void;
};

export default function ObservationHud({ observer, status, errorMessage, onRetrySave, onResumeWorld, onPauseSave, saveReady, worldId, onSelect, onFocusTree, ...playback }: ObservationHudProps) {
  const [isOpen, setIsOpen] = useState(true);
  const contentId = useId();
  const { world, creatures, events, plantControl, generations } = useSyncExternalStore(observer.subscribe, observer.getSnapshot);
  const { births = 0, deaths = 0, startedDay = world.time.day } = world.populationTotals ?? {};
  const ecology = world.plantEcology;
  const plants = world.trees ?? [];
  const seedlings = plants.filter((tree) => tree.life && tree.life.growth < 1).length;
  return (
    <aside className={`observation-hud${isOpen ? '' : ' observation-hud--collapsed'}`} aria-label="箱庭の観察">
      <div className="observation-hud__heading">
        {isOpen && <><span>HAKONIWA</span><span>{ecology ? '植物の実験 · 保存なし' : '保存世界'}</span></>}
        <button
          type="button"
          className="observation-hud__toggle"
          aria-label={isOpen ? '観察モニターを閉じる' : '観察モニターを開く'}
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={() => setIsOpen((previous) => !previous)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
      </div>
      {!isOpen && !ecology && (status === 'SAVE_ERROR' || status === 'SAVE_CONFLICT' || status === 'PAUSED_SAVED' || status === 'PAUSING') && (
        <ConnectionOverlay status={status} errorMessage={errorMessage} onRetry={onRetrySave} onResume={onResumeWorld} pauseReady={saveReady} />
      )}
      <div id={contentId} hidden={!isOpen}>
      <div className="observation-hud__time">{formatWorldTime(world.time)}</div>
      <div className="observation-hud__summary">
        <span>生存 <strong>{creatures.length}</strong>体</span>
        <span>出生 +{births} / 死亡 {deaths}</span>
      </div>
      {startedDay > 0 && <p className="observation-note">出生・死亡は{startedDay + 1}日目の記録開始からの累計です。</p>}
      <div className="observation-weather">
        <strong>{WEATHER_LABELS[world.weather.condition]}</strong>
        <span>次の切替まで {Math.max(0, Math.ceil(world.weather.remainingMinutes))} ゲーム分</span>
        <span>降水量 {world.weather.precipitation.toFixed(2)} · {world.weather.temperature}℃ · 湿度 {Math.round(world.weather.humidity * 100)}%</span>
        <span>土壌水分 {Math.round((world.soilMoisture ?? 0.5) * 100)}%</span>
      </div>
      {ecology ? (
        <div className="observation-weather">
          <PlantReplayControls world={world} {...playback} />
          <span>成木 {plants.length - seedlings} · 大木 {plants.filter((tree) => getTreeSize(tree).crown > 1.3).length} · 苗 {seedlings} · 落ちた実 {world.plantFoods.filter((food) => food.isAvailable).length} / 全{world.plantFoods.length} · 木の種 {ecology.seeds.length}</span>
          <span>木の発芽 {ecology.germinations} · 枯死 {ecology.deaths}（累計）</span>
          {world.grassPopulation && <>
            <span>食べられる草 {world.grassBlades.length}株 · 草の種 {world.grassPopulation.seeds.length}粒</span>
            <span>草の発芽 {world.grassPopulation.germinations}株 · 食べられた草 {world.grassPopulation.grazed}株（累計）</span>
            <span>草の到達世代 {world.grassPopulation.maxGeneration}（初期は0）</span>
          </>}
          <span>草は種から増えます。再読み込みで実験をやり直します。</span>
          <a className="observation-world-link" href="?">保存された箱庭へ戻る</a>
        </div>
      ) : (
        <>
          <ConnectionOverlay status={status} errorMessage={errorMessage} onRetry={onRetrySave} onResume={onResumeWorld} onPauseSave={onPauseSave} pauseReady={saveReady} />
          <p className="observation-note">ここでは食べられた草が同じ場所に生え直します。実験世界では種から育ちます。</p>
          <a className="observation-world-link" href="?world=plant-experiment">植物の実験世界を開く（保存なし）</a>
        </>
      )}
      {window.location.hostname.endsWith('.vercel.app') && window.location.origin !== new URL(PRODUCTION_URL).origin && (
        <p className="observation-note">このURLはデプロイ確認用です。普段使う箱庭は <a href={PRODUCTION_URL}>本番URLを開く</a> からアクセスしてください。URLごとにセーブが分かれる場合があります。</p>
      )}
      {creatures.length === 0 && <p className="observation-note">
        {ecology ? '現在、生き物は0体です。植物の変化は続きます。' : '現在、生物は0体です。保存された箱庭を読み込んでおり、再読み込みでは初期個体を追加しません。'}
      </p>}
      <p className="observation-note">気になる生き物をクリックして、足取りと行動履歴を追えます。</p>
      {ecology && <TreeObservation trees={plants} creatures={creatures} areas={world.restAreas} onFocus={onFocusTree} onSelect={onSelect} />}
      {ecology && <FruitCarryComparison creatures={creatures} onSelect={onSelect} />}
      {ecology && <ForagingComparison creatures={creatures} onSelect={onSelect} />}
      {ecology && <RainRestComparison creatures={creatures} onSelect={onSelect} />}
      {generations && <GenerationComparison {...generations} trees={plants} />}
      {ecology && plantControl && <PlantComparison world={world} control={plantControl} />}
      <details className="observation-disclosure">
        <summary>個体一覧 <span>{creatures.length}</span></summary>
        <div className="observation-scroll observation-roster">
          {creatures.map(({ key, creature }) => (
            <button type="button" key={key} onClick={() => onSelect(key)}>
              <span>{creature.name}</span><small><BehaviorLabel creature={creature} areas={world.restAreas} /></small>
            </button>
          ))}
        </div>
      </details>
      {worldId === null ? <details className="observation-disclosure">
        <summary>出生・死亡履歴 <span>{events.length}</span></summary>
        <div className="observation-scroll"><EventList events={events} /></div>
        <p className="observation-note">この起動中の最新100件です。{!ecology && '上の累計は保存時点まで引き継がれます。'}</p>
      </details> : <SavedLifeHistory worldId={worldId} status={status} />}
      <p className="observation-note">個体にカーソルで詳細 · クリックで固定 · Escで閉じる</p>
      </div>
    </aside>
  );
}
