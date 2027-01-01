// Run in archived 008b44b checkout: node work/replay-drinking-windows.mjs TRIAL OLD_TRACE_JSON OUTPUT_JSON GRASS_TRACE_JSON
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rolldown} from 'rolldown';

const trial=Number(process.argv[2]), reference=JSON.parse(await readFile(process.argv[3],'utf8'));
const output=process.argv[4];
const grassReference=JSON.parse(await readFile(process.argv[5],'utf8'));
const configs={
  1:{start:870,end:960,ids:['creature_13','creature_11']},
  2:{start:780,end:850,ids:['creature_7','creature_9']},
  3:{start:54860,end:54890,ids:['creature_61','creature_0']},
};
const config=configs[trial];assert(config&&output);
let tick=0; const records=[],meals=[],pending=new Map();
const xy=p=>[p.x,p.z];
globalThis.drinkingDetail={
  before(c,world) {
    if(tick<config.start||tick>config.end||!config.ids.includes(c.id))return;
    const near=world.grassBlades.filter(b=>b.isEdible&&Math.hypot(c.position.x-b.position.x,c.position.z-b.position.z)<=10)
      .map(b=>({id:b.id,p:xy(b.position)}));
    pending.set(c.id,{tick,id:c.id,p:xy(c.position),satiety:c.hunger,thirst:c.thirst,stamina:c.stamina,
      state:c.state,targetFoodId:c.targetFoodId??null,targetWaterSourceId:c.targetWaterSourceId??null,near});
  },
  after(c,action) {
    const row=pending.get(c.id);if(!row)return;
    row.actionState=action.state;row.actionFood=action.targetFoodId??null;
    row.actionWater=action.targetWaterSourceId??null;row.actionPosition=xy(action.position);row.actionThirst=action.thirst;
    records.push(row);pending.delete(c.id);
  },
  meal(c,food) {
    if(tick>=config.start&&tick<=config.end)meals.push({tick,who:c.id,id:food.id,p:xy(food.position)});
  },
};
const plugin={name:'read-only-drinking-trace',transform(code,id){
  if(!id.endsWith('/stepWorld.ts'))return;
  function inject(anchor,text){assert.equal(code.split(anchor).length,2,anchor);code=code.replace(anchor,text+'\n'+anchor);}
  inject('const action = act(before','globalThis.drinkingDetail.before(before,next);');
  inject("const after = action.state === 'RESTING'",'globalThis.drinkingDetail.after(before,action);');
  inject('world.grassBlades = grassBlades.filter','globalThis.drinkingDetail.meal(creature,food);');
  return code;
}};
const dir=await mkdtemp(join(tmpdir(),'drinking-replay-'));
try {
  const input=join(dir,'entry.mjs'),bundleFile=join(dir,'model.mjs');
  const src=name=>JSON.stringify(resolve('src/simulation/'+name+'.ts'));
  await writeFile(input,`export {createPlantExperiment} from ${src('createInitialWorld')};\nexport {stepWorld} from ${src('stepWorld')};\nexport {updateWeather} from ${src('systems/Weather')};\nexport {randomStream,withRandomSource} from ${src('random')};`);
  const bundle=await rolldown({input,platform:'node',plugins:[plugin]});
  await bundle.write({file:bundleFile,format:'esm'});await bundle.close();
  const m=await import(pathToFileURL(bundleFile).href);
  let world=m.withRandomSource(m.randomStream(97),m.createPlantExperiment);
  assert.equal(createHash('sha256').update(JSON.stringify(world)).digest('hex'),'64ad15483bc9a30493868d1bd6c2c76b1e5f9e7c0fd80b87eb64b701d4439564');
  const sky=m.randomStream(98),actions=m.randomStream(99+trial*10000);
  for(tick=1;tick<=config.end;tick++){
    const weather=m.withRandomSource(sky,()=>m.updateWeather(world.weather,1));
    world=m.withRandomSource(actions,()=>m.stepWorld(world,0.1,weather,'recall')).world;
    if(tick%14400===0)console.error('trial',trial,'day',tick/1440);
  }
  for(const record of records.filter(r=>r.tick%10===0)){
    const who=trial===3?record.id+(record.id==='creature_61'?'@51122':'@46107'):record.id+'@0';
    const prior=reference.samples[who].find(s=>s[0]===record.tick);assert(prior,who+' '+record.tick);
    assert.deepEqual(record.p,prior.slice(1,3));assert.equal(record.satiety,prior[3]);assert.equal(record.thirst,prior[4]);
    assert.equal(record.state,prior[5]);assert.equal(record.targetFoodId,prior[6]);
  }
  for(const item of meals){
    const original=grassReference.grass.find(g=>g.id===item.id&&g.t===item.tick&&g.who.startsWith(item.who+'@'));
    assert(original,'meal mismatch '+JSON.stringify(item));
    assert.deepEqual(original.foodPosition,item.p);
  }
  await writeFile(output,JSON.stringify({trial,config,records,meals}));
  console.error('verified',records.length,'individual-minute records and',meals.length,'meals');
} finally {await rm(dir,{recursive:true,force:true});}
