import { lazy, memo, Suspense, useRef, useState } from 'react';
import records from './shoreRecords.json';
import { STEPS_PER_DAY, type ReplayMode } from '../simulation/plantReplay';
import { countShoreGrass } from '../simulation/shoreGrass';
import type { WorldState } from '../types/world';

const stops = records[97].map(({ tick }) => tick);
const days = (tick: number) => Number((tick / STEPS_PER_DAY).toFixed(2));
const SharedPaths = lazy(() => import('./SharedPaths'));

const PairRecords = memo(function PairRecords() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => { setOpen(true); dialog.current?.showModal(); }}>16番と17番の足取りを比べる</button>
    <dialog ref={dialog} className="shared-paths" aria-label="配置42のつがいの記録" onClose={() => setOpen(false)}>
      <header><strong>配置42 16番と17番の足取り</strong>
        <button type="button" onClick={() => dialog.current?.close()}>閉じる</button>
      </header>
      <p>54日間の実験記録です。今の世界の時刻や行動には影響しません。</p>
      {open && <Suspense fallback="読み込み中…"><SharedPaths /></Suspense>}
    </dialog>
  </>;
});

function ShoreRecords({ tick }: { tick: number }) {
  const [selected, setSelected] = useState<number>();
  const index = selected ?? (stops.includes(tick) ? stops.indexOf(tick) : 2);
  const a = records[97][index];
  const b = records[42][index];
  return (
    <details className="observation-disclosure">
      <summary>前回の観測記録を比べる</summary>
      <div className="plant-replay__stops">
        {stops.map((target, i) => (
          <button key={target} type="button" aria-pressed={index === i}
            onClick={() => setSelected(i)}>{days(target)}日</button>
        ))}
      </div>
      <table>
        <caption>経過{days(a.tick)}日 · 草の株数 / 種の粒数</caption>
        <thead><tr><th>前回の記録</th><th>配置97</th><th>配置42</th></tr></thead>
        <tbody>
          {['北西の池', '中央の湖', '南西の池'].map((name, i) => (
            <tr key={name}><th>{name}</th><td>{a.shores[i].join(' / ')}</td><td>{b.shores[i].join(' / ')}</td></tr>
          ))}
          <tr><th>生存</th><td>{a.alive}体</td><td>{b.alive}体</td></tr>
        </tbody>
      </table>
      <p className="observation-note">持ち歩きの学習を導入する前の記録です。記録の日付を選んでも現在の実験には影響しません。</p>
    </details>
  );
}

export type PlaybackProps = {
  seed?: number;
  mode: ReplayMode;
  onMode: (mode: ReplayMode) => void;
};

export default function PlantReplayControls({ world, seed, mode, onMode }: PlaybackProps & { world: WorldState }) {
  const { tick } = world.time;
  const advancing = typeof mode === 'number' && tick < mode;
  const paused = mode !== 'play' && !advancing;
  return (
    <section className="plant-replay" aria-label="実験の再現">
      <nav aria-label="実験の初期条件">
        {([97, 42, undefined] as const).map((id) => (
          <a key={id ?? 'random'} aria-current={seed === id ? 'page' : undefined}
            href={`?world=plant-experiment${id ? `&seed=${id}` : ''}`}>
            {id ? `配置${id}` : 'ランダム'}
          </a>
        ))}
      </nav>
      {seed === 42 && <PairRecords />}
      {seed ? <>
        <div className="plant-replay__time">
          <strong>経過 {(tick / STEPS_PER_DAY).toFixed(2)} 日</strong>
          <button type="button" onClick={() => onMode(paused ? 'play' : 'pause')}>
            {paused ? '再開' : '一時停止'}
          </button>
        </div>
        <span>{advancing ? `経過${days(mode)}日まで早送り中…` : '早送りして指定日に停止'}</span>
        <div className="plant-replay__stops">
          <button type="button" onClick={() => onMode(tick + STEPS_PER_DAY)}>+1日</button>
          <button type="button" onClick={() => onMode(tick + 5 * STEPS_PER_DAY)}>+5日</button>
          {stops.map((target) => (
            <button key={target} type="button" disabled={target <= tick || target === mode}
              onClick={() => onMode(target)}>{days(target)}日</button>
          ))}
        </div>
        <table>
          <caption>今回の水辺の草 · 岸から外側へ距離10以内</caption>
          <thead><tr><th>場所</th><th>草</th><th>発芽待ち</th></tr></thead>
          <tbody>{countShoreGrass(world).map(({ id, name, plants, seeds }) => (
            <tr key={id}><th>{name}</th><td>{plants}株</td><td>{seeds}粒</td></tr>
          ))}</tbody>
        </table>
        <span>同じ配置でも、実行環境によって前回の記録と異なる場合があります。</span>
      </> : <span>配置97・42を選ぶと、初期条件を固定して水辺の草を追えます。</span>}
      <ShoreRecords tick={seed ? tick : 0} />
    </section>
  );
}
