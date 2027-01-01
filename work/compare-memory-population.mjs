// node work/compare-memory-population.mjs [trial ...]
// Run in an archived 008b44b checkout with this file and existing dependencies.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir, availableParallelism} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {rolldown} from 'rolldown';

const DAY = 1440;
const START = 20 * DAY;
const DURATION = 2 * DAY;

const plugin = {
  name: 'population-memory-observation',
  transform(code, id) {
    const add = (anchor, statement) => {
      assert.equal(code.split(anchor).length, 2, anchor);
      code = code.replace(anchor, statement + '\n' + anchor);
    };
    if (id.endsWith('/foodSeeking.ts')) {
      add('if (!target) {', 'if (target?.kind === "FRUIT") globalThis.populationProbe.target(creature, target, plantFoods);');
    } else if (id.endsWith('/movement.ts')) {
      add('const { place, weight } = recall;', 'globalThis.populationProbe.recalled(creature, recall.place, context, creatures);');
    } else return;
    return code;
  },
};

// Same LCG as randomStream, with a way to fork at the common starting state.
function stream(initial) {
  let state = initial >>> 0;
  const next = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  next.fork = () => stream(state);
  return next;
}

// Preserve Vector3 prototypes and references in the in-memory snapshot.
function clone(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  const result = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
  seen.set(value, result);
  for (const key of Object.keys(value)) result[key] = clone(value[key], seen);
  return result;
}

function removedGroups(world, random) {
  const byId = new Map(world.creatures.map(c => [c.id, c]));
  const groups = [], visited = new Set();
  for (const c of world.creatures) {
    if (visited.has(c.id)) continue;
    const partner = byId.get(c.partnerId);
    const group = [c.id];
    visited.add(c.id);
    if (partner && partner.partnerId === c.id && !visited.has(partner.id)) {
      group.push(partner.id);
      visited.add(partner.id);
    }
    groups.push(group);
  }
  for (let i = groups.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [groups[i], groups[j]] = [groups[j], groups[i]];
  }
  const removed = new Set();
  const goal = Math.round(world.creatures.length * 0.3);
  for (const group of groups) {
    if (removed.size >= goal) break;
    for (const id of group) removed.add(id);
  }
  return removed;
}

async function run({url, trial}) {
  const {createPlantExperiment, stepWorld, updateWeather, withRandomSource} = await import(url);
  let original = withRandomSource(stream(97), createPlantExperiment);
  const weather = stream(98), actions = stream(99 + trial * 10000);
  const initial = createHash('sha256').update(JSON.stringify(original)).digest('hex');
  globalThis.populationProbe = {target() {}, recalled() {}};
  for (let tick = 1; tick <= START; tick++) {
    const next = withRandomSource(weather, () => updateWeather(original.weather, 1));
    original = withRandomSource(actions, () => stepWorld(original, 0.1, next, 'record')).world;
    if (!original.creatures.length) throw new Error('Extinct before branch: ' + trial);
  }
  const initialWorld = JSON.stringify(original);
  assert.equal(JSON.stringify(clone(original)), initialWorld);
  const sourceCreatures = original.creatures.map(c => ({
    id:c.id, x:c.position.x, z:c.position.z, state:c.state, age:c.age,
    partnerId:c.partnerId ?? null, rememberedPlaces:c.sharedExperience?.places.length ?? 0,
  }));
  const remove = removedGroups(original, stream(640001 + trial));
  assert(!original.creatures.some(c => remove.has(c.id) && c.heldItem), 'Removed individual held an item');
  assert(!original.creatures.some(c => !remove.has(c.id) && remove.has(c.partnerId)), 'Removed a retained partner');
  const results = [];
  const sizes = process.env.POPULATION_FULL_ONLY ? ['full'] : ['full','reduced'];
  for (const size of sizes) {
    for (const mode of ['record','recall']) {
      let world = clone(original);
      if (size === 'reduced') {
        world.creatures = world.creatures.filter(c => !remove.has(c.id));
        world.populationTotals = {...world.populationTotals,
          deaths:world.populationTotals.deaths + remove.size};
      }
      const branchStart = createHash('sha256').update(JSON.stringify(world)).digest('hex');
      const sky = weather.fork(), movement = actions.fork(), skyHash=createHash('sha256');
      let tick = START, targetDecisions = 0, sharedDecisions = 0, recollections = 0;
      let recallsNearFruit = 0, recallsNearOther = 0, recallsNearBoth = 0;
      let visibleFruitSamples = 0, fruitSharedSamples = 0;
      let sampleCount = 0, populationSum = 0, edibleFruitSum = 0, localAnimalsSum = 0, localFruitSum = 0;
      const fruitViewers = new Map();
      let perTick = new Map();
      globalThis.populationProbe = {
        target(creature,target,foods) {
          const food = foods.find(item => item.id === target.id);
          if (!food?.fruit || !food.isAvailable || tick + 1e-6 >= food.fruit.decaysAt) return;
          const birth = Math.round(tick - creature.age * 10);
          const id = creature.id + '@' + birth;
          if (!perTick.has(target.id)) perTick.set(target.id,new Set());
          perTick.get(target.id).add(id);
          if (!fruitViewers.has(target.id)) fruitViewers.set(target.id,new Set());
          fruitViewers.get(target.id).add(id);
        },
        recalled(creature,place,context,neighbors) {
          recollections++;
          const food = (context?.plantFoods ?? []).some(f => f.isAvailable && f.fruit &&
            tick + 1e-6 < f.fruit.decaysAt &&
            Math.hypot(f.position.x-place.x,f.position.z-place.z)<=10);
          const other = neighbors.some(c => Math.hypot(c.position.x-place.x,c.position.z-place.z)<=10);
          recallsNearFruit += Number(food);
          recallsNearOther += Number(other);
          recallsNearBoth += Number(food && other);
        },
      };
      for (tick = START + 1; tick <= START + DURATION; tick++) {
        const next = withRandomSource(sky, () => updateWeather(world.weather, 1));
        skyHash.update(JSON.stringify(next));
        if (tick % 10 === 0) {
          const food = world.plantFoods.filter(f => f.isAvailable && f.fruit && tick + 1e-6 < f.fruit.decaysAt);
          const animals = world.creatures;
          sampleCount++;
          populationSum += animals.length;
          edibleFruitSum += food.length;
          for (const f of food) {
            const viewers = animals.filter(c => Math.hypot(c.position.x-f.position.x,c.position.z-f.position.z)<=10).length;
            visibleFruitSamples += Number(viewers >= 1);
            fruitSharedSamples += Number(viewers >= 2);
          }
          for (const c of animals) {
            localAnimalsSum += animals.filter(o => o !== c && Math.hypot(c.position.x-o.position.x,c.position.z-o.position.z)<=10).length;
            localFruitSum += food.filter(f => Math.hypot(c.position.x-f.position.x,c.position.z-f.position.z)<=10).length;
          }
        }
        perTick = new Map();
        world = withRandomSource(movement, () => stepWorld(world, 0.1, next, mode)).world;
        for (const people of perTick.values()) {
          targetDecisions += people.size;
          if (people.size >= 2) sharedDecisions += people.size;
        }
      }
      const groups = [...fruitViewers.values()];
      results.push({trial,size,mode,initial,branchStart,weather:skyHash.digest('hex'),
        startPopulation: size === 'full' ? original.creatures.length : original.creatures.length - remove.size,
        removed: size === 'full' ? [] : [...remove].sort(), endPopulation:world.creatures.length,
        sampleCount,populationSum,edibleFruitSum,localAnimalsSum,localFruitSum,
        targetDecisions,sharedDecisions,targetedFruits:groups.length,
        sharedFruits:groups.filter(people=>people.size>=2).length,recollections,
        recallsNearFruit,recallsNearOther,recallsNearBoth,visibleFruitSamples,fruitSharedSamples});
      if (size === 'full' && mode === 'record') {
        results.at(-1).endCreatures = world.creatures.map(c =>
          ({id:c.id, x:c.position.x, z:c.position.z, state:c.state}));
      }
      console.error(trial,size,mode,'done');
    }
  }
  assert.equal(results[0].branchStart,results[1].branchStart);
  if (sizes.length === 2) assert.equal(results[2].branchStart,results[3].branchStart);
  assert.equal(new Set(results.map(r=>r.weather)).size,1);
  results[0].sourceCreatures = sourceCreatures;
  if (!process.env.POPULATION_FULL_ONLY)
    await writeFile(join(tmpdir(), 'population-memory-trial-' + trial + '.json'), JSON.stringify(results));
  return results;
}

if (!isMainThread) {
  parentPort.postMessage(await run(workerData));
} else {
  const trials = process.argv.slice(2).length ? process.argv.slice(2).map(Number) : [0,1,2,3,4];
  assert(trials.every(n => Number.isSafeInteger(n) && n >= 0));
  const dir = await mkdtemp(join(tmpdir(),'population-memory-'));
  try {
    const entry=join(dir,'entry.mjs'), bundleFile=join(dir,'model.mjs');
    const source=name=>JSON.stringify(resolve('src/simulation/'+name+'.ts'));
    await writeFile(entry,`
      export {createPlantExperiment} from ${source('createInitialWorld')};
      export {stepWorld} from ${source('stepWorld')};
      export {updateWeather} from ${source('systems/Weather')};
      export {withRandomSource} from ${source('random')};
    `);
    const bundle=await rolldown({input:entry,platform:'node',plugins:[plugin]});
    await bundle.write({file:bundleFile,format:'esm'});
    await bundle.close();
    const jobs=trials.map(trial=>({trial,url:pathToFileURL(bundleFile).href}));
    const results=[];
    let next=0;
    async function execute() {
      while(next<jobs.length) {
        const index=next++;
        results[index]=await new Promise((yes,no)=>{
          const worker=new Worker(new URL(import.meta.url),{workerData:jobs[index]});
          worker.once('message',yes);
          worker.once('error',no);
          worker.once('exit',code=>{if(code) no(new Error('worker exit '+code));});
        });
      }
    }
    await Promise.all(Array.from({length:Math.min(5,availableParallelism())},execute));
    console.log(JSON.stringify(results.flat(),null,2));
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
