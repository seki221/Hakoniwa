import { useState } from 'react';
import { BEHAVIOR_LABELS } from '../simulation/observation';
import type { CreatureBehaviorState } from '../types/creature';
import records from './sharedPaths42.json';

const scenes = [
  { name: '右上の池', bounds: [32, 35, 51], points: [[743, '16の休息後'], [823, '17が採食'], [935, '離れる'], [1178, '再会・出生']] },
  { name: '中央湖の北岸', bounds: [-10, 0, 94], points: [[19531, '17が飲水'], [19677, '離れる'], [19718, '17が思い出す'], [20028, '同じ岸に戻る']] },
  { name: '旧版の再会時刻', bounds: [-16, -5, 90], points: [[30690, '場面開始'], [30773, '旧版の16が飲水'], [30831, '旧版の17が飲水'], [31152, '旧版で再会']] },
] as const;
const conditions = { '000': '持ち歩き学習前', '111': '場所の記憶なし', '111-recall': '場所の記憶あり' };
const colors = ['#89d2ff', '#ffc27c'];

function Trail({ condition, scene, index }: { condition: keyof typeof conditions; scene: number; index: number }) {
  const record = records[condition];
  const path = record.paths[scene];
  const frame = path[index];
  const [cx, cz, width] = scenes[scene].bounds;
  const scale = 300 / width;
  const x = (v: number) => 150 + (v - cx) * scale;
  const y = (v: number) => 150 - (v - cz) * scale;
  return <section>
    <header><strong>{conditions[condition]}</strong><span>距離 {frame.distance.toFixed(2)} · {frame.near ? '8以内' : '8超'}</span></header>
    <svg viewBox="0 0 300 300" role="img" aria-label={conditions[condition] + 'での16番と17番の足取り'}>
      {records.water.map(w => <circle key={w.x} cx={x(w.x)} cy={y(w.z)} r={w.r * scale} fill="#426779" />)}
      {scene === 1 && condition === '111-recall' && frame.tick >= 19491 &&
        <circle cx={x(0.08)} cy={y(4.695)} r={4 * scale} fill="#deffb81a" stroke="#deffb8" strokeDasharray="3 2" />}
      {frame.positions.map((p, i) => <g key={i}>
        <polyline fill="none" stroke={colors[i]} strokeWidth="2" opacity=".84" strokeLinejoin="round"
          points={path.slice(0, index + 1).map(({ positions }) => x(positions[i].x) + ',' + y(positions[i].z)).join(' ')} />
        <g transform={`translate(${x(p.x)} ${y(p.z)})`} fill={colors[i]} stroke="#14251f" strokeWidth="1.2">
          {i ? <path d="M0 -6 L6 0 L0 6 L-6 0Z" /> : <circle r="5" />}
        </g>
      </g>)}
    </svg>
    {frame.positions.map((p, i) => <div key={i} style={{ color: colors[i] }}>
      {i ? '◆ 17' : '● 16'} {BEHAVIOR_LABELS[p.state as CreatureBehaviorState]} ({p.x}, {p.z})
    </div>)}
    <p>1時間以上離れた後の再会 {record.long}回<br />うち同じ場所に戻った再会 {record.shared}回</p>
  </section>;
}

export default function SharedPaths() {
  const [compare, setCompare] = useState<'111' | '000'>('111');
  const [scene, setScene] = useState(1);
  const frames = records['111-recall'].paths[scene];
  const [cursor, setCursor] = useState<number>();
  const index = cursor ?? frames.findIndex(f => f.tick === scenes[scene].points[3][0]);
  return <>
    <div className="shared-paths__choices">
      {scenes.map(({ name }, i) => <button key={name} type="button" aria-pressed={i === scene}
        onClick={() => { setScene(i); setCursor(undefined); setCompare(i === 2 ? '000' : '111'); }}>{name}</button>)}
    </div>
    <label>比較対象 <select disabled={scene === 2} value={compare} onChange={e => setCompare(e.target.value === '111' ? '111' : '000')}>
      <option value="111">前回 · 3体残存</option><option value="000">旧版 · 18体残存</option>
    </select></label>
    <div className="shared-paths__maps">
      <Trail condition={compare} scene={scene} index={index} />
      <Trail condition="111-recall" scene={scene} index={index} />
    </div>
    <label>経過 {frames[index].tick.toLocaleString('ja-JP')} 分 · 約10分刻み
      <input type="range" min={0} max={frames.length - 1} value={index} onChange={e => setCursor(e.target.valueAsNumber)} />
    </label>
    <div className="shared-paths__choices">
      {scenes[scene].points.map(([t, text]) => <button key={t} type="button" aria-pressed={frames[index].tick === t}
        onClick={() => setCursor(frames.findIndex(f => f.tick === t))}>{text}</button>)}
    </div>
    {scene === 1 && <p>記憶ありの17番は、渇きが9.54軽くなった地点 (0.47, 4.26) を19,718分に思い出し、19,756分にその近くへ戻りました。</p>}
    <p>青い水面は湖と池。上が +z、右が +x。{scene === 1 && '破線は19,491分に2体がいた場所の中点から半径4。'}
      場面のボタンは{scene === 2 ? '旧版' : '記憶あり'}の出来事に合わせています。</p>
    <details><summary>集計の見方</summary>
      <p>54日間のうち、2体がつがいだった期間の集計です。60分以上距離8を超えてから8以内に戻ると再会。
        過去3日以内に一緒にいた地点の中点から両者とも8を超えて離れ、再会中に同時に半径4以内に入ると同じ場所への再訪と数えます。
        この中点は観測専用で、個体は自分の位置だけを覚えます。</p>
    </details>
  </>;
}
