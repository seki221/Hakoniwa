import type { Tree } from '../types/vegetation';
import type { GenerationRow } from '../simulation/generationObservation';

function rateLabel(group: GenerationRow['living']) {
  if (!group) return '—';
  const percentage = (rate: number) => Math.round(rate * 100);
  const range = group.min === group.max ? '' : `（${percentage(group.min)}〜${percentage(group.max)}）`;
  return `${percentage(group.sum / group.count)}%${range}`;
}

function GenerationTable({ name, rows }: { name: string; rows: GenerationRow[] }) {
  return <table className="observation-comparison">
    <caption>{name}</caption>
    <thead><tr><th>世代</th><th>現存 / 累計</th><th>出現時</th><th>現存</th></tr></thead>
    <tbody>{rows.map(({ generation, appeared, living }) => (
      <tr key={generation}>
        <th>{generation === 0 ? '初期' : generation}</th>
        <td>{living?.count ?? 0} / {appeared.count}</td>
        <td>{rateLabel(appeared)}</td>
        <td>{rateLabel(living)}</td>
      </tr>
    ))}</tbody>
  </table>;
}

export default function GenerationComparison({ plants, creatures, trees }: {
  plants: GenerationRow[];
  creatures: GenerationRow[];
  trees: Tree[];
}) {
  return <details className="observation-disclosure">
    <summary>世代に残った性質</summary>
    <p className="observation-note">基準は100%。数値は平均と範囲です。</p>
    <div className="observation-scroll">
      <GenerationTable name="木の成長率" rows={plants} />
      <GenerationTable name="生き物の代謝率" rows={creatures} />
    </div>
    <details className="observation-disclosure">
      <summary>木ごとの性質と蓄え</summary>
      <div className="observation-scroll">
        <table className="observation-comparison">
          <thead><tr><th>位置 (x, z)</th><th>世代</th><th>成長率</th><th>蓄え</th></tr></thead>
          <tbody>{trees.map(({ id, x, z, life }) => life && (
            <tr key={id}>
              <th>({x.toFixed(1)}, {z.toFixed(1)})</th>
              <td>{life.generation}</td>
              <td>{Math.round((life.growthRate ?? 1) * 100)}%</td>
              <td>{life.reserves.toFixed(2)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  </details>;
}
