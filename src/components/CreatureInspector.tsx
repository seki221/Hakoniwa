import { memo, useMemo, useSyncExternalStore } from 'react';
import { Html, Line } from '@react-three/drei';
import { Vector3 } from 'three';
import type { CalculatePosition } from '@react-three/drei/web/Html';
import { getMaturityAge, type CreatureState } from '../types/creature';
import { BIRTH_ENERGY } from '../simulation/systems/lifeCycle';
import {
  countKnownDrinkableWaterSources, describeCreatureBehavior, formatRainPlace, formatWorldTime, getShelterUsage, RESOURCE_LABELS,
  type InspectionSelection, type ObservedCreature, type WorldObserver,
} from '../simulation/observation';
import { getTerrainHeightAtPosition } from '../simulation/systems/environment';
import type { WaterBasin } from '../types/waterSource';
import { getCreatureLifeStage, getCreatureScale } from '../simulation/systems/lifeCycle';
import { getShelters, getShelterPosition, SHELTER_CAPACITY } from '../simulation/systems/rainShelter';
import { FOOD_LABELS } from '../simulation/systems/foragingExperience';
import { foodThreshold } from '../simulation/systems/foodSeeking';
import { waterThreshold } from '../simulation/systems/waterSeeking';
import { getXZDistance } from '../simulation/systems/space';
import { isInRestArea } from '../simulation/systems/restAreas';
import { FruitCarryDetails } from './FruitCarryComparison';
import { BehaviorLabel, EventList } from './ObservationHud';

type InspectorProps = {
  observer: WorldObserver;
  selection: InspectionSelection;
  onPin: () => void;
  onClose: () => void;
  onEnter: () => void;
  onLeave: () => void;
};

function StatusMeter({ label, value, max = 100, warning = false }: {
  label: string; value: number; max?: number; warning?: boolean;
}) {
  return (
    <div className={`creature-meter${warning ? ' creature-meter--warning' : ''}`}>
      <span>{label}</span><meter min={0} max={max} value={value} aria-label={label} />
      <span>{value.toFixed(1)} / {max}</span>
    </div>
  );
}

export const CreatureInspectorPanel = memo(function CreatureInspectorPanel({
  observer, selection, onPin, onClose, onEnter, onLeave,
}: InspectorProps) {
  const snapshot = useSyncExternalStore(observer.subscribe, observer.getSnapshot);
  const active = snapshot.creatures.find((entry) => entry.key === selection.key);
  const record = active ?? snapshot.events.find((event) => event.subject.key === selection.key)?.subject;
  if (!record) return null;
  const c = record.creature;
  const home = snapshot.world.restAreas?.find(({ id }) => id === c.homeid);
  const shelter = c.rainShelter && getShelters(snapshot.world.trees ?? [], snapshot.world.restAreas ?? [])
    .find(({ id }) => id === c.rainShelter?.treeId);
  const usage = active && shelter ? getShelterUsage(shelter, snapshot.world.creatures) : undefined;
  const shelterDistance = shelter && c.rainShelter && c.state === 'HEADING_TO_SHELTER'
    ? getXZDistance(c.position, getShelterPosition(shelter, c.rainShelter.slot))
    : undefined;
  const knownWaterSources = c.knownWaterSources ?? [];
  const relatedEvents = snapshot.events.filter((event) =>
    event.subject.key === selection.key || event.parentKeys.includes(selection.key));
  const vector = (v: CreatureState['position']) => `${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)}`;
  const lifeStages = { CHILD: '子ども', ADULT: '成体', OLD: '老齢' };

  return (
    <section className="creature-inspector" aria-label={`${c.name}の詳細`}
      onPointerEnter={onEnter} onPointerLeave={onLeave}
      onPointerDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}>
      <header className="creature-inspector__header">
        <div><strong>{c.name}</strong><small>{c.id}</small></div>
        <button type="button" onClick={onPin} aria-pressed={selection.pinned}>{selection.pinned ? '固定中' : '固定'}</button>
        <button type="button" onClick={onClose} aria-label="個体の詳細を閉じる">×</button>
      </header>
      <div className="creature-inspector__body observation-scroll">
        <div className="creature-inspector__state">
          <strong>{active ? <BehaviorLabel creature={c} areas={snapshot.world.restAreas} /> : '死亡・最終観察値'}</strong>
          <span>{lifeStages[getCreatureLifeStage(c)]} · 第{c.generation}世代</span>
        </div>
        {usage && (
          <div className="shelter-usage">
            <strong>空き {usage.available} / {SHELTER_CAPACITY}</strong>
            <span>雨宿り {usage.sheltering}匹 · 移動中 {usage.reserved}匹</span>
            {usage.blocked > 0 && <span>ほかの個体が近くにいるため {usage.blocked}か所は利用不可</span>}
          </div>
        )}
        <StatusMeter label="HP" value={c.hp} />
        <StatusMeter label="スタミナ" value={c.stamina} max={c.staminaProfile.maxStamina} />
        <StatusMeter label="満腹度" value={c.hunger} />
        <StatusMeter label="渇き" value={c.thirst} warning />
        <div className="creature-reason"><strong>行動の読み取り（状態から推定）</strong><p>{describeCreatureBehavior(c)}</p></div>
        {snapshot.world.plantEcology && <FruitCarryDetails creature={c} />}
        {snapshot.world.plantEcology && <details className="observation-disclosure">
          <summary>つがいと過ごした場所 <span>{c.sharedExperience?.places.length ?? 0}件</span></summary>
          {c.sharedExperience?.places.length ? <>
            <p>相手 {c.sharedExperience.companionId}</p>
            <p>直近の散策で思い出した地点 {c.sharedExperience.lastRecall
              ? formatRainPlace(c.sharedExperience.lastRecall.place) : 'まだなし'}</p>
            <p className="observation-note">新しい順。各20分間の満腹度の変化、渇きの軽減、休息時の体力変化。</p>
            {c.sharedExperience.places.slice().reverse().map(p => <div key={p.age} className="creature-reason">
              <strong>{formatRainPlace(p)} · {p.returnedAt !== undefined ? '再訪済み' : p.left ? '離れた' : '付近'}</strong>
              <p>満腹 {p.food.toFixed(1)} 渇き軽減 {p.water.toFixed(1)} 体力 {p.rest.toFixed(1)}</p>
            </div>)}
          </> : <p className="observation-note">一緒に20分間過ごした場所の記憶はありません。</p>}
        </details>}
        {snapshot.world.plantEcology && <div className="creature-reason">
          <strong>採食の経験</strong>
          {c.lastForageChoice && <p>直近に選んだもの：{FOOD_LABELS[c.lastForageChoice.appearance]}
            （{c.lastForageChoice.unfamiliar ? '選んだ時点で未経験' : '食べた経験あり'}）</p>}
          {(['GRASS', 'FRUIT', 'SEED'] as const).map((kind) => {
            const taste = c.tasteMemory?.[kind];
            return <p key={kind}>{FOOD_LABELS[kind]} · {taste
              ? `${taste.count}回、満腹度は直近 +${taste.lastGain.toFixed(1)}、平均 +${taste.meanGain.toFixed(1)}`
              : '未経験'}</p>;
          })}
        </div>}
        {snapshot.world.plantEcology && <details className="observation-disclosure">
          <summary>雨宿りの経験 <span>体の濡れ {Math.round((c.rainExperience?.wetness ?? 0) * 100)}%</span></summary>
          {c.rainExperience?.exposure !== undefined && <p className="observation-note">
            今当たっている雨 {Math.round(c.rainExperience.exposure * 100)}%（開けた場所を100%とする）
          </p>}
          {c.rainRestTarget && <p>雨宿り先 {formatRainPlace(c.rainRestTarget)}</p>}
          <p className="observation-note">{record.rainStops.length ? '最近休んだ場所' : '雨宿りはまだありません。'}</p>
          {record.rainStops.length > 0 && <ol className="activity-history">
            {record.rainStops.map((stop) => (
              <li key={stop.time.tick}><time>{formatWorldTime(stop.time)}</time><span>{formatRainPlace(stop)}</span></li>
            ))}
          </ol>}
          <p className="observation-note">記憶にある地点と、そこで当たった雨（直近6地点）</p>
          {c.rainExperience?.places.length ? <dl className="creature-properties">
            {c.rainExperience.places.slice(-6).reverse().map((place) => (
              <div className="creature-properties__pair" key={place.id}>
                <dt>{formatRainPlace(place)}</dt><dd>{Math.round(place.exposure * 100)}%</dd>
              </div>
            ))}
          </dl> : <p className="observation-note">雨の中で過ごした場所はまだありません。</p>}
        </details>}
        <details className="observation-disclosure">
          <summary>行動履歴 <span>直近 {record.history.length} 件</span></summary>
          <ol className="activity-history">
            {record.history.map(({ time, text }) => (
              <li key={`${time.tick}-${text}`}><time>{formatWorldTime(time)}</time><span>{text}</span></li>
            ))}
          </ol>
        </details>
        <dl className="creature-properties">
          <dt>水場の目標</dt><dd>{c.targetWaterSourceId ?? 'なし'}</dd>
          <dt>食料の目標</dt><dd>{c.targetFoodId ?? 'なし'}</dd>
          {shelter && <><dt>雨宿り先</dt><dd>{shelter.id}{shelterDistance !== undefined && ` · 残り ${shelterDistance.toFixed(2)} 単位`}</dd></>}
          {c.cargo && <><dt>持ち物</dt><dd>{RESOURCE_LABELS[c.cargo]}</dd></>}
          {c.heldItem && <><dt>持ち物</dt><dd>木の実</dd></>}
          {Boolean(c.gutSeeds?.length) && <><dt>体内に残った種</dt><dd>{c.gutSeeds?.length}個</dd></>}
          {c.targetResourceId && <><dt>採集先</dt><dd>{c.targetResourceId}</dd></>}
          {c.followingParentId && <><dt>追っている親</dt><dd>{c.followingParentId}</dd></>}
          {c.movingToHomeId && <><dt>移住先</dt><dd>{c.movingToHomeId}</dd></>}
          {c.avoidTarget && <><dt>一時的に避ける目標</dt><dd>{c.avoidTarget.id} · あと{Math.ceil(c.avoidTarget.remaining)}秒</dd></>}
          <dt>移動速度</dt><dd>{c.velocity.length().toFixed(2)} 単位/秒（通常速度）</dd>
          <dt>休息開始 / 終了</dt><dd>{(c.staminaProfile.maxStamina * c.staminaProfile.forcedRestRatio).toFixed(1)} / {(c.staminaProfile.maxStamina * c.staminaProfile.restedRatio).toFixed(1)}</dd>
          {c.metabolism !== undefined && <>
            <dt>代謝率</dt><dd>{Math.round(c.metabolism * 100)}%</dd>
            <dt>成体になる年齢</dt><dd>{getMaturityAge(c).toFixed(0)} 秒（通常速度）</dd>
            <dt>繁殖に必要な蓄え</dt><dd>両親の満腹度 {BIRTH_ENERGY.minimum} 以上</dd>
          </>}
          <dt>年齢 / 寿命</dt><dd>{c.age.toFixed(0)} / {c.lifeExpectancy.toFixed(0)} 秒（通常速度）</dd>
        </dl>
        <details className="observation-disclosure"><summary>性格と記憶</summary>
          <dl className="creature-properties">
            {c.traits && <>
              <dt>好奇心</dt><dd>{Math.round(c.traits.curiosity * 100)} / 100</dd>
              <dt>慎重さ</dt><dd>{Math.round(c.traits.caution * 100)} / 100</dd>
              <dt>社交性</dt><dd>{Math.round(c.traits.sociability * 100)} / 100</dd>
            </>}
            <dt>水を探す目安</dt><dd>渇き {waterThreshold(c).toFixed(1)} 以上</dd>
            <dt>食料を探す目安</dt><dd>満腹度 {foodThreshold(c).toFixed(1)} 以下</dd>
            <dt>{snapshot.world.plantEcology ? '覚えている木の実の場所' : '覚えている食料'}</dt><dd>{c.knownFoodIds?.length ?? 0}か所</dd>
            {!snapshot.world.plantEcology && <><dt>覚えている木</dt><dd>{c.knownTreeIds?.join(' / ') || 'なし'}</dd></>}
            <dt>覚えている巣</dt><dd>{c.knownHomeIds?.join(' / ') || 'なし'}</dd>
          </dl>
        </details>
        <details className="observation-disclosure"><summary>所属・家族・住居</summary>
          <dl className="creature-properties">
            <dt>種別 / 所属</dt><dd>{c.type} / {c.affiliation}</dd>
            <dt>性別</dt><dd>{c.sex === 'FEMALE' ? '雌' : '雄'}</dd>
            <dt>親ID</dt><dd>{c.parentIds.join(' / ') || 'なし（初期個体）'}</dd>
            <dt>パートナー</dt><dd>{c.partnerId ?? 'なし'}</dd>
            <dt>集落</dt><dd>{c.settlementid}</dd>
            <dt>巣</dt><dd>{home ? `${home.id} (${home.x.toFixed(1)}, ${home.z.toFixed(1)})` : '未割り当て'}</dd>
            {active && home && <>
              <dt>同じ巣の個体</dt><dd>{snapshot.creatures.filter(({ creature }) => creature.homeid === home.id).length}匹</dd>
              <dt>備蓄</dt><dd>食料 {home.stock?.FOOD ?? 0} · 枝 {home.stock?.BRANCH ?? 0} · 木材 {home.stock?.WOOD ?? 0} · 石 {home.stock?.STONE ?? 0}</dd>
              <dt>屋根</dt><dd>{home.roof ? '完成' : home.buildProgress ? `建築中 ${Math.floor(home.buildProgress * 100)}%` : 'なし'}</dd>
            </>}
            {home && c.state === 'RESTING' && isInRestArea(c, home) && (
              <div className="creature-properties__pair"><dt>現在地</dt><dd>巣で休息中</dd></div>
            )}
            <dt>出産判定タイマー</dt><dd>{c.reproductionTimer.toFixed(1)} 秒（通常速度）</dd>
          </dl>
        </details>
        <details className="observation-disclosure">
          <summary>記憶している水場 <span>{knownWaterSources.length}</span></summary>
          {active && <p className="observation-note">現在飲める水場 {countKnownDrinkableWaterSources(c, snapshot.world)}か所</p>}
          {c.familiarWaterSourceId && <p className="observation-note">前回飲み終えた水場: {c.familiarWaterSourceId}</p>}
          {knownWaterSources.length > 0 ? (
            <dl className="creature-properties">
              {knownWaterSources.map(({ sourceId, learnedBy }) => (
                <div className="creature-properties__pair" key={sourceId}>
                  <dt>{sourceId}</dt><dd>{learnedBy === 'DISCOVERED' ? '自分で発見' : '仲間から聞いた'}</dd>
                </div>
              ))}
            </dl>
          ) : <p className="observation-note">覚えている水場はありません。</p>}
        </details>
        <details className="observation-disclosure"><summary>移動・疲労の内部値</summary>
          <p className="observation-note">満腹度は低いほど空腹、渇きは高いほど脱水。HPは現状、移動速度に未接続です。</p>
          <dl className="creature-properties">
            <dt>状態</dt><dd>{c.state}</dd>
            <dt>位置 X, Y, Z</dt><dd>{vector(c.position)}</dd>
            <dt>速度 X, Y, Z</dt><dd>{vector(c.velocity)}</dd>
            <dt>散策方向</dt><dd>{vector(c.wanderDirection)}</dd>
            <dt>散策タイマー</dt><dd>{c.wanderTimer.toFixed(2)} 秒（通常速度）</dd>
            {Object.entries(c.staminaProfile).map(([key, value]) => <div className="creature-properties__pair" key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
          </dl>
        </details>
        <details className="observation-disclosure"><summary>この個体と子の出生・死亡</summary><EventList events={relatedEvents} /></details>
      </div>
    </section>
  );
});

const MovementTrail = memo(function MovementTrail({ trail, waterBasins }: {
  trail: ObservedCreature['trail']; waterBasins: WaterBasin[];
}) {
  const points = useMemo(() => trail.map(({ x, z }) =>
    new Vector3(x, getTerrainHeightAtPosition(x, z, waterBasins) + 0.08, z)), [trail, waterBasins]);
  if (points.length < 2) return null;
  return (
    <Line points={points} color="#ffe4a3" lineWidth={2.5} dashed dashSize={0.32} gapSize={0.12}
      transparent opacity={0.86} depthWrite={false} raycast={() => null} />
  );
});

const positionPopup: CalculatePosition = (object, camera, size) => {
  const projected = object.getWorldPosition(new Vector3()).project(camera);
  const x = (projected.x * 0.5 + 0.5) * size.width;
  const y = (-projected.y * 0.5 + 0.5) * size.height;
  const width = Math.min(340, size.width - 24);
  const height = Math.min(410, size.height - 24);
  const hudLeft = size.width - 324;
  const showToLeft = x >= size.width / 2
    || (size.width >= 720 && x + width + 18 > hudLeft);
  return [
    Math.max(12, Math.min(size.width - width - 12, showToLeft ? x - width - 18 : x + 18)),
    Math.max(12, Math.min(size.height - height - 12, y - 80)),
  ];
};

export default function CreatureInspector({ creatures, ...props }: InspectorProps & { creatures: CreatureState[] }) {
  const snapshot = useSyncExternalStore(props.observer.subscribe, props.observer.getSnapshot);
  const record = snapshot.creatures.find((entry) => entry.key === props.selection.key)
    ?? snapshot.events.find((event) => event.subject.key === props.selection.key)?.subject;
  if (!record) return null;
  const live = creatures.find((creature) => props.observer.getKey(creature.id) === props.selection.key);
  const creature = live ?? record.creature;
  return (
    <>
    <MovementTrail trail={record.trail} waterBasins={snapshot.world.waterBasins} />
    <group position={creature.position}>
      {live && <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.5 * getCreatureScale(creature), 0]} raycast={() => null}>
        <ringGeometry args={[0.72 * getCreatureScale(creature), 0.79 * getCreatureScale(creature), 32]} />
        <meshBasicMaterial color="#ffe4a3" transparent opacity={0.8} depthWrite={false} />
      </mesh>}
      {!props.selection.pinned && (
        <Html position={[0, 0.6 * getCreatureScale(creature) + 0.2, 0]} calculatePosition={positionPopup}
          zIndexRange={[60, 55]} style={{ pointerEvents: 'auto' }}>
          <CreatureInspectorPanel {...props} />
        </Html>
      )}
    </group>
    </>
  );
}
