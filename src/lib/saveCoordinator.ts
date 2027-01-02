import { WorldSaveConflict } from './errors';

export type SavePhase = 'saved' | 'saving' | 'failed' | 'conflict' | 'paused-saved';

type Options<T> = {
  current: () => T;
  version: (value: T) => number;
  snapshot: (value: T) => T;
  save: (value: T) => Promise<void>;
  changed: (phase: SavePhase, error?: unknown) => void;
};

/** Serializes saves and retains the exact failed request until it is confirmed. */
export function createSaveCoordinator<T>(options: Options<T>) {
  let savedVersion = options.version(options.current());
  let failed: T | undefined;
  let paused = false;
  let conflict = false;
  let busy = false;
  let requested = false;
  let disposed = false;
  const publish = (phase: SavePhase, error?: unknown) => {
    if (!disposed) options.changed(phase, error);
  };

  async function flush(retry = false): Promise<void> {
    if (disposed || busy || conflict || (paused && !retry)) return;
    if (!failed && options.version(options.current()) === savedVersion) return;
    busy = true;
    requested = false;
    publish('saving');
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
      publish(paused ? 'paused-saved' : 'saved');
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
    request() {
      if (busy) { requested = true; return; }
      void flush();
    },
    retry() { void flush(true); },
    resume() {
      if (!paused || busy || conflict || failed || options.version(options.current()) !== savedVersion) return false;
      paused = false;
      publish('saved');
      return true;
    },
    isPaused: () => paused,
    dispose() { disposed = true; },
  };
}
