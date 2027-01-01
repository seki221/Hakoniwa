// Set FRUIT_RETURN_DIR to an existing directory before running compare-fruit-memory.mjs.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const xy = p => [p.x,p.z];
export const returnPlugin = {
  name:'fruit-return-events',
  transform(code,id) {
    function hook(anchor,statement) {
      assert.equal(code.split(anchor).length,2,anchor);
      code=code.replace(anchor,statement+'\n'+anchor);
    }
    if (id.endsWith('/plantEcology.ts')) {
      hook('reserves -= FRUIT_COST;','globalThis.returnTrace.form(fruits.at(-1));');
      hook('fruits.push({ ...food, position, isAvailable: true });','globalThis.returnTrace.ground(food,position,"drop");');
      hook('newSeeds.push(seedAt(food.id','globalThis.returnTrace.end(food,"rot");');
    } else if (id.endsWith('/fruitInteractions.ts')) {
      hook('world.plantFoods = world.plantFoods.filter','globalThis.returnTrace.pick(creature,food);');
      hook('const meal = rememberTaste','globalThis.returnTrace.eat(creature,food);');
      hook('world.plantFoods = [...world.plantFoods','globalThis.returnTrace.ground(food,creature.position,"released");');
      hook('return releaseItem(creature);','if (now+1e-6 >= food.fruit.decaysAt) globalThis.returnTrace.end(food,"rot-held"); else if(site.isWater) globalThis.returnTrace.end(food,"lost-water");');
      hook('leaveSeeds(world, [seedAt(food.id, food.fruit, food.position','globalThis.returnTrace.end(food,"rot");');
    } else if (id.endsWith('/movement.ts')) {
      if (!process.env.FRUIT_RECALL_TRACE) return;
      hook('const { place, weight } = recall;', 'globalThis.returnTrace.recalled(creature, recall.place, recall.weight, context, creatures);');
    } else if (id.endsWith('/foodSeeking.ts')) {
      if (!process.env.FRUIT_SIGHT) return;
      hook('if (!target) {','if (target?.kind === "FRUIT") globalThis.returnTrace.target(creature,target);');
    } else if (id.endsWith('/stepWorld.ts')) {
      hook('const action = act(before','globalThis.returnTrace.before(before,next.plantFoods);');
      hook('world.grassBlades = grassBlades.filter','globalThis.returnTrace.grass(creature,grassBlades.find(b=>b.id===food.id));');
    } else return;
    return code;
  },
};

export function traceReturns(dir,replicate,mode) {
  let t=0,seq=0;
  const fruits=new Map(), lives=new Map(), events=[], before=new Map(), paths={}, grass=[], deaths=[], sights=[], samples={}, recalls=[], pending=new Map();
  const stamp=()=>[t,++seq];
  function life(c) {return lives.get(c.id);}
  const trace={
    begin(tick) { t=tick;seq=0; },
    register(c,birth) {
      const id=c.id+'@'+birth;
      lives.set(c.id,{id,exits:new Map(),seen:new Map()});
      paths[id]=[]; samples[id]=[];
      if (!birth) trace.path(c);
    },
    before(c,foods) {
      const at=stamp();
      before.set(c.id,{position:xy(c.position),stamp:at,foods,hunger:c.hunger,thirst:c.thirst});
      if (!process.env.FRUIT_SIGHT) return;
      const l=life(c);
      if (t % 10 === 0) samples[l.id].push([t,...xy(c.position),c.hunger,c.thirst,c.state,c.targetFoodId??null]);
      for (const food of foods) {
        if (!food.fruit || !food.isAvailable || t+1e-6 >= food.fruit.decaysAt || l.seen.has(food.id)) continue;
        if ((c.position.x-food.position.x)**2+(c.position.z-food.position.z)**2 > 100) continue;
        const item={who:l.id,id:food.id,at,position:xy(c.position),fruitPosition:xy(food.position),
          hunger:c.hunger,thirst:c.thirst,state:c.state,firstTarget:null};
        l.seen.set(food.id,item);
        sights.push(item);
      }
    },
    recalled(c,place,weight,world,neighbors) {
      const l=life(c);
      const distance=(p,q)=>Math.hypot(p.x-q.x,p.z-q.z);
      const treeById=new Map((world?.trees??[]).map(tree=>[tree.id,tree]));
      const trees=(world?.trees??[]).filter(tree=>distance(tree,place)<=10);
      const foods=(world?.plantFoods??[]).filter(food=>food.fruit);
      const ground=foods.filter(food=>food.isAvailable && t+1e-6<food.fruit.decaysAt);
      const groundNear=ground.filter(food=>distance(food.position,place)<=10);
      const bearing=foods.filter(food=>{
        const tree=treeById.get(food.fruit.parentId);
        return tree && distance(tree,place)<=10 &&
          ((food.isAvailable && t+1e-6<food.fruit.decaysAt) || (!food.isAvailable && t<food.fruit.dropsAt));
      });
      const nearby=neighbors.filter(other=>distance(other.position,place)<=10);
      const sourceGround=ground.filter(food=>distance(food.position,c.position)<=10);
      const sourceNeighbors=neighbors.filter(other=>distance(other.position,c.position)<=10);
      const event={who:l.id,at:stamp(),from:xy(c.position),place:[place.x,place.z],
        companion:c.partnerId??null,weight,experience:{food:place.food,water:place.water,rest:place.rest,age:place.age},
        hunger:c.hunger,trees:trees.map(tree=>({id:tree.id,position:[tree.x,tree.z]})),
        ground:groundNear.map(food=>({id:food.id,tree:food.fruit.parentId,position:xy(food.position)})),
        sourceGround:sourceGround.map(food=>({id:food.id,tree:food.fruit.parentId,position:xy(food.position)})),
        sourceNeighbors:sourceNeighbors.map(other=>({id:other.id,position:xy(other.position)})),
        bearing:bearing.map(food=>({id:food.id,tree:food.fruit.parentId,ground:food.isAvailable})),
        neighbors:nearby.map(other=>({id:other.id,position:xy(other.position)})),
        arrival:null,after60:null,ended:null};
      recalls.push(event);
      if (!pending.has(c.id)) pending.set(c.id,[]);
      pending.get(c.id).push(event);
    },
    follow(c,world) {
      const list=pending.get(c.id);
      if (!list) return;
      const remaining=[];
      for (const event of list) {
        const elapsed=t-event.at[0];
        const distance=Math.hypot(c.position.x-event.place[0],c.position.z-event.place[1]);
        if (elapsed===60) event.after60={tick:t,position:xy(c.position),distance};
        if (!event.arrival && elapsed>0 && distance<=4) {
          const fruit=(world.plantFoods??[]).filter(f=>f.isAvailable && f.fruit && t+1e-6<f.fruit.decaysAt &&
            Math.hypot(f.position.x-event.place[0],f.position.z-event.place[1])<=10);
          const others=world.creatures.filter(other=>other.id!==c.id &&
            Math.hypot(other.position.x-event.place[0],other.position.z-event.place[1])<=10);
          event.arrival={tick:t,position:xy(c.position),ground:fruit.map(f=>f.id),neighbors:others.map(o=>o.id)};
        }
        if (elapsed<360) remaining.push(event);
        else event.ended='window';
      }
      if (remaining.length) pending.set(c.id,remaining);
      else pending.delete(c.id);
    },
    target(c,target) {
      const item=life(c)?.seen.get(target.id);
      if (item && !item.firstTarget) item.firstTarget={at:stamp(),position:xy(c.position),hunger:c.hunger,thirst:c.thirst};
    },
    form(f) {fruits.set(f.id,{id:f.id,tree:f.fruit.parentId,parent:[f.fruit.parentX,f.fruit.parentZ],landing:xy(f.position),formed:stamp(),due:Math.round(f.fruit.decaysAt),events:[]});},
    ground(f,p,kind) {fruits.get(f.id).events.push({kind,at:stamp(),p:xy(p)});},
    end(f,kind) {fruits.get(f.id).events.push({kind,at:stamp()});},
    pick(c,f) {
      fruits.get(f.id).events.push({kind:'pick',at:stamp(),who:life(c).id,p:xy(f.position),edible:t+1e-6<f.fruit.decaysAt});
    },
    eat(c,f) {fruits.get(f.id).events.push({kind:'eat',at:stamp(),who:life(c).id,p:xy(c.position)});},
    grass(c,b) {grass.push({who:life(c).id,t,at:stamp(),position:xy(c.position),foodPosition:xy(b.position)});},
    death(c,causes) {
      deaths.push({who:life(c).id,t,causes,position:xy(c.position),hunger:c.hunger,thirst:c.thirst});
      for (const event of pending.get(c.id)??[]) event.ended='death';
      pending.delete(c.id);
    },
    path(c) {paths[life(c).id].push([t,...xy(c.position),c.state,c.targetFoodId??null]);},
    exit(c,id) {life(c).exits.set(id,t);},
    entry(c,tree) {
      const l=life(c);
      const pre=before.get(c.id);
      // Count before this individual's act, at its exact pre-move coordinates.
      const near=pre.foods.filter(f=>f.isAvailable && f.fruit && t+1e-6<f.fruit.decaysAt)
        .map(f=>({id:f.id,tree:f.fruit.parentId,d:Math.hypot(pre.position[0]-f.position.x,pre.position[1]-f.position.z)}))
        .filter(f=>f.d<=10);
      events.push({who:l.id,t,tree:tree.id,parent:xy(tree),exit:l.exits.get(tree.id),
        before:pre.position,at:pre.stamp,position:xy(c.position),state:c.state,hunger:pre.hunger,thirst:pre.thirst,near,
        reachable:near.filter(f=>f.d<=0.9).length,sight:near.length});
    },
    async finish(result) {
      const source = new URL('../memory/engineering/fruit-memory-trials.csv',import.meta.url);
      const [header,...lines] = (await readFile(source,'utf8')).trim().split(/\r?\n/);
      const cells = lines.find(line=>line.startsWith([result.seed,replicate,mode,''].join(','))).split(',');
      header.split(',').forEach((field,i)=>assert.equal(String(result[field]??''),cells[i],field));
      assert.equal(events.length,result.returns);
      for (const e of events) assert(e.exit<=e.t && Number.isInteger(e.exit));
      await writeFile(join(dir,replicate+'-'+mode+'.json'),JSON.stringify({events,fruits:[...fruits.values()],paths,grass,deaths,sights,samples,recalls}));
    },
  };
  globalThis.returnTrace=trace;
  return trace;
}
