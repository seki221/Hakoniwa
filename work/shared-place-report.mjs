// node work/shared-place-report.mjs <output directory of compare-fruit-carry.mjs --places>
// Add --write to refresh the observation-only map samples in the app.
import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const dir = process.argv[2];
const series = {};
const windows = [[723, 1254], [19431, 20028], [30690, 31152]];
const stops = [743, 803, 823, 935, 985, 1108, 1178, 1194, 19531, 19665, 19677, 19718, 19756, 20016, 30773, 30831];
const milestones = new Set([...windows.flat(), ...stops]);
const round = x => Math.round(x * 10) / 10;

// A return is counted at most once per contact, even if many old samples overlap.
// The midpoint is a measurement for this comparison only. Neither animal knows it.
function samePlace(trail, memories, gaps, last) {
  const matches = [];
  for (const [index, { out, back }] of gaps.entries()) {
    if (!back || back - out < 60) continue;
    const end = gaps[index + 1]?.out ?? last + 1;
    search: for (const learned of memories) {
      if (learned >= out || back - learned >= 4320) continue;
      const [, , , , , , , a, b] = trail[learned];
      const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
      const distance = p => Math.hypot(p[0] - x, p[1] - z);
      let left = false;
      for (let t = out; t < back; t++) {
        if (distance(trail[t][7]) > 8 && distance(trail[t][8]) > 8) { left = true; break; }
      }
      if (!left) continue;
      for (let t = back; t < Math.min(end, learned + 4320); t++) {
        if (distance(trail[t][7]) <= 4 && distance(trail[t][8]) <= 4) {
          matches.push({ learned, out, back, returned: t, x: round(x), z: round(z) });
          break search;
        }
      }
    }
  }
  return matches;
}

for (const scenario of ['000', '111', '111-recall']) {
  const prefix = join(dir, scenario + '-pairs');
  const { pairs, experience, basins } = JSON.parse(await readFile(prefix + '.json', 'utf8'));
  const pair = pairs.find(p => p.start === 28 && p.ids.join() === '16,17');
  assert(pair);
  const trail = [];
  const lines = createInterface({ input: createReadStream(prefix + '.jsonl'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.includes(',28,16,17,')) continue;
    const row = JSON.parse(line);
    if (row[1] === pair.start && row[2] === 16 && row[3] === 17) trail[row[0]] = row;
    if (row[0] >= pair.last) break;
  }
  assert.equal(trail.filter(Boolean).length, pair.last - pair.start + 1);
  const memories = experience.filter(r => r[1] === 16 && r[2] === 'learn').map(r => r[0]).reverse();
  const matches = samePlace(trail, memories, pair.gaps, pair.last);
  const long = pair.gaps.filter(g => g.back && g.back - g.out >= 60).length;
  const returns = pair.gaps.filter(g => g.back).length;
  const visits = pair.ids.map(id => {
    const entries = experience.filter(r => r[1] === id);
    const used = new Set(entries.filter(r => r[2] === 'recall').map(r => r[3]));
    return { id, used: used.size, reached: entries.filter(r => r[2] === 'return' && used.has(r[3])).length };
  });
  console.log(scenario, { returns, long, shared: matches.length, visits, births: pair.births });
  await writeFile(prefix + '-returns.json', JSON.stringify(matches, null, 2));
  const paths = windows.map(([start, end]) => trail.slice(start, end + 1)
    .filter(([t]) => milestones.has(t) || t % 10 === 0)
    .map(([tick, , , , distance, near, , a, b]) => ({
      tick, distance, near, positions: [a, b].map(([x, z, state]) => ({ x: round(x), z: round(z), state })),
    })));
  series[scenario] = { returns, long, shared: matches.length, paths };
  if (scenario === '111') series.water = basins.slice(0, 5).map(b =>
    ({ x: round(b.position.x), z: round(b.position.z), r: b.size[0] / 2 }));
}
const output = new URL('../src/components/sharedPaths42.json', import.meta.url);
if (process.argv.includes('--write')) await writeFile(output, JSON.stringify(series) + '\n');
else assert.deepEqual(series, JSON.parse(await readFile(output, 'utf8')));
