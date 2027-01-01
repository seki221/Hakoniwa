"""Reconstruct fruit and animal distributions for one paired 97 trial."""
import csv
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

source = Path(sys.argv[1])
output = Path(sys.argv[2])
output.mkdir(parents=True, exist_ok=True)
day = 1440
trial = int(sys.argv[4]) if len(sys.argv) > 4 else 2
results = json.loads((source / 'results.json').read_text())
record = next(row for row in results if row['seed'] == 97 and row['replicate'] == trial and row['mode'] == 'record')
recall = next(row for row in results if row['seed'] == 97 and row['replicate'] == trial and row['mode'] == 'recall')
assert record['initial'] == recall['initial'] and record['weather'] == recall['weather']
assert record['extinct'] is not None and recall['extinct'] is not None
common_end = min(record['extinct'], recall['extinct'])
time_step = 30
offset = int(sys.argv[3]) if len(sys.argv) > 3 else 10
assert offset in (10, 20)
summaries = []
timelines = []
for mode in ('record', 'recall'):
    data = json.loads((source / f'{trial}-{mode}.json').read_text())
    events = []
    fruit_by_id = {fruit['id']: fruit for fruit in data['fruits']}
    for fruit in data['fruits']:
        for event in fruit['events']:
            if event['kind'] in ('drop', 'released', 'pick', 'rot', 'rot-held', 'lost-water'):
                events.append((event['at'], fruit, event))
    events.sort(key=lambda value: value[0])
    first_seen = {(s['who'], s['id']):s['at'][0] for s in data['sights']}
    samples = defaultdict(list)
    for who, positions in data['samples'].items():
        for tick, x, z, hunger, thirst, state, target in positions:
            if (tick - offset) % time_step == 0 and tick <= common_end:
                samples[tick].append((who, x, z, hunger, state, target))
    ground = {}
    cursor = 0
    for tick in range(offset, common_end + 1, time_step):
        while cursor < len(events) and events[cursor][0][0] < tick:
            _, fruit, event = events[cursor]
            if event['kind'] in ('drop', 'released'):
                ground[fruit['id']] = event['p']
            else:
                ground.pop(fruit['id'], None)
            cursor += 1
        # Remove fruit changing state in this same minute, so it is available to all sampled
        # individuals throughout the minute. The number excluded is reported.
        unstable = set()
        index = cursor
        while index < len(events) and events[index][0][0] == tick:
            unstable.add(events[index][1]['id'])
            index += 1
        available = {fid: p for fid, p in ground.items()
                     if fid not in unstable and fruit_by_id[fid]['due'] > tick}
        creatures = samples[tick]
        if not creatures:
            continue
        fruit_in_range = []
        neighbors = []
        observer_counts = Counter()
        target_counts = Counter()
        for who, x, z, hunger, state, target in creatures:
            near = [fid for fid, position in available.items() if math.hypot(x-position[0], z-position[1]) <= 10]
            assert all(first_seen.get((who, fid), tick + 1) <= tick for fid in near)
            fruit_in_range.append(len(near))
            observer_counts.update(near)
            neighbors.append(sum(1 for other, ox, oz, *_ in creatures
                                 if other != who and math.hypot(x-ox, z-oz) <= 10))
            if state == 'HEADING_TO_FOOD' and target in available:
                target_counts[target] += 1
        multi_targets = sum(1 for n in target_counts.values() if n >= 2)
        row = {'mode':mode, 'tick':tick, 'population':len(creatures), 'groundFruit':len(available),
               'excludedFruit':sum(fid in ground for fid in unstable),
               'meanNearbyFruit':sum(fruit_in_range)/len(creatures),
               'peopleNearFruit':sum(v>0 for v in fruit_in_range),
               'meanNearbyAnimals':sum(neighbors)/len(creatures),
               'fruitsSeenByTwo':sum(v>=2 for v in observer_counts.values()),
               'groundFruitsSeen':len(observer_counts),
               'fruitTargets':sum(target_counts.values()), 'sharedTargets':multi_targets,
               'peopleSharingTarget':sum(v for v in target_counts.values() if v>=2)}
        timelines.append(row)
    # First selections per individual-fruit; a second individual selecting within an hour
    # shows near-in-time selection, not proof that both continued pursuing at the same time.
    by_fruit = defaultdict(list)
    for sight in data['sights']:
        target = sight['firstTarget']
        fruit = fruit_by_id[sight['id']]
        if target and target['at'][0] <= common_end and target['at'][0] < fruit['due']:
            by_fruit[sight['id']].append((target['at'], sight['who']))
    targets = [sorted(items) for items in by_fruit.values()]
    multiple = [items for items in targets if len({who for _,who in items}) >= 2]
    within_hour = [items for items in multiple if any(
        first[1] != second[1] and second[0][0]-first[0][0] <= 60
        for i, first in enumerate(items) for second in items[i+1:])]
    sampled = [row for row in timelines if row['mode']==mode]
    totals = sum(row['population'] for row in sampled)
    summaries.append({
        'mode':mode, 'snapshots':len(sampled), 'individualSamples':totals,
        'meanPopulation':sum(row['population'] for row in sampled)/len(sampled),
        'meanGroundFruit':sum(row['groundFruit'] for row in sampled)/len(sampled),
        'meanNearbyFruit':sum(row['meanNearbyFruit']*row['population'] for row in sampled)/totals,
        'fractionPeopleNearFruit':sum(row['peopleNearFruit'] for row in sampled)/totals,
        'meanNearbyAnimals':sum(row['meanNearbyAnimals']*row['population'] for row in sampled)/totals,
        'fractionOtherAnimalsNear':sum(row['meanNearbyAnimals']*row['population'] for row in sampled) /
            sum(row['population']*(row['population']-1) for row in sampled),
        'fractionVisibleFruitsByTwo':sum(row['fruitsSeenByTwo'] for row in sampled)/max(1,sum(row['groundFruitsSeen'] for row in sampled)),
        'targetedFruits':len(targets), 'multipleTargeters':len(multiple),
        'targetedWithinHour':len(within_hour), 'snapshotsSharedTarget':sum(row['sharedTargets']>0 for row in sampled),
        'totalFruitTargetSamples':sum(row['fruitTargets'] for row in sampled),
        'peopleSharingTargetSamples':sum(row['peopleSharingTarget'] for row in sampled),
        'excludedFruitTotal':sum(row['excludedFruit'] for row in sampled),
    })
for name, rows in [('fruit-crowding-timeline.csv',timelines),('fruit-crowding-summary.csv',summaries)]:
    with (output/name).open('w',newline='') as file:
        writer=csv.DictWriter(file,rows[0].keys(),lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
if trial == 2:
    example = []
    example_fruit = None
    for mode in ('record', 'recall'):
        data = json.loads((source / f'{trial}-{mode}.json').read_text())
        fruit = next(f for f in data['fruits'] if f['id'] == 'fruit_20')
        signature = (fruit['tree'], fruit['landing'], fruit['formed'][0],
                     next(event['at'][0] for event in fruit['events'] if event['kind'] == 'drop'))
        if example_fruit is None:
            example_fruit = signature
        else:
            assert signature == example_fruit
        for who, positions in data['samples'].items():
            for tick, x, z, hunger, thirst, state, target in positions:
                if 1950 <= tick <= 2130 and math.hypot(x-fruit['landing'][0], z-fruit['landing'][1]) <= 10:
                    example.append({'mode':mode, 'fruit':fruit['id'], 'who':who, 'tick':tick,
                        'x':x, 'z':z, 'distance':math.hypot(x-fruit['landing'][0], z-fruit['landing'][1]),
                        'satiety':hunger, 'state':state, 'target':target or ''})
    with (output/'fruit-crowding-example.csv').open('w',newline='') as file:
        writer=csv.DictWriter(file,example[0].keys(),lineterminator='\n')
        writer.writeheader()
        writer.writerows(example)
print(json.dumps(summaries,ensure_ascii=False,indent=2))
