// Read-only hooks in the temporary replay bundle. Simulation coordinates use x,z.
import assert from 'node:assert/strict';

const rounded = v => Math.round(v * 1000) / 1000;
const point = p => ({x:rounded(p.x),z:rounded(p.z)});
const dist = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
export const fruitPathsPlugin = {
  name:'fruit-paths',
  transform(code,id) {
    function hook(anchor, inserted) {
      assert.equal(code.split(anchor).length,2,anchor);
      code = code.replace(anchor, inserted+'\n'+anchor);
    }
    if (id.endsWith('/plantEcology.ts')) {
      hook('fruits.push({ ...food, position, isAvailable: true });','globalThis.fruitProbe.drop(food);');
      hook('newSeeds.push(seedAt(food.id','globalThis.fruitProbe.finishFruit(food,"rot");');
      hook('reserves -= FRUIT_COST;','globalThis.fruitProbe.form(fruits.at(-1));');
      hook('deaths++;','globalThis.fruitProbe.treeDeath(tree);');
    } else if (id.endsWith('/fruitInteractions.ts')) {
      hook('const meal = rememberTaste','globalThis.fruitProbe.eat(creature,food);');
      hook('world.plantFoods = world.plantFoods.filter','globalThis.fruitProbe.pick(creature,food);');
      hook('leaveSeeds(world, [seedAt(food.id, food.fruit, food.position','globalThis.fruitProbe.finishFruit(food,"rot");');
      hook('return releaseItem(creature);','if (now + 1e-6 >= food.fruit.decaysAt) globalThis.fruitProbe.finishFruit(food,"rot-held");');
    } else if (id.endsWith('/movement.ts')) {
      hook('const { place, weight } = recall;', 'globalThis.fruitProbe.recall(creature,recall.place);');
    } else if (id.endsWith('/foodSeeking.ts')) {
      hook('if (!target) {',`if (target?.kind === 'FRUIT' && globalThis.fruitProbe.tracking(creature.id)) {
        const neutral = { ...creature, tasteMemory: { ...creature.tasteMemory } };
        delete neutral.tasteMemory.FRUIT;
        const alternative = findNearestFood(neutral, grassBlades, plantFoods, hungry, ecology);
        globalThis.fruitProbe.seek(creature,target,alternative?.id);
      }`);
    } else return;
    return code;
  },
};
export function traceFruitPaths(world,seed,mode) {
  let t=0;
  const trees=new Map(), fruits=new Map(), lives=[], tracked=new Map();
  function wants(c) {
    return seed===173 ? mode==='recall' && c.generation>=4 :
      seed===97 && ((mode==='record' && c.id==='creature_39' && t===39233) ||
      (mode==='recall' && c.id==='creature_20' && t===2354));
  }
  function registerTrees(list) {
    for (const tree of list) if (!trees.has(tree.id)) trees.set(tree.id,{id:tree.id,...point(tree),start:t,end:null});
  }
  registerTrees(world.trees);
  const probe = {
    treeDeath(tree) { trees.get(tree.id).end=t; },
    form(f) { fruits.set(f.id,{id:f.id,tree:f.fruit.parentId,...point(f.position),formed:t,drop:null,due:Math.round(f.fruit.decaysAt),end:null,outcome:null,picks:[]}); },
    drop(f) { fruits.get(f.id).drop=t; },
    finishFruit(f,outcome) { Object.assign(fruits.get(f.id),{end:t,outcome}); },
    pick(c,f) { fruits.get(f.id).picks.push({t,id:c.id,...point(c.position)}); },
    eat(c,f) {
      probe.finishFruit(f,'eaten');
      tracked.get(c.id)?.meals.push({t,id:f.id,tree:f.fruit.parentId,...point(c.position)});
    },
    recall(c,p) { tracked.get(c.id)?.recalls.push({t,...point(p),from:point(c.position),sampledAt:t-Math.round((c.age-p.age)*10)-1,food:p.food,water:p.water,rest:p.rest}); },
    tracking(id) { return tracked.has(id); },
    seek(c,target,alternative) {
      const l=tracked.get(c.id);
      if (!l || !target || target.kind!=='FRUIT') return;
      const last=l.seeks.at(-1);
      if (last?.end===t-1 && last.id===target.id) { last.end=t; if (alternative!==target.id) last.changedMinutes++; return; }
      l.seeks.push({t,end:t,id:target.id,firstAlternative:alternative??null,changedMinutes:Number(alternative!==target.id),...point(c.position),distance:rounded(dist(c.position,target.position)),known:c.knownFoodIds?.includes(target.id)??false});
    },
  };
  globalThis.fruitProbe=probe;
  function track(c,liveTrees,available) {
    if (c.age===0 && wants(c)) {
      const life={id:c.id,birth:t,generation:c.generation,path:[],meals:[],recalls:[],visits:[],seeks:[],inside:new Map()};
      lives.push(life);
      tracked.set(c.id,life);
    }
    const l=tracked.get(c.id);
    if (!l) return;
    if (t%30===0 || c.age===0) l.path.push([t,rounded(c.position.x),rounded(c.position.z),c.state,c.targetFoodId]);
    // Exit at >10 to avoid counting grazing of the eight-unit boundary as a return.
    for (const [id,v] of l.inside) if (trees.get(id).end===t || dist(c.position,trees.get(id))>10) {
      v.end=t-1; l.inside.delete(id);
    }
    for (const tree of liveTrees) {
      if (!l.inside.has(tree.id) && dist(tree,c.position)<=8) {
        const visit={tree:tree.id,start:t,end:null,available:available.filter(f=>f.isAvailable && f.fruit.parentId===tree.id).length};
        l.visits.push(visit); l.inside.set(tree.id,visit);
      }
    }
  }
  return {
    begin(tick) { t=tick; },
    step({world,deaths}) {
      registerTrees(world.trees);
      for (const {creature:c} of deaths) {
        const l=tracked.get(c.id);
        if (l) {
          l.death=t; l.path.push([t,rounded(c.position.x),rounded(c.position.z),c.state,c.targetFoodId]);
          for (const v of l.inside.values()) v.end=t;
          delete l.inside;
          tracked.delete(c.id);
        }
      }
      for (const c of world.creatures) track(c,world.trees,world.plantFoods);
    },
    finish() { return {trees:[...trees.values()],fruits:[...fruits.values()],lives}; },
  };
}
