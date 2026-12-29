import type { CreatureState } from '../types/creature';
import type { RestArea } from '../types/restArea';
import { getRestAppearance } from '../simulation/observation';
import { CREATURE_RADIUS } from '../simulation/systems/space';
import { getCreatureScale } from '../simulation/systems/lifeCycle';
import { ResourceModel } from './SettlementLayer';

type CreatureLayerProps = {
  creatures: CreatureState[];
  restAreas?: RestArea[];
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
};

const getCreatureColor = (creature: CreatureState, restAreas?: RestArea[]): string => {
  const rest = getRestAppearance(creature, restAreas);
  if (rest) return rest.color;

  if (creature.state === 'DRINKING') {
    return '#5ba7d1';
    // 鈍い青系
  }

  if (creature.state === 'HEADING_TO_WATER') {
    return '#c9a24d';
    // 深い黄系
  }

  if (creature.state === 'EATING') {
    return '#79a857';
  }

  if (creature.state === 'HEADING_TO_FOOD') {
    return '#a6b95f';
  }

  return '#b3976d';
  // 灰みの橙系
};

export default function CreatureLayer({ creatures, restAreas, onHover, onSelect }: CreatureLayerProps) {
  return (
    <group>
      {creatures.map((creature) => (
        <mesh key={creature.id} position={creature.position} scale={getCreatureScale(creature)}
          onPointerOver={(event) => { event.stopPropagation(); onHover(creature.id); }}
          onPointerOut={() => onHover(null)}
          onClick={(event) => { event.stopPropagation(); onSelect(creature.id); }}>
          <sphereGeometry args={[CREATURE_RADIUS]} />
          <meshStandardMaterial color={getCreatureColor(creature, restAreas)} />
          {creature.cargo && (
            <group position={[0, CREATURE_RADIUS - 0.04, 0]} scale={0.7}>
              <ResourceModel kind={creature.cargo} />
            </group>
          )}
          {creature.carriedFruit && (
            <mesh position={[0.42, CREATURE_RADIUS - 0.03, 0]} raycast={() => null}>
              <sphereGeometry args={[0.19, 8, 6]} />
              <meshStandardMaterial color={creature.carriedFruit.food.color} roughness={0.8} />
            </mesh>
          )}
        </mesh>
      ))}
    </group>
  );
}
