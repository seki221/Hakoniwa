import { useState } from 'react';
import type { ObservedCreature } from '../simulation/observation';
import { foragingBonuses } from '../simulation/systems/foragingExperience';

export default function ForagingComparison({ creatures, onSelect }: {
  creatures: ObservedCreature[];
  onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="observation-disclosure" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>採食の経験を比べる</summary>
      {open && <>
        <p className="observation-note">草と木の実を同じ距離に置き、満腹度を30とした場合の予測。数値は実際に食べたときの満腹度の平均増加量です。</p>
        <div className="observation-scroll">
          <table className="observation-comparison">
            <thead><tr><th>個体</th><th>草</th><th>木の実</th><th>予測</th></tr></thead>
            <tbody>{creatures.map(({ key, creature }) => {
              const memory = creature.tasteMemory;
              const bonus = foragingBonuses(memory, 30);
              const predicted = bonus.GRASS === bonus.FRUIT ? '同順位' : bonus.GRASS > bonus.FRUIT ? '草' : '木の実';
              return <tr key={key}>
                <th><button onClick={() => onSelect(key)}>{creature.name}</button></th>
                <td>{memory?.GRASS?.meanGain.toFixed(1) ?? '未経験'}</td>
                <td>{memory?.FRUIT?.meanGain.toFixed(1) ?? '未経験'}</td>
                <td>{predicted}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </>}
    </details>
  );
}
