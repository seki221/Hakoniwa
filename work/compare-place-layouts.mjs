// node work/compare-place-layouts.mjs [97 42 173 ...] > results.json
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { rolldown } from 'rolldown';
import baseline from './fruit-carry-replay.json' with { type: 'json' };

import { grassTrace, traceSites } from './site-trace.mjs';

import { fruitPathsPlugin, traceFruitPaths } from './fruit-paths.mjs';

const day = 1440;
const round = v => Math.round(v * 100) / 100;

// Mark departure only while apart. A contact can match several past sites but counts once.
function observe(p, a, b, tick, trace) {
  const near = a.position.distanceTo(b.position) <= 8;
  while (p.sites.length && tick - p.sites[0].tick >= 3 * day) p.sites.shift();
  const ax = round(a.position.x), az = round(a.position.z);
  const bx = round(b.position.x), bz = round(b.position.z);
  if (!near) {
    p.out ??= tick;
    p.check = false;
    for (const site of p.sites) {
      if (site.left === p.out) continue;
      if (Math.hypot(ax-site.x, az-site.z) > 8 && Math.hypot(bx-site.x, bz-site.z) > 8) site.left = p.out;
    }
    return;
  }
  if (p.out !== undefined) {
    p.check = tick - p.out >= 60;
    if (p.check) p.reunions++;
    p.departure = p.out;
    p.out = undefined;
  }
  const site = p.check && p.sites.findLast(s => s.left === p.departure &&
    Math.hypot(ax-s.x, az-s.z) <= 4 && Math.hypot(bx-s.x, bz-s.z) <= 4);
  if (site) {
    trace?.revisit(site,p.key);
    p.shared++;
    p.check = false;
  }
  const sample = a.sharedExperience?.places.at(-1);
  if (sample && Math.abs(sample.age - a.age) < 1e-6)
    p.sites.push({ tick, x: (ax+bx)/2, z: (az+bz)/2 });
}

async function run({ url, seed, mode, sites, fruitDir }) {
  const { randomStream, withRandomSource, createPlantExperiment, stepWorld, updateWeather } = await import(url);
  let world = withRandomSource(randomStream(seed), createPlantExperiment);
  const trace = sites && traceSites(world, (await import(url)).getCreatureLifeStage);
  const paths = fruitDir && traceFruitPaths(world,seed,mode);
  const initial = createHash('sha256').update(JSON.stringify(world)).digest('hex');
  const sky = randomStream(seed+1), actions = randomStream(seed+2);
  const weather = createHash('sha256');
  assert.equal(world.time.speed, 10);
  assert.equal(world.creatures.length, 20);
  const pairs = [], samples = [], born = [20];
  let active = new Map(), extinct = null, minutes = 0;
  for (let t=1; t<=108*day; t++) {
    const next = withRandomSource(sky, () => updateWeather(world.weather, 1));
    weather.update(JSON.stringify(next));
    if (!extinct) {
      paths?.begin(t);
      trace?.begin(t);
      const result = withRandomSource(actions, () => stepWorld(world, 0.1, next, mode));
      paths?.step(result);
      trace?.step(result);
      world = result.world;
      const byId = new Map(world.creatures.map(c => [c.id, c]));
      const current = new Map();
      for (const a of world.creatures) {
        if (a.age === 0) born[a.generation] = (born[a.generation] ?? 0) + 1;
        if (a.sex !== 'FEMALE' || !a.partnerId) continue;
        const b = byId.get(a.partnerId);
        assert.equal(b.partnerId, a.id);
        const key = a.id + '/' + b.id;
        let p = active.get(key);
        if (!p) {
          p = { key, start: t, sites: [], shared: 0, reunions: 0 };
          pairs.push(p);
        }
        current.set(key, p);
        observe(p, a, b, t, trace);
        minutes++;
      }
      active = current;
      if (!world.creatures.length) extinct = t;
    } else world.weather = next;
    if (t % (54*day)) continue;
    const { births, deaths } = world.populationTotals;
    const alive = world.creatures.length;
    assert.equal(births + 20 - deaths, alive);
    assert.equal(born.reduce((a,b)=>a+b,0), births+20);
    const shared = pairs.reduce((s,p)=>s+p.shared,0);
    const reunions = pairs.reduce((s,p)=>s+p.reunions,0);
    const row = { seed, mode, days:t/day, pairs:pairs.length, minutes, reunions, shared,
      per100PairDays: round(shared*100*day/minutes), returningPairs:pairs.filter(p=>p.shared).length,
      births, deaths, alive, extinct, maxGen:born.length-1, born:[...born],
      livingGen:alive ? Math.max(...world.creatures.map(c=>c.generation)) : null };
    if (t===54*day && mode==='record' && baseline[seed])
      assert.deepEqual([alive,world.grassBlades.length,world.grassPopulation.seeds.length,births,deaths],baseline[seed].final);
    if (seed===42) {
      const p=pairs.find(p=>p.start===28 && p.key==='creature_16/creature_17');
      assert.deepEqual([p.reunions,p.shared],mode==='record'?[5,1]:[33,10]);
    }
    samples.push(row);
    console.error(seed,mode,t/day,shared,reunions,alive,row.maxGen,extinct);
  }
  if (paths) await writeFile(join(fruitDir, seed+"-"+mode+".json"), JSON.stringify(paths.finish()));
  if (trace) await writeFile(join(sites, seed+"-"+mode+".json"), JSON.stringify(trace.finish(world,samples.at(-1).shared)));
  return { initial, weather:weather.digest('hex'), samples };
}

if (!isMainThread) {
  parentPort.postMessage(await run(workerData));
} else {
  const seeds = process.argv.length>2 ? process.argv.slice(2).map(Number) : [97,42,173,1,2,3];
  assert(seeds.every(Number.isSafeInteger));
  const fruitDir = process.env.FRUIT_TRACE_DIR;
  const sites = process.env.SITE_TRACE_DIR;
  const dir = await mkdtemp(join(tmpdir(), 'place-layouts-'));
  try {
    const input=join(dir,'index.mjs'), file=join(dir,'model.mjs');
    const source = name => JSON.stringify(resolve('src/simulation/'+name+'.ts'));
    await writeFile(input, `
      export { createPlantExperiment } from ${source('createInitialWorld')};
      export { getCreatureLifeStage } from ${source('systems/lifeCycle')};
      export { stepWorld } from ${source('stepWorld')};
      export { updateWeather } from ${source('systems/Weather')};
      export { randomStream, withRandomSource } from ${source('random')};
    `);
    const bundle=await rolldown({input,platform:'node',plugins:[...(sites?[grassTrace]:[]),...(fruitDir?[fruitPathsPlugin]:[])]});
    await bundle.write({file,format:'esm'});
    await bundle.close();
    const jobs=seeds.flatMap(seed=>['record','recall'].map(mode=>({seed,mode,sites,fruitDir,url:pathToFileURL(file).href})));
    const results=[];
    let cursor=0;
    async function processJobs() {
      while (cursor<jobs.length) {
        const i=cursor++;
        results[i]=await new Promise((resolve,reject)=>{
          const worker=new Worker(new URL(import.meta.url),{workerData:jobs[i]});
          worker.once('message',resolve);
          worker.once('error',reject);
          worker.once('exit',code=>{if(code) reject(new Error('Worker exit '+code));});
        });
      }
    }
    await Promise.all(Array.from({length:Math.min(6,availableParallelism())},processJobs));
    for (let i=0;i<results.length;i+=2) {
      assert.equal(results[i].initial,results[i+1].initial);
      assert.equal(results[i].weather,results[i+1].weather);
    }
    console.log(JSON.stringify(results.flatMap(r=>r.samples),null,2));
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
