import { useState } from 'react';
import type { CreatureState } from '../types/creature';
import type { ObservedCreature } from '../simulation/observation';
import { fruitHoldMinutes } from '../simulation/systems/fruitCarryExperience';

function choice(minutes: number) {
  return minutes ? `${minutes}分持つ` : 'すぐ食べる';
}

export function FruitCarryDetails({ creature }: { creature: CreatureState }) {
  const { heldItem, fruitCarryMemory: memory, lastFruitDecision: decision } = creature;
  if (!decision && !memory) return null;
  const last = memory?.last;
  return (
    <div className="creature-reason">
      <strong>木の実の持ち歩き</strong>
      {heldItem && <p>保持中 · 重さ {heldItem.weight} · 移動の追加消耗 {heldItem.extraCost.toFixed(2)}</p>}
      {last && <p>直近の結果 · {Math.round(last.minutes)}分後に{last.outcome === 'SPOILED' ? '腐敗' : '食べた'}
        <br />満腹度 +{last.gain.toFixed(1)} · 移動の追加消耗 {last.extraCost.toFixed(2)}</p>}
      {decision && <p>直近の判断 · 満腹度 {decision.satiety.toFixed(1)} で{choice(decision.minutes)}
        {decision.previous && (decision.previous === 'EATEN' ? '（持ち歩いて食べた後）' : '（腐らせた後）')}</p>}
      <p>今の経験で満腹度60なら · {choice(fruitHoldMinutes(memory, 60))}</p>
    </div>
  );
}

export default function FruitCarryComparison({ creatures, onSelect }: {
  creatures: ObservedCreature[];
  onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const experienced = creatures.filter(({ creature }) => creature.fruitCarryMemory);
  return (
    <details className="observation-disclosure" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>木の実の持ち歩きを比べる <span>{experienced.length}体</span></summary>
      {open && <>
        <p className="observation-note">持ち歩いた実を後で食べた回数と、持ったまま腐らせた回数です。名前を選ぶと実際の判断を追えます。</p>
        <p className="observation-note">右端は満腹度60で新しい実を拾うときの予測です。未経験なら80分持ちます。飲水や腐敗で早く手放すこともあります。</p>
        {experienced.length ? <div className="observation-scroll">
          <table className="observation-comparison">
            <thead><tr><th>個体</th><th>食べた</th><th>腐敗</th><th>予測</th></tr></thead>
            <tbody>{experienced.map(({ key, creature }) => {
              const memory = creature.fruitCarryMemory;
              return <tr key={key}>
                <th><button type="button" onClick={() => onSelect(key)}>{creature.name}</button></th>
                <td>{memory?.meals}</td><td>{memory?.spoiled}</td>
                <td>{choice(fruitHoldMinutes(memory, 60))}</td>
              </tr>;
            })}</tbody>
          </table>
        </div> : <p className="observation-note">生きている個体の中に、この経験をした個体はまだいません。</p>}
      </>}
    </details>
  );
}
