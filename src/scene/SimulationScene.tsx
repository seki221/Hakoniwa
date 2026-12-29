import CreatureLayer from '../components/CreatureLayer';
import GrassLayer from '../components/GrassLayer';
import WaterSourceLayer from '../components/WaterSourceLayer';
import { AnimatedSky } from '../simulation/AnimatedSky';
import type { WorldState } from '../types/world';
import PlantFoodLayer from '../components/PlantFoodLayer';
import TreeLayer from '../components/TreeLayer';
import RestAreaLayer from '../components/RestAreaLayer';
import SettlementLayer from '../components/SettlementLayer';
import PrecipitationLayer from '../components/PrecipitationLayer';

type SimulationSceneProps = {
  world: WorldState;
  onCreatureHover: (id: string | null) => void;
  onCreatureSelect: (id: string) => void;
};

export default function SimulationScene({ world, onCreatureHover, onCreatureSelect }: SimulationSceneProps) {
  return (
    <>
      <AnimatedSky time={world.time} weather={world.weather} />
      <PrecipitationLayer weather={world.weather} trees={world.trees} restAreas={world.restAreas}
        waterBasins={world.waterBasins} />
      <SettlementLayer resources={world.resources} restAreas={world.restAreas} trees={world.trees}
        waterBasins={world.waterBasins} />
      {world.trees && <TreeLayer trees={world.trees} waterBasins={world.waterBasins} />}
      <GrassLayer grassBlades={world.grassBlades} />
      <PlantFoodLayer plantFoods={world.plantFoods} trees={world.trees} seeds={world.plantEcology?.seeds}
        waterBasins={world.waterBasins} />
      {world.restAreas && <RestAreaLayer areas={world.restAreas} waterBasins={world.waterBasins} />}
      <CreatureLayer creatures={world.creatures} restAreas={world.restAreas}
        onHover={onCreatureHover} onSelect={onCreatureSelect} />
      <WaterSourceLayer waterBasins={world.waterBasins} waterSources={world.waterSources} time={world.time} weather={world.weather} />
    </>
  );
}
