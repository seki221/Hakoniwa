import { useState } from 'react';
import type { Tree } from '../types/vegetation';
import type { RestArea } from '../types/restArea';
import { BEHAVIOR_LABELS, getRestAppearance, type ObservedCreature } from '../simulation/observation';
import { TREE_CANOPY_RADIUS } from '../simulation/systems/rainShelter';
import { getTreeSize } from '../simulation/systems/treeGrowth';

type Props = {
  trees: Tree[];
  creatures: ObservedCreature[];
  areas?: RestArea[];
  onFocus: (tree: Tree) => void;
  onSelect: (key: string) => void;
};

export default function TreeObservation({ trees, creatures, areas, onFocus, onSelect }: Props) {
  const [selectedId, setSelectedId] = useState('');
  const tree = trees.find((item) => item.id === selectedId);
  const crownScale = (item: Tree) => (item.life?.growth ?? 1) * getTreeSize(item).crown;
  const radius = tree ? TREE_CANOPY_RADIUS * crownScale(tree) + 2 : 0;
  const nearby = tree ? creatures.filter(({ creature }) =>
    Math.hypot(creature.position.x - tree.x, creature.position.z - tree.z) <= radius) : [];

  return (
    <details className="observation-disclosure tree-observation">
      <summary>木を観察 <span>{trees.length}</span></summary>
      <label>
        木を選ぶ
        <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
          <option value="">選択してください</option>
          {trees.map((item) => (
            <option key={item.id} value={item.id}>
              {item.id} · 樹冠 {crownScale(item).toFixed(2)}倍
            </option>
          ))}
          {selectedId && !tree && <option value={selectedId}>{selectedId} · 枯死</option>}
        </select>
      </label>
      {tree ? <>
        <p>樹齢 {((tree.life?.age ?? 0) / 1440).toFixed(2)}日 · 樹冠 {crownScale(tree).toFixed(2)}倍</p>
        <button type="button" onClick={() => onFocus(tree)}>この木を見る</button>
        <p>近くの個体 {nearby.length}体 · 樹冠の端から2以内</p>
        <div className="observation-scroll observation-roster">
          {nearby.map(({ key, creature }) => (
            <button type="button" key={key} onClick={() => onSelect(key)}>
              <span>{creature.name}{creature.name !== creature.id && ` · ${creature.id}`}</span>
              <small>{getRestAppearance(creature, areas)?.label ?? BEHAVIOR_LABELS[creature.state]}</small>
            </button>
          ))}
        </div>
      </> : selectedId ? <p>この木は枯れました。</p> : <p>木を選ぶと成長と周囲の個体を確認できます。</p>}
    </details>
  );
}
