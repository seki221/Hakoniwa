// node work/compare-fruit-carry.mjs [--endpoints | --pairs | --places]  (Node 22.22.2)
// The experiment runs in separate Node processes. Only the in-memory bundles change.
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import { createPairTracker } from './pair-tracks.mjs';

const places = process.argv.includes('--places');
const pairs = places || process.argv.includes('--pairs');
const layout = 42;
const day = 1440;
const duration = 54 * day;
const num = id => Number(id.split('_').at(-1));
const round = n => Number(n.toFixed(5));

// First digit: corrected deadlines and ground expiry. Second: movement cost.
// Third: experience affects future decisions. Recording observations stays on.
async function simulate(dir, scenario) {
  const [timing, load, learning] = [...scenario.slice(0, 3)].map(Number);
  const memory = !places ? 'off' : scenario === '111-recall' ? 'recall' : 'record';
  const temp = await mkdtemp(join(tmpdir(), 'fruit-scenario-'));
  const entry = join(temp, 'entry.mjs');
  const source = name => JSON.stringify(resolve('src/simulation/' + name + '.ts'));
  await writeFile(entry, `
    export { createPlantExperiment } from ${source('createInitialWorld')};
    export { stepWorld } from ${source('stepWorld')};
    export { updateWeather } from ${source('systems/Weather')};
    export { randomStream, withRandomSource } from ${source('random')};
    export { countShoreGrass } from ${source('shoreGrass')};
  `);
  const edits = [];
  function edit(path, before, after) { edits.push({ path: '/' + path + '.ts', before, after, hits: 0 }); }
  if (!load) edit('carrying', 'LOAD_COST_PER_DISTANCE = 0.025', 'LOAD_COST_PER_DISTANCE = 0');
  if (!learning) edit('fruitInteractions', 'fruitHoldMinutes(memory,', 'fruitHoldMinutes(undefined,');
  if (!timing) {
    edit('fruitInteractions', /now \+ 1e-6/g, 'now');
    edit('carrying', 'now + 1e-6', 'now');
    edit('fruitInteractions', 'if (now >= food.fruit.decaysAt) {\n    leaveSeeds', 'if (false) {\n    leaveSeeds');
  }
  // Count opportunity, energy check and actual attempts separately.
  edit('lifeCycle', 'if (!canAttemptBirth) continue;', `
    globalThis.recordPair(creature, partner, canAttemptBirth,
      partner && getCreatureLifeStage(partner) === 'ADULT', BIRTH_ENERGY.minimum);
    if (!canAttemptBirth) continue;`);
  edit('carrying', 'return { cost, load:', 'globalThis.addCost(cost); return { cost, load:');
  const bundle = await rolldown({ input: entry, platform: 'node', plugins: [{
    name: 'fruit-comparison',
    transform(code, id) {
      for (const rule of edits) {
        if (!id.endsWith(rule.path)) continue;
        const next = code.replace(rule.before, rule.after);
        assert.notEqual(next, code, 'Missing comparison hook in ' + id);
        rule.hits++;
        code = next;
      }
      return code;
    },
  }] });
  const file = join(temp, 'simulation.mjs');
  await bundle.write({ file, format: 'esm' });
  await bundle.close();
  for (const rule of edits) assert.equal(rule.hits, 1);
  const { createPlantExperiment, stepWorld, updateWeather, randomStream, withRandomSource, countShoreGrass } =
    await import(pathToFileURL(file));
  await rm(temp, { recursive: true, force: true });

  const weatherRandom = randomStream(layout + 1);
  const actions = randomStream(layout + 2);
  let draws = 0;
  const actionRandom = () => { draws++; return actions(); };
  let world = withRandomSource(randomStream(layout), createPlantExperiment);
  assert.equal(world.grassBlades.length, 2751);
  assert.equal(world.creatures.length, 20);
  assert.equal(world.time.speed, 10);
  const initial = createHash('sha256').update(JSON.stringify(world)).digest('hex');
  const tracker = pairs ? createPairTracker(dir, scenario, world) : null;

  const sum = { cost: 0, old: 0, starved: 0, dry: 0, pairs: 0, ready: 0, apart: 0, close: 0, blocked: 0,
    attempts: 0, births: 0, deaths: 0, fruit: 0, grass: 0, instant: 0, held: 0, eaten: 0, rotten: 0,
    released: 0, changed: 0, shortened: 0, extended: 0, gain: 0, delayedGain: 0 };
  const events = [], daily = [], checkpoints = [], weather = [], activity = [], drawsByTick = [];
  let tick = 0;
  const event = (kind, c, ...data) => events.push([tick, kind, num(c.id), ...data]);
  globalThis.addCost = cost => { sum.cost += cost; };
  globalThis.recordPair = (mother, father, close, adult, minimum) => {
    if (!adult) return;
    tracker?.eligible(mother.id, close, Math.min(mother.hunger, father.hunger) >= minimum);
    sum.ready++;
    if (!close) { sum.apart++; return; }
    sum.close++;
    if (Math.min(mother.hunger, father.hunger) < minimum) { sum.blocked++; return; }
    sum.attempts++;
    event('attempt', mother, num(father.id), round(mother.hunger), round(father.hunger));
  };
  const checkpointsAt = [36 * day, 38 * day, 58512, duration];
  for (tick = 1; tick <= duration; tick++) {
    const prev = world;
    const sky = withRandomSource(weatherRandom, () => updateWeather(prev.weather, 1));
    if (tick === 1 || sky.remainingMinutes > prev.weather.remainingMinutes) weather.push([tick, sky]);
    const result = withRandomSource(actionRandom, () => stepWorld(prev, 0.1, sky, memory));
    world = result.world;
    tracker?.record(tick, world, result.deaths, places);
    if (draws !== drawsByTick.at(-1)?.[1]) drawsByTick.push([tick, draws]);
    const byId = new Map(prev.creatures.map(c => [c.id, c]));
    for (const c of world.creatures) {
      const b = byId.get(c.id);
      if (!b) {
        sum.births++;
        event('birth', c, c.generation, ...c.parentIds.map(num));
        continue;
      }
      if (c.partnerId && b.partnerId !== c.partnerId && c.sex === 'FEMALE') {
        sum.pairs++;
        event('pair', c, num(c.partnerId));
      }
      if (tick <= 20000 && (b.state !== c.state || b.targetFoodId !== c.targetFoodId))
        activity.push([tick, num(c.id), c.state, c.targetFoodId, round(c.hunger), round(c.position.x), round(c.position.z)]);
      if (c.lastFruitDecision !== b.lastFruitDecision) {
        const { satiety, minutes, previous } = c.lastFruitDecision;
        const fixed = satiety >= 55 ? 80 : 0;
        if (minutes === 0) sum.instant++; else sum.held++;
        if (minutes !== fixed) {
          sum.changed++;
          if (minutes < fixed) sum.shortened++; else sum.extended++;
        }
        event('decision', c, round(satiety), minutes, previous ?? '-', c.lastForageChoice?.id);
      }
      if (c.fruitCarryMemory !== b.fruitCarryMemory) {
        const { outcome, minutes, gain, extraCost } = c.fruitCarryMemory.last;
        if (outcome === 'EATEN') { sum.eaten++; sum.delayedGain += gain; } else sum.rotten++;
        event(outcome, c, round(minutes), round(gain), round(extraCost), round(c.hunger));
      } else if (b.heldItem && !c.heldItem) {
        sum.released++;
        event('release', c, c.state, round(c.hunger));
      }
      for (const kind of ['GRASS', 'FRUIT']) {
        const meal = c.tasteMemory?.[kind];
        if (meal && meal !== b.tasteMemory?.[kind]) {
          if (kind === 'GRASS') sum.grass++; else sum.fruit++;
          sum.gain += meal.lastGain;
          event(kind, c, round(meal.lastGain), round(c.hunger), round(c.position.x), round(c.position.z));
        }
      }
    }
    for (const {creature: c, causes} of result.deaths) {
      sum.deaths++;
      if (causes.includes('STARVATION')) sum.starved++;
      if (causes.includes('OLD_AGE')) sum.old++;
      if (causes.includes('DEHYDRATION')) sum.dry++;
      event('death', c, c.generation, causes.join('+'), round(c.position.x), round(c.position.z), round(c.hunger));
    }
    if (tick % day === 0) {
      const paired = world.creatures.filter(c => c.partnerId && c.sex === 'FEMALE');
      daily.push({ day: tick/day, alive: world.creatures.length, ...sum, paired: paired.length,
        near: paired.filter(c => {
          const mate = world.creatures.find(p => p.id === c.partnerId);
          return mate && c.position.distanceTo(mate.position) <= 8;
        }).length, blades: world.grassBlades.length, trees: world.trees.length });
    }
    if (checkpointsAt.includes(tick)) checkpoints.push({tick, alive: world.creatures.length,
      shores: countShoreGrass(world).map(s => [s.plants, s.seeds])});
  }
  assert.equal(sum.births, world.populationTotals.births);
  assert.equal(sum.deaths, world.populationTotals.deaths);
  assert.equal(sum.births + 20 - sum.deaths, world.creatures.length);
  if (!load) assert.equal(sum.cost, 0);
  if (!learning) assert.equal(sum.changed, 0);
  assert.equal(sum.ready, sum.apart + sum.blocked + sum.attempts);
  tracker?.finish(sum);
  const report = {scenario, initial, sum, alive: world.creatures.length, seeds: world.grassPopulation.seeds.length,
    checkpoints, daily, events, activity, drawsByTick, weather};
  await writeFile(join(dir, scenario + '.json'), JSON.stringify(report));
  console.log(scenario, report.alive, sum.births, sum.deaths, sum.attempts, sum.cost.toFixed(2));
  if (scenario === '000' || scenario === '111') {
    const previous = scenario === '000';
    const fixture = JSON.parse(await readFile(previous ? 'src/components/shoreRecords.json' : 'work/fruit-carry-replay.json', 'utf8'))[42];
    assert.deepEqual(checkpoints, previous ? fixture : fixture.samples);
    assert.deepEqual([report.alive, world.grassBlades.length, report.seeds, sum.births, sum.deaths],
      previous ? [18, 481, 558, 43, 45] : fixture.final);
  }
}

if (process.argv[2] === '--case') {
  assert.match(process.argv[4], /^([01]{3}|111-recall)$/);
  await simulate(process.argv[3], process.argv[4]);
} else {
  const dir = await mkdtemp(join(tmpdir(), 'fruit-42-'));
  console.log('Output', dir);
  const groups = places ? [['000', '111', '111-recall']]
    : pairs || process.argv.includes('--endpoints') ? [['000', '111']]
    : [['000', '100', '110', '101'], ['111', '010', '001', '011']];
  for (const group of groups) {
    await Promise.all(group.map(async scenario => {
      const child = fork(fileURLToPath(import.meta.url), ['--case', dir, scenario, ...process.argv.slice(2)]);
      const [status] = await once(child, 'exit');
      assert.equal(status, 0, scenario);
    }));
  }
  const cases = await Promise.all(groups.flat().sort().map(async scenario =>
    JSON.parse(await readFile(join(dir, scenario + '.json'), 'utf8'))));
  for (const c of cases) {
    assert.equal(c.initial, cases[0].initial);
    assert.deepEqual(c.weather, cases[0].weather);
  }
  console.table(cases.map(({ scenario, alive, sum }) => ({
    scenario, alive, births: sum.births, deaths: sum.deaths, starved: sum.starved,
    old: sum.old, attempts: sum.attempts, eaten: sum.eaten, rotten: sum.rotten, cost: round(sum.cost),
  })));
}
