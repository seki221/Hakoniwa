import { WorldSaveConflict } from './errors';

export type SavePhase = 'saved' | 'saving' | 'pausing' | 'failed' | 'conflict' | 'paused-saved';

type Options<T> = {
  current: () => T;
  version: (value: T) => number;
  snapshot: (value: T) => T;
  save: (value: T) => Promise<void>;
  changed: (phase: SavePhase, error?: unknown) => void;
  initialPaused?: boolean;
  persistPause?: (paused: boolean) => void;
};

/** Serializes saves and retains the exact failed request until it is confirmed. */
export function createSaveCoordinator<T>(options: Options<T>) {
  let savedVersion = options.version(options.current());
  let failed: T | undefined;
  let paused = options.initialPaused ?? false;
  let pauseMarkerFailed = false;
  let conflict = false;
  let busy = false;
  let requested = false;
  let disposed = false;
  const publish = (phase: SavePhase, error?: unknown) => {
    if (!disposed) options.changed(phase, error);
  };

  function confirmPaused() {
    if (disposed) return;
    try {
      options.persistPause?.(true);
      pauseMarkerFailed = false;
      publish('paused-saved');
    } catch (error) {
      pauseMarkerFailed = true;
      publish('failed', error);
    }
  }

  async function flush(retry = false): Promise<void> {
    if (disposed || busy || conflict || (paused && !retry)) return;
    if (!failed && options.version(options.current()) === savedVersion) return;
    busy = true;
    requested = false;
    publish(paused ? 'pausing' : 'saving');
    try {
      do {
        const value = failed ?? options.snapshot(options.current());
        failed = value;
        await options.save(value);
        savedVersion = options.version(value);
        failed = undefined;
        // A retry must also save any changes made while the failed request was in flight.
        if (paused && options.version(options.current()) !== savedVersion) continue;
        if (!paused && requested && options.version(options.current()) !== savedVersion) {
          requested = false;
          continue;
        }
        break;
      } while (!disposed);
      if (paused) confirmPaused();
      else publish('saved');
    } catch (error) {
      // Snapshot the in-flight value before awaiting; do not replace it on retry.
      paused = true;
      conflict = error instanceof WorldSaveConflict;
      publish(conflict ? 'conflict' : 'failed', error);
    } finally {
      busy = false;
    }
  }

  return {
    pauseAndSave() {
      if (disposed || paused || conflict) return;
      paused = true;
      if (busy) {
        publish('pausing');
      } else if (options.version(options.current()) === savedVersion && !failed) {
        confirmPaused();
      } else {
        void flush(true);
      }
    },
    request() {
      if (busy) { requested = true; return; }
      void flush();
    },
    retry() {
      if (paused && !busy && !conflict && !failed && options.version(options.current()) === savedVersion) confirmPaused();
      else void flush(true);
    },
    resume() {
      if (!paused || busy || conflict || failed || pauseMarkerFailed || options.version(options.current()) !== savedVersion) return false;
      try {
        options.persistPause?.(false);
      } catch (error) {
        pauseMarkerFailed = true;
        publish('failed', error);
        return false;
      }
      paused = false;
      publish('saved');
      return true;
    },
    isPaused: () => paused,
    hasUnsavedChanges: () => busy || failed !== undefined || pauseMarkerFailed || options.version(options.current()) !== savedVersion,
    dispose() { disposed = true; },
  };
}
