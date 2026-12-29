import { useState } from 'react';
import type { PlantEcology, SeedRoute, Tree } from '../types/vegetation';
import type { WorldState } from '../types/world';
import { LEGACY_FIELD_LIMIT } from '../simulation/systems/space';
import { MAX_GERMINATION_SITES } from '../simulation/systems/plantEcology';

const ROUTES: { route: SeedRoute; label: string }[] = [
  { route: 'FALLEN', label: '木から落ちた実' },
  { route: 'CARRIED', label: '運ばれた実' },
  { route: 'EATEN', label: '食べられた実' },
];

function GerminationMap({ label, ecology, founders, fieldLimit, waterBasins }: {
  label: string;
  ecology: PlantEcology;
  founders: Tree[];
  fieldLimit: number;
  waterBasins: WorldState['waterBasins'];
}) {
  const plot = (x: number, z: number) => ({
    left: `${(x / fieldLimit + 1) * 50}%`,
    top: `${(z / fieldLimit + 1) * 50}%`,
  });
  const sites = ecology.germinationSites;
  const animalSites = sites.filter(({ route }) => route !== 'FALLEN').length;
  const farthest = sites.reduce((distance, site) => Math.max(distance, site.distanceFromParent), 0);
  return (
    <div className="plant-comparison__column">
      <strong>{label}</strong>
      <div className="plant-comparison__map" aria-hidden="true">
        {waterBasins.map(({ id, position, size }) => (
          <i key={id} className="plant-comparison__water" style={{
            ...plot(position.x, position.z),
            width: `${size[0] / (2 * fieldLimit) * 100}%`,
            height: `${size[1] / (2 * fieldLimit) * 100}%`,
          }} />
        ))}
        {founders.map(({ id, x, z }) =>
          <i key={id} className="plant-comparison__founder" style={plot(x, z)} />)}
        {sites.map(({ id, x, z, route }) =>
          <i key={id} className={`plant-comparison__dot plant-comparison__dot--${route}`} style={plot(x, z)} />)}
      </div>
      <span>発芽 {ecology.germinations} · 生き物経由 {animalSites}</span>
      <span>親木から最遠 {sites.length ? farthest.toFixed(1) : '—'}</span>
    </div>
  );
}

export default function PlantComparison({ world, control }: { world: WorldState; control: PlantEcology }) {
  const [founders] = useState(() => (world.trees ?? []).filter((tree) => tree.life?.generation === 0));
  const ecology = world.plantEcology;
  if (!ecology) return null;
  const fieldLimit = world.fieldLimit ?? LEGACY_FIELD_LIMIT;
  const showLimit = Math.max(ecology.germinations, control.germinations) > MAX_GERMINATION_SITES;
  return (
    <details className="observation-disclosure" open>
      <summary>発芽した場所を比べる</summary>
      <div className="plant-comparison">
        <GerminationMap label="生き物あり" ecology={ecology} founders={founders}
          fieldLimit={fieldLimit} waterBasins={world.waterBasins} />
        <GerminationMap label="生き物なし" ecology={control} founders={founders}
          fieldLimit={fieldLimit} waterBasins={world.waterBasins} />
      </div>
      <div className="plant-comparison__legend">
        <span><i className="plant-comparison__founder" /> 最初の木</span>
        {ROUTES.map(({ route, label }) => (
          <span key={route}><i className={`plant-comparison__dot plant-comparison__dot--${route}`} /> {label}</span>
        ))}
      </div>
      <p className="observation-note">
        同じ地形と天気で比較。色のついた点は苗が発芽した位置で、成長や枯死のあとも残ります。
        {showLimit && `地図と生き物経由・最遠の集計は、直近${MAX_GERMINATION_SITES}件です。`}
      </p>
    </details>
  );
}
