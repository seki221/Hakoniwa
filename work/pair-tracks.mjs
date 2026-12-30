// Observer for node work/compare-fruit-carry.mjs --pairs. Never draws random numbers.
import assert from 'node:assert/strict';
import { closeSync, openSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';

const number = id => Number(id.split('_').at(-1));
const rounded = n => Math.round(n * 100) / 100;
const from = 15 * 1440;
const until = 25 * 1440;
const totals = () => ({ pairs: 0, reunited: 0, returns: 0, afterHour: 0,
  minutes: 0, near: 0, far: 0, blocked: 0, attempt: 0, births: 0 });
const point = c => [rounded(c.position.x), rounded(c.position.z), c.state,
  c.targetWaterSourceId ?? c.familiarWaterSourceId, c.targetFoodId, rounded(c.hunger),
  rounded(c.thirst), rounded(c.stamina), !!c.heldItem];

export function createPairTracker(dir, scenario, initial) {
  const prefix = join(dir, scenario + '-pairs');
  const file = openSync(prefix + '.jsonl', 'w');
  let buffer = '';
  const pairs = [];
  const experience = [];
  const middle = { existing: totals(), new: totals() };
  const checks = new Map();
  let active = new Map();
  return {
    eligible(id, close, fed) {
      checks.set(id, !close ? 'far' : fed ? 'attempt' : 'blocked');
    },
    record(tick, world, deaths, trackPlaces) {
      const byId = new Map(world.creatures.map(c => [c.id, c]));
      const current = new Map();
      for (const mother of world.creatures) {
        if (mother.sex !== 'FEMALE' || !mother.partnerId) continue;
        const father = byId.get(mother.partnerId);
        assert.equal(father.partnerId, mother.id);
        const key = mother.id + '/' + father.id;
        const distance = mother.position.distanceTo(father.position);
        const near = distance <= 8;
        let pair = active.get(key);
        if (!pair) {
          assert(near);
          pair = { start: tick, ids: [number(mother.id), number(father.id)], gaps: [],
            near: 0, far: 0, blocked: 0, attempt: 0, births: [], end: null };
          pairs.push(pair);
        }
        pair.last = tick;
        if (trackPlaces && pair.start === 28 && pair.ids[0] === 16 && pair.ids[1] === 17) {
          for (const c of [mother, father]) {
            const memory = c.sharedExperience;
            if (!memory) continue;
            const now = age => Math.abs(age - c.age) < 1e-6;
            const note = (kind, p) => experience.push([tick, number(c.id), kind,
              tick - Math.round((c.age - p.age) * 10), rounded(p.x), rounded(p.z),
              rounded(p.food), rounded(p.water), rounded(p.rest)]);
            for (const p of memory.places) {
              if (now(p.age)) note('learn', p);
              if (now(p.returnedAt)) note('return', p);
            }
            if (memory.lastRecall && now(memory.lastRecall.age + 0.1)) note('recall', memory.lastRecall.place);
          }
        }
        current.set(key, pair);
        const check = checks.get(mother.id);
        if (check) {
          assert.equal(near, check !== 'far');
          pair[check]++;
        }
        const birth = check === 'attempt' && world.creatures.some(c =>
          c.parentIds[0] === mother.id && c.parentIds[1] === father.id && c.age === 0);
        if (birth) pair.births.push(tick);
        const gap = pair.gaps.at(-1);
        if (tick > from && tick <= until) {
          const group = pair.start <= from ? middle.existing : middle.new;
          if (tick === Math.max(from + 1, pair.start)) group.pairs++;
          group.minutes++;
          if (near) group.near++;
          if (check) group[check]++;
          if (birth) group.births++;
          if (near && gap && !gap.back) {
            if (!pair.gaps.some(g => g.back > from)) group.reunited++;
            group.returns++;
            if (tick - gap.out >= 60) group.afterHour++;
          }
        }
        if (near) {
          pair.near++;
          if (gap && !gap.back) gap.back = tick;
        } else if (!gap || gap.back) pair.gaps.push({ out: tick, back: null });
        buffer += JSON.stringify([tick, pair.start, ...pair.ids, rounded(distance), near,
          check, point(mother), point(father)]) + '\n';
      }
      for (const [key, p] of active) {
        if (current.has(key)) continue;
        p.end = deaths.filter(d => key.split('/').includes(d.creature.id))
          .map(d => [number(d.creature.id), d.causes]);
        assert(p.end.length);
      }
      active = current;
      checks.clear();
      if (buffer.length >= 262144) {
        writeSync(file, buffer);
        buffer = '';
      }
    },
    finish(sum) {
      writeSync(file, buffer);
      closeSync(file);
      writeFileSync(prefix + '.json', JSON.stringify({ basins: initial.waterBasins, pairs, middle, experience }));
      assert.equal(pairs.length, sum.pairs);
      for (const p of pairs) {
        const apart = p.gaps.reduce((s, gap) => s + (gap.back ?? p.last + 1) - gap.out, 0);
        assert.equal(p.near + apart, p.last - p.start + 1);
      }
      assert.equal(pairs.reduce((s, p) => s + p.attempt, 0), sum.attempts);
      assert.equal(pairs.reduce((s, p) => s + p.blocked, 0), sum.blocked);
      assert.equal(pairs.reduce((s, p) => s + p.far, 0), sum.apart);
      assert.equal(pairs.flatMap(p => p.births).length, sum.births);
    },
  };
}
