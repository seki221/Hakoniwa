import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const temp = await mkdtemp(join(tmpdir(), 'hakoniwa-navigation-'));
const systems = `${process.cwd()}/src/simulation/systems`;
const bundle = await rolldown({
  input: 'navigation-test',
  platform: 'node',
  plugins: [{
    name: 'navigation-test',
    resolveId(id) { if (id === 'navigation-test') return '\0navigation-test'; },
    load(id) {
      if (id === '\0navigation-test') return `
        export { createInitialWorld } from '${systems}/../createInitialWorld.ts';
        export { getXZDistance, getCreatureHeightAtPosition, getWaterBasinInteractionDistance } from '${systems}/space.ts';
        export { updateCreatureMovingTowardPosition, updateWanderingCreature } from '${systems}/movement.ts';
        export { updateCreatureWaterBehavior, shouldCreatureSeekWater } from '${systems}/waterSeeking.ts';
      `;
    },
  }],
});

try {
  const file = join(temp, 'navigation.mjs');
  await bundle.write({ file, format: 'esm' });
  const {
    createInitialWorld, getXZDistance, getCreatureHeightAtPosition, getWaterBasinInteractionDistance,
    updateCreatureMovingTowardPosition, updateWanderingCreature, updateCreatureWaterBehavior, shouldCreatureSeekWater,
  } = await import(pathToFileURL(file));

  const world = createInitialWorld();
  const initial = world.creatures[0];
  const Vector = initial.position.constructor;
  const adult = {
    ...initial, age: 1200, thirst: 0, position: new Vector(-6, 0, 0), velocity: new Vector(),
    wanderDirection: new Vector(1, 0, 0), wanderTimer: 10,
  };
  const center = new Vector();
  const tree = { id: 'tree', x: 0, z: 0 };
  const rock = { id: 'rock', kind: 'STONE', x: 0, z: 0 };
  const lake = { ...world.waterBasins[0], position: center, size: [20, 20] };
  const source = { ...world.waterSources[0], state: 'CLEAN', amount: 100 };
  const context = { trees: [tree], resources: [] };
  for (const [label, obstacle, radius, basins] of [
    ['trunk', context, 0.85, []],
    ['rock', { trees: [], resources: [rock] }, 1.1, []],
    ['lake', { trees: [], resources: [] }, getWaterBasinInteractionDistance(lake), [lake]],
  ]) {
    const sources = basins.length ? [source] : [];
    const goal = new Vector(radius + 4, 0, 0);
    let current = { ...adult, position: goal.clone().negate() };
    for (let step = 0; step < 500 && getXZDistance(current.position, goal) > 0.45; step++) {
      current = updateCreatureMovingTowardPosition(
        current, goal, [], basins, sources, 24, 0.1, { context: obstacle, targetId: 'destination' },
      );
      assert.ok(getXZDistance(current.position, center) >= radius, label);
      assert.equal(current.position.y, getCreatureHeightAtPosition(current.position, basins, sources));
      assert.equal(current.avoidTarget, undefined);
    }
    assert.ok(getXZDistance(current.position, goal) <= 0.45, `detour around ${label} reaches destination`);
  }

  const braking = updateWanderingCreature({
    ...adult, position: new Vector(-0.86, 0, 0), velocity: new Vector(1, 0, 0), wanderDirection: new Vector(),
  }, [], [], [], 24, 0.1, context);
  assert.ok(braking.position.x <= -0.85, 'pause inertia cannot cross a trunk');
  const child = updateWanderingCreature({ ...adult, age: 0 }, [], [], [], 24, 0.1);
  const grown = updateWanderingCreature(adult, [], [], [], 24, 0.1);
  assert.ok(child.velocity.length() < grown.velocity.length());

  const blocker = { ...adult, id: 'blocker', position: center };
  let stalled = adult;
  for (let i = 0; i < 200 && !stalled.avoidTarget; i++) {
    stalled = updateCreatureMovingTowardPosition(stalled, center, [blocker], [], [], 24, 0.1, { targetId: 'food' });
    assert.ok(getXZDistance(stalled.position, center) >= 1);
  }
  assert.equal(stalled.avoidTarget?.id, 'food');
  assert.ok(stalled.avoidTarget.remaining > 0);
  assert.equal(stalled.navigation, undefined);

  const otherBasin = { ...lake, id: 'second', position: new Vector(-12, 0, 18) };
  const otherSource = { ...source, id: 'alternative', basinId: otherBasin.id };
  const thirsty = {
    ...adult, position: new Vector(-13, 0, 0), thirst: 13, traits: { ...adult.traits, caution: 1 },
    knownWaterSources: [{ sourceId: source.id }, { sourceId: otherSource.id }],
    targetWaterSourceId: source.id, avoidTarget: { id: source.id, remaining: 12 },
  };
  assert.equal(shouldCreatureSeekWater(thirsty), true);
  assert.equal(shouldCreatureSeekWater({ ...thirsty, traits: { ...thirsty.traits, caution: 0 } }), false);
  const redirected = updateCreatureWaterBehavior(
    thirsty, [], [lake, otherBasin], [source, otherSource],
    [{ basin: lake, source }, { basin: otherBasin, source: otherSource }], 24, 0.1,
  );
  assert.equal(redirected.targetWaterSourceId, otherSource.id);
  console.log('Navigation verified: detours, grounding, braking, child speed, stalled goals and water fallback');
} finally {
  await bundle.close();
  await rm(temp, { recursive: true, force: true });
}
