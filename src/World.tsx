import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import type { Mesh } from 'three';
import { Field } from './Field';
import { Physics } from '@react-three/rapier';
import {
  ConnectionOverlay,
  type ConnectionStatus,
} from './components/ConnectionOverlay';
import SimulationScene from './scene/SimulationScene';
import { updateGroundWetness } from './scene/groundWetness';
import DistantTerrain from './components/DistantTerrain';
import ObservationCamera from './components/ObservationCamera';
import { ensureAnonymousSession } from './lib/auth';
import { cloneWorldForSave, loadOrCreateWorld, saveWorldWithHistory } from './lib/worldPersistence';
import { createSaveCoordinator } from './lib/saveCoordinator';
import { readPauseSession, writePauseSession } from './lib/pauseSession';
import { collectCreatureHistory, type CreatureHistoryChange } from './simulation/creatureHistory';
import { createInitialWorld, createPlantExperiment } from './simulation/createInitialWorld';
import { createPlantReplay, REPLAY_STEP_SECONDS, type PlantReplay, type ReplayMode } from './simulation/plantReplay';
import { stepPlantComparison, stepWorld } from './simulation/stepWorld';
import { LEGACY_FIELD_LIMIT } from './simulation/systems/space';
import { formatError } from './lib/errors';
import type { WorldState } from './types/world';
import type { Tree } from './types/vegetation';
import ObservationHud from './components/ObservationHud';
import CreatureInspector, { CreatureInspectorPanel } from './components/CreatureInspector';
import { createWorldObserver, type InspectionSelection, type WorldObserver } from './simulation/observation';

const SAVE_INTERVAL_MILLISECONDS = 30_000;
type HistorySave = { world: WorldState; changes: CreatureHistoryChange[] };

type WorldSceneProps = {
  initialWorld: WorldState;
  initialPaused: boolean;
  replay?: PlantReplay;
  mode: ReplayMode;
  worldId: number | null;
  onSaveStatusChange: (status: ConnectionStatus, errorMessage?: string) => void;
  onSaveReadyChange: (ready: boolean) => void;
  saveActionsRef: React.RefObject<{ retry: () => void; resume: () => boolean; pauseAndSave: () => void } | null>;
  observer: WorldObserver;
  selection: InspectionSelection | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onPin: () => void;
  onClose: () => void;
  onEnter: () => void;
  onLeave: () => void;
  focusTree: { x: number; z: number } | null;
};

function WorldScene({
  initialWorld, initialPaused, replay, mode,
  worldId,
  onSaveStatusChange, onSaveReadyChange, saveActionsRef,
  observer, selection, onHover, onSelect, onPin, onClose, onEnter, onLeave, focusTree,
}: WorldSceneProps) {
  const [world, setWorld] = useState(initialWorld);
  const currentWorld = useRef(initialWorld);
  const [initialControl] = useState(() => initialWorld.plantEcology ? { ...initialWorld, creatures: [] } : null);
  const plantControl = useRef<WorldState | null>(initialControl);
  const coordinator = useRef<ReturnType<typeof createSaveCoordinator<HistorySave>> | null>(null);
  const pendingHistory = useRef<CreatureHistoryChange[]>([]);
  const distantTerrain = useRef<Mesh>(null);
  const groundWetness = useRef(0);
  const accumulated = useRef(0);
  const lastBatchRender = useRef(0);
  const pendingRender = useRef(false);

  useFrame((_, delta) => {
    if (document.hidden || (worldId !== null && !coordinator.current) || coordinator.current?.isPaused()) return;
    const fastForward = !!replay && typeof mode === 'number';
    if (replay) {
      if (mode === 'pause' || (fastForward && currentWorld.current.time.tick >= mode)) {
        if (pendingRender.current) {
          pendingRender.current = false;
          observer.publish();
          setWorld(currentWorld.current);
        }
        return;
      }
      if (!fastForward) {
        accumulated.current += Math.min(delta, REPLAY_STEP_SECONDS);
        if (accumulated.current < REPLAY_STEP_SECONDS) return;
        accumulated.current -= REPLAY_STEP_SECONDS;
      }
    }

    const dt = replay ? REPLAY_STEP_SECONDS : Math.min(delta, 0.1);
    const deadline = fastForward ? performance.now() + 6 : 0;
    // Keep every action and observation, but yield regularly to pointer and keyboard events.
    let more;
    do {
      const previous = currentWorld.current;
      const control = plantControl.current;
      const comparison = control && (replay
        ? replay.step(previous, control)
        : stepPlantComparison(previous, control, dt));
      const { world: next, deaths } = comparison ?? stepWorld(previous, dt);
      if (comparison) plantControl.current = comparison.control;
      groundWetness.current = updateGroundWetness(
        groundWetness.current, previous.weather, dt * previous.time.speed,
      );
      currentWorld.current = next;
      if (worldId !== null) {
        const changes = collectCreatureHistory(previous, next, deaths);
        if (changes.length) {
          pendingHistory.current.push(...changes);
          coordinator.current?.request();
        }
      }
      more = fastForward && next.time.tick < mode && performance.now() < deadline;
      observer.record(next, deaths, plantControl.current?.plantEcology, replay ? (more ? 'batch' : 'end') : undefined);
    } while (more);
    if (replay) {
      // Limit expensive scene/DOM updates, including React's development profiling.
      const now = performance.now();
      pendingRender.current = fastForward && currentWorld.current.time.tick < mode
        && now - lastBatchRender.current < 250;
      if (pendingRender.current) return;
      lastBatchRender.current = now;
      observer.publish();
    }
    setWorld(currentWorld.current);
  });

  useEffect(() => {
    if (worldId === null) return;
    let savedTick = currentWorld.current.time.tick;
    const instance = createSaveCoordinator({
      initialPaused,
      persistPause: (paused) => writePauseSession(worldId, paused),
      current: () => ({ world: currentWorld.current, changes: pendingHistory.current }),
      version: (value) => value.world.time.tick,
      snapshot: (value) => ({ world: cloneWorldForSave(value.world), changes: structuredClone(value.changes) }),
      save: async (value) => {
        await saveWorldWithHistory(worldId, savedTick, value.world, value.changes);
        savedTick = value.world.time.tick;
        pendingHistory.current.splice(0, value.changes.length);
      },
      changed: (phase, error) => {
        const statuses: Record<typeof phase, ConnectionStatus> = {
          saved: 'SAVED', saving: 'SAVING', pausing: 'PAUSING', failed: 'SAVE_ERROR', conflict: 'SAVE_CONFLICT', 'paused-saved': 'PAUSED_SAVED',
        };
        onSaveStatusChange(statuses[phase], error ? formatError(error) : undefined);
      },
    });
    coordinator.current = instance;
    saveActionsRef.current = {
      ...instance,
      pauseAndSave: () => {
        instance.pauseAndSave();
        observer.record(currentWorld.current, [], undefined, 'end');
        observer.publish();
        setWorld(currentWorld.current);
      },
    };
    onSaveReadyChange(true);
    const intervalId = window.setInterval(() => { if (!document.hidden) instance.request(); }, SAVE_INTERVAL_MILLISECONDS);
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (instance.isPaused() && instance.hasUnsavedChanges()) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => { window.clearInterval(intervalId); window.removeEventListener('beforeunload', onBeforeUnload); instance.dispose(); coordinator.current = null; saveActionsRef.current = null; onSaveReadyChange(false); };
  }, [initialPaused, onSaveReadyChange, onSaveStatusChange, observer, saveActionsRef, worldId]);

  return (
    <>
      <ObservationCamera waterBasins={world.waterBasins} distantTerrain={distantTerrain} focusTree={focusTree} />
      <Physics gravity={[0, -9.81, 0]}>
        <Field waterBasins={world.waterBasins} wetness={groundWetness} />
      </Physics>
      <DistantTerrain ref={distantTerrain} waterBasins={world.waterBasins} wetness={groundWetness} />
      <SimulationScene world={world} onCreatureHover={onHover} onCreatureSelect={onSelect} />
      {selection && <CreatureInspector creatures={world.creatures} observer={observer} selection={selection}
        onPin={onPin} onClose={onClose} onEnter={onEnter} onLeave={onLeave} />}
    </>
  );
}

export default function World() {
  const experiment = new URLSearchParams(window.location.search).get('world') === 'plant-experiment';
  const [mode, setMode] = useState<ReplayMode>('play');
  const [focusTree, setFocusTree] = useState<{ x: number; z: number } | null>(null);
  const focusOnTree = useCallback((tree: Tree) => setFocusTree({ x: tree.x, z: tree.z }), []);
  const [loadedWorld, setLoadedWorld] = useState<{
    id: number | null;
    state: WorldState;
    paused: boolean;
    replay?: PlantReplay;
    observer: WorldObserver;
  } | null>(() => {
    if (!experiment) return null;
    const seed = new URLSearchParams(window.location.search).get('seed');
    const replay = seed === '97' || seed === '42' ? createPlantReplay(Number(seed)) : undefined;
    const state = replay?.initial ?? createPlantExperiment();
    return { id: null, state, paused: false, replay, observer: createWorldObserver(state) };
  });
  const [selection, setSelection] = useState<InspectionSelection | null>(null);
  const hoverTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('CONNECTING');
  const [connectionError, setConnectionError] = useState<string>();
  const [saveReady, setSaveReady] = useState(false);
  const saveActionsRef = useRef<{ retry: () => void; resume: () => boolean; pauseAndSave: () => void } | null>(null);

  useEffect(() => {
    if (experiment) return;
    let isActive = true;

    const connect = async () => {
      try {
        const user = await ensureAnonymousSession();
        const loaded = await loadOrCreateWorld(user, createInitialWorld);
        const paused = readPauseSession(loaded.worldId);

        if (isActive) {
          setLoadedWorld({ id: loaded.worldId, state: loaded.world, paused, observer: createWorldObserver(loaded.world) });
          setConnectionStatus(paused ? 'PAUSED_SAVED' : 'READY');
        }
      } catch (error) {
        if (isActive) {
          setConnectionStatus('ERROR');
          setConnectionError(
            formatError(error),
          );
        }
      }
    };

    void connect();
    return () => {
      isActive = false;
    };
  }, [experiment]);

  const handleSaveStatusChange = useCallback(
    (status: ConnectionStatus, errorMessage?: string) => {
      setConnectionStatus(status);
      setConnectionError(errorMessage);
    },
    [],
  );

  const cancelHoverClose = useCallback(() => {
    if (hoverTimeout.current !== null) {
      clearTimeout(hoverTimeout.current);
      hoverTimeout.current = null;
    }
  }, []);
  const closeInspector = useCallback(() => {
    cancelHoverClose();
    setSelection(null);
  }, [cancelHoverClose]);
  const leaveInspector = useCallback(() => {
    cancelHoverClose();
    hoverTimeout.current = setTimeout(() => setSelection((previous) => previous?.pinned ? previous : null), 180);
  }, [cancelHoverClose]);
  const hoverCreature = useCallback((id: string | null) => {
    if (id === null) { leaveInspector(); return; }
    cancelHoverClose();
    const key = loadedWorld?.observer.getKey(id);
    if (key) setSelection((previous) => previous?.pinned ? previous : { key, pinned: false });
  }, [cancelHoverClose, leaveInspector, loadedWorld]);
  const selectKey = useCallback((key: string) => {
    cancelHoverClose();
    setSelection({ key, pinned: true });
  }, [cancelHoverClose]);
  const selectCreature = useCallback((id: string) => {
    const key = loadedWorld?.observer.getKey(id);
    if (key) selectKey(key);
  }, [loadedWorld, selectKey]);
  const pinInspector = useCallback(() => {
    cancelHoverClose();
    setSelection((previous) => previous ? { ...previous, pinned: !previous.pinned } : null);
  }, [cancelHoverClose]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') closeInspector(); };
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); cancelHoverClose(); };
  }, [cancelHoverClose, closeInspector]);

  return (
    <div className="world-shell">
      {loadedWorld && (
        <Canvas
          shadows
          onPointerMissed={closeInspector}
          style={{ display: 'block' }}
          camera={{
            position: (loadedWorld.state.fieldLimit ?? LEGACY_FIELD_LIMIT) > LEGACY_FIELD_LIMIT
              ? [42, 60, 42]
              : [5, 5, 5],
            fov: 50,
            near: 0.1,
            far: 2000,
          }}
        >
          <WorldScene
            initialWorld={loadedWorld.state} initialPaused={loadedWorld.paused} replay={loadedWorld.replay} mode={mode}
            worldId={loadedWorld.id} focusTree={focusTree}
            onSaveStatusChange={handleSaveStatusChange}
            onSaveReadyChange={setSaveReady}
            saveActionsRef={saveActionsRef}
            observer={loadedWorld.observer} selection={selection}
            onHover={hoverCreature} onSelect={selectCreature} onPin={pinInspector} onClose={closeInspector}
            onEnter={cancelHoverClose} onLeave={leaveInspector}
          />
        </Canvas>
      )}
      {loadedWorld ? (
        <ObservationHud seed={loadedWorld.replay?.seed} mode={mode} onMode={setMode} worldId={loadedWorld.id}
          observer={loadedWorld.observer} status={connectionStatus} errorMessage={connectionError} onSelect={selectKey} onFocusTree={focusOnTree}
          onRetrySave={() => saveActionsRef.current?.retry()} onResumeWorld={() => saveActionsRef.current?.resume()}
          onPauseSave={() => saveActionsRef.current?.pauseAndSave()} saveReady={saveReady} />
      ) : (
        <aside className="observation-hud" aria-label="箱庭の接続">
          <ConnectionOverlay status={connectionStatus} errorMessage={connectionError} />
          <a className="observation-world-link" href="?world=plant-experiment">植物の実験世界を開く</a>
        </aside>
      )}
      {loadedWorld && selection?.pinned && (
        <div className="creature-inspector-pinned">
          <CreatureInspectorPanel observer={loadedWorld.observer} selection={selection} onPin={pinInspector}
            onClose={closeInspector} onEnter={cancelHoverClose} onLeave={leaveInspector} />
        </div>
      )}
    </div>
  );
}
