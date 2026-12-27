import CreatureLayer from '../components/CreatureLayer';
import GrassLayer from '../components/GrassLayer';
import WeatherCloudLayer from '../components/WeatherCloudLayer';
import WaterSourceLayer from '../components/WaterSourceLayer';
import { AnimatedSky } from '../simulation/AnimatedSky';
import type { WorldState } from '../types/world';
import PlantFoodLayer from '../components/PlantFoodLayer';
import RestAreaLayer from '../components/RestAreaLayer';
import PrecipitationLayer from '../components/PrecipitationLayer';
import DistantTerrain from '../components/DistantTerrain';

type SimulationSceneProps = {
  world: WorldState;
  onCreatureHover: (id: string | null) => void;
  onCreatureSelect: (id: string) => void;
};

export default function SimulationScene({ world, onCreatureHover, onCreatureSelect }: SimulationSceneProps) {
  return (
    <>
      <AnimatedSky time={world.time} />
      <WeatherCloudLayer weather={world.weather} />
      <DistantTerrain waterBasins={world.waterBasins} />
      <PrecipitationLayer weather={world.weather} />
      <GrassLayer grassBlades={world.grassBlades} />
      <PlantFoodLayer plantFoods={world.plantFoods} />
      {world.restAreas && <RestAreaLayer areas={world.restAreas} waterBasins={world.waterBasins} />}
      <CreatureLayer creatures={world.creatures} onHover={onCreatureHover} onSelect={onCreatureSelect} />
      <WaterSourceLayer waterBasins={world.waterBasins} waterSources={world.waterSources} />
    </>
  );
}
