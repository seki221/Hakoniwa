// Only synchronous simulation calls share this scope. Never replace the browser's Math.random.
let source = () => Math.random();

export const simulationRandom = () => source();

export function withRandomSource<T>(next: () => number, run: () => T): T {
  const previous = source;
  source = next;
  try {
    return run();
  } finally {
    source = previous;
  }
}

export function randomStream(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}
