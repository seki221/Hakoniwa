import assert from 'node:assert/strict';

// Instrument only the temporary bundle. A sprout can be eaten in its first minute.
export const grassTrace = {
  name: 'grass-trace',
  transform(code, id) {
    if (id.endsWith('/grassEcology.ts')) {
      return code.replace('if (!life || now >= life.expiresAt) continue;',
        'if (!life || now >= life.expiresAt) { globalThis.grassEvent("wither", blade); continue; }')
        .replace('if (reserves <= 0) continue;',
          'if (reserves <= 0) { globalThis.grassEvent("wither", blade); continue; }')
        .replace('germinations++;', 'globalThis.grassEvent("sprout", blade); germinations++;');
    }
    if (id.endsWith('/fruitInteractions.ts')) return code.replace('const meal = rememberTaste(',
      'globalThis.fruitEvent(creature.id); const meal = rememberTaste(');
    if (id.endsWith('/stepWorld.ts')) return code.replace('world.grassBlades = grassBlades.filter',
      'globalThis.grassEvent("eat", grassBlades.find(b => b.id === food.id), creature.id); world.grassBlades = grassBlades.filter');
  },
};

export function traceSites(world, stage) {
  let t = 0;
  const grass = [], returns = [], lives = [], living = new Map();
  const point = ({position:{x,z}}) => ({x,z});
  function enter(c) {
    const life = {id:c.id, sex:c.sex, gen:c.generation, birth:t, ...point(c), parents:c.parentIds, grassMeals:0, fruits:[]};
    lives.push(life);
    living.set(c.id,life);
  }
  world.creatures.forEach(enter);
  globalThis.fruitEvent = id => living.get(id).fruits.push(t);
  globalThis.grassEvent = (kind, blade, id) => {
    grass.push({t,kind,...point(blade)});
    if (id) {
      const life = living.get(id);
      life.grassMeals++;
      life.lastGrass = t;
    }
  };
  world.grassBlades.forEach(b=>globalThis.grassEvent('initial',b));
  return {
    begin(tick) { t = tick; },
    revisit(site,key) { returns.push({...site,t,key}); },
    step({world,deaths}) {
      for (const {creature:c,causes} of deaths) {
        Object.assign(living.get(c.id),{death:t,end:point(c),causes,stage:stage(c),hunger:c.hunger});
        living.delete(c.id);
      }
      for (const c of world.creatures) {
        if (c.age === 0) enter(c);
        const life = living.get(c.id);
        if (stage(c)==='ADULT') life.lastAdult=t;
        if (c.partnerId) life.lastPaired=t;
      }
    },
    finish(world,shared) {
      const count = kind=>grass.filter(e=>e.kind===kind).length;
      assert.equal(count('sprout'),world.grassPopulation.germinations);
      assert.equal(count('eat'),world.grassPopulation.grazed);
      assert.equal(count('initial')+count('sprout')-count('eat')-count('wither'),world.grassBlades.length);
      assert.equal(returns.length,shared);
      assert.equal(lives.length,20+world.populationTotals.births);
      assert.equal(living.size,world.creatures.length);
      return {grass,returns,lives};
    },
  };
}
