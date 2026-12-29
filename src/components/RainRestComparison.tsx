import { useState } from 'react';
import { formatRainPlace, formatWorldTime, type ObservedCreature } from '../simulation/observation';
import { isLowExposure } from '../simulation/systems/rainExperience';

export default function RainRestComparison({ creatures, onSelect }: {
  creatures: ObservedCreature[];
  onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="observation-disclosure" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>雨宿りの経験を比べる</summary>
      {open && <div className="observation-scroll">
        <table className="observation-comparison">
          <thead><tr><th>個体</th><th>濡れ</th><th>濡れにくい地点</th><th>最後の雨宿り</th></tr></thead>
          <tbody>{creatures.map(({ key, creature, rainStops }) => {
            const experience = creature.rainExperience;
            const stop = rainStops[0];
            return <tr key={key}>
              <th><button type="button" onClick={() => onSelect(key)}>{creature.name}</button></th>
              <td>{Math.round((experience?.wetness ?? 0) * 100)}%</td>
              <td>{experience?.places.filter(isLowExposure).length ?? 0}</td>
              <td>{stop ? <>{formatRainPlace(stop)}<br />{formatWorldTime(stop.time)}</> : '未経験'}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </details>
  );
}
