// node work/summarize-fruit-paths.mjs /path/to/FRUIT_TRACE_DIR > summary.csv
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const dir = process.argv[2];
console.log('layout,mode,creature,birthMinute,deathMinute,generation,meals,parentTrees,treeEntries,reentriesAfterParentMeal,fruitPursuits,pursuitsChangedAtStart,sharedPlaceChoices');
for (const [layout, mode, expected] of [
  [97,'record',[[39233,13]]], [97,'recall',[[2354,5]]],
  [173,'recall',[[62748,32],[76986,0],[83132,15],[104870,19]]],
]) {
  const {lives,fruits} = JSON.parse(readFileSync(join(dir,layout+'-'+mode+'.json'),'utf8'));
  assert.deepEqual(lives.map(l=>[l.birth,l.meals.length]),expected);
  const fruitById = new Map(fruits.map(f=>[f.id,f]));
  for (const life of lives) {
    const {meals, visits, seeks} = life;
    const previousTrees = new Set();
    const firstMeal = new Map();
    for (const meal of meals) {
      const fruit = fruitById.get(meal.id);
      assert.equal(fruit.outcome,'eaten');
      assert.equal(fruit.end,meal.t);
      assert(fruit.drop<=fruit.picks[0].t && fruit.formed<fruit.drop && fruit.end<=fruit.due+1);
      if (!firstMeal.has(meal.tree)) firstMeal.set(meal.tree,meal.t);
    }
    let reentries = 0;
    for (const visit of visits) {
      if (previousTrees.has(visit.tree) && firstMeal.get(visit.tree)<visit.start) reentries++;
      previousTrees.add(visit.tree);
    }
    for (const seek of seeks) assert(Number.isInteger(seek.changedMinutes));
    console.log([layout,mode,life.id,life.birth,life.death,life.generation,meals.length,firstMeal.size,
      visits.length,reentries,seeks.length,seeks.filter(s=>s.firstAlternative!==s.id).length,life.recalls.length].join(','));
  }
}
