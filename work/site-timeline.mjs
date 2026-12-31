// node work/site-timeline.mjs "$SITE_TRACE_DIR" [radius] > timeline.csv
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const encounters = process.argv.includes('--returns');
const dir = process.argv[2], radius = Number(process.argv[3] ?? 8);
const day = 1440;
const days = t => (t/day).toFixed(3);
const modes = ['record','recall'];
const near = a => b => Math.hypot(a.x-b.x,a.z-b.z) <= radius;
const count = (events,kind) => events.filter(e=>e.kind===kind).length;
function stock(events) {
  return count(events,'initial') + count(events,'sprout') - count(events,'eat') - count(events,'wither');
}

if (encounters) console.log('seed,mode,day,pair,x,z,grass,eatBefore,sproutBefore,eatAfter,sproutAfter,birthBefore,offspringDeathBefore,birthAfter,offspringDeathAfter');
else console.log('seed,mode,startDay,endDay,returns,startGrass,sprout,eat,wither,endGrass,localBirth,localOffspringDeath,localChildDeath,allBirth,allOffspringDeath,allDeath,alive');
for (const seed of [97,173]) {
  const runs = modes.map(mode=>JSON.parse(readFileSync(join(dir,seed+'-'+mode+'.json'),'utf8')));
  // Common footprint across treatments, even before the first visit. Count each event once.
  const sites = runs.flatMap(r=>r.returns);
  const local = p => sites.some(near(p));
  for (const [i,{grass,returns,lives}] of runs.entries()) {
    const mode = modes[i];
    const area = grass.filter(local);
    const end = Math.max(...lives.map(c=>c.death));
    assert(Number.isFinite(end), 'Requires complete lifetimes');
    let n = count(area,'initial');
    for (let a=0;a<end;a+=5*day) {
      const b = Math.min(end,a+5*day);
      const inPeriod = t=>a<t && t<=b;
      const events = area.filter(e=>inPeriod(e.t));
      const births = lives.filter(c=>inPeriod(c.birth));
      const deaths = lives.filter(c=>inPeriod(c.death));
      const offspring = deaths.filter(c=>c.birth>0);
      const here = offspring.filter(c=>local(c.end));
      const after = n+stock(events);
      assert(after>=0);
      if (!encounters) console.log([seed,mode,days(a),days(b),returns.filter(r=>inPeriod(r.t)).length,n,
        count(events,'sprout'),count(events,'eat'),count(events,'wither'),after,
        births.filter(local).length,here.length,here.filter(c=>c.stage==='CHILD').length,
        births.length,offspring.length,deaths.length,lives.filter(c=>c.birth<=b && c.death>b).length].join(','));
      n=after;
    }
    // Overlapping windows describe individual encounters, never summed as unique meals.
    const windows = returns.filter(r=>r.t>=day && r.t+day<=end).map(r=>{
      const nearby = area.filter(near(r));
      const before = nearby.filter(e=>r.t-day<e.t && e.t<=r.t);
      const after = nearby.filter(e=>r.t<e.t && e.t<=r.t+day);
      const stats = [stock(nearby.filter(e=>e.t<=r.t)),count(before,'eat'),count(before,'sprout'),
        count(after,'eat'),count(after,'sprout')];
      if (encounters) {
        const changes = start => {
          const during = t => start<t && t<=start+day;
          return [lives.filter(c=>during(c.birth) && near(r)(c)).length,
            lives.filter(c=>c.birth && during(c.death) && near(r)(c.end)).length];
        };
        console.log([seed,mode,days(r.t),r.key,r.x.toFixed(3),r.z.toFixed(3),...stats,
          ...changes(r.t-day),...changes(r.t)].join(','));
      }
      return stats;
    });
    console.error(seed,mode,windows.length,'stock, eat/sprout before and after',
      windows[0]?.map((_,j)=>(windows.reduce((s,w)=>s+w[j],0)/windows.length).toFixed(2)),
      'empty',windows.filter(w=>!w[0]).length);
    const last = lives.find(c=>c.death===end);
    console.error('last birth, last paired minute, alone since, last survivor, birth, last grass, fruits (days)',
      days(lives.at(-1).birth),days(Math.max(...lives.map(c=>c.lastPaired??0))),
      days(lives.map(c=>c.death).sort((a,b)=>b-a)[1]),last.id,days(last.birth),last.lastGrass ? days(last.lastGrass) : null,last.fruits?.map(days));
  }
}
