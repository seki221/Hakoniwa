import type { WorldState } from '../types/world';
import { createPlantExperiment } from './createInitialWorld';
import { randomStream, withRandomSource } from './random';
import { stepWorld } from './stepWorld';
import { updateWeather } from './systems/Weather';

export const REPLAY_STEP_SECONDS = 0.1;
export const STEPS_PER_DAY = 1440; // One game minute per step in the experiment.

// Keep the same three streams as the 54-day grass comparison. The plant-only
// control shares the trial weather but never consumes any of the trial's draws.
export function createPlantReplay(seed: number, sharedPlaces: 'off' | 'record' | 'recall' = 'recall') {
  const initial = withRandomSource(randomStream(seed), createPlantExperiment);
  const weatherRandom = randomStream(seed + 1);
  const actions = randomStream(seed + 2);
  const controlActions = randomStream(seed + 3);
  const dt = REPLAY_STEP_SECONDS;
  return {
    seed, initial,
    step(world: WorldState, control: WorldState) {
      const weather = withRandomSource(weatherRandom, () => updateWeather(world.weather, dt * world.time.speed));
      const trial = withRandomSource(actions, () => stepWorld(world, dt, weather, sharedPlaces));
      const plants = withRandomSource(controlActions, () => stepWorld(control, dt, weather));
      return { ...trial, control: plants.world };
    },
  };
}

export type PlantReplay = ReturnType<typeof createPlantReplay>;

// A numeric target advances to that exact tick, then stays paused.
export type ReplayMode = 'play' | 'pause' | number;
