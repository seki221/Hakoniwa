"""Summarize fruit availability at the previously defined tree-return events."""
import csv
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

root, destination = map(Path, sys.argv[1:3])
destination.mkdir(parents=True, exist_ok=True)
summaries = []
detail = []
for trial in (1, 2, 3):
    for mode in ('record', 'recall'):
        raw = json.loads((root / f'{trial}-{mode}.json').read_text())
        by_tree = defaultdict(list)
        for fruit in raw['fruits']:
            by_tree[fruit['tree']].append(fruit)
        counts = Counter()
        for entry in raw['events']:
            counts['returns'] += 1
            local = [fruit for fruit in entry['near'] if fruit['tree'] == entry['tree']]
            counts['parent_visible'] += bool(local)
            counts['any_visible'] += bool(entry['near'])
            counts['parent_reachable'] += any(fruit['d'] <= 0.9 for fruit in local)
            # First post-action recording occurs after the movement crosses the 8-unit boundary.
            # The stock was captured immediately before that individual's action.
            prior = []
            for fruit in by_tree[entry['tree']]:
                for event in fruit['events']:
                    if (event['kind'] != 'pick' or not event.get('edible')
                            or event['who'] == entry['who']
                            or event['at'] >= entry['at']
                            or event['at'][0] < max(entry['exit'], entry['t'] - 180)
                            or fruit['due'] <= entry['t']
                            or math.dist(entry['before'], event['p']) > 10):
                        continue
                    later = [e for e in fruit['events']
                             if e['at'] > event['at'] and e['at'] < entry['at']]
                    if any(e['kind'] in ('released', 'pick') for e in later):
                        continue
                    eaten = next((e for e in later if e['kind'] == 'eat'
                                  and e.get('who') == event['who']), None)
                    prior.append((fruit, event, eaten))
            later_pick = any(
                e['kind'] == 'pick' and e.get('edible') and e.get('who') == entry['who']
                and entry['at'] < e['at'] and e['at'][0] <= entry['t'] + 60
                for fruit in by_tree[entry['tree']] for e in fruit['events']
            )
            counts['parent_pick_within60'] += later_pick
            counts['empty_parent_pick_within60'] += later_pick and not local
            recent_rot = False
            for fruit in by_tree[entry['tree']]:
                ground = None
                for event in fruit['events']:
                    if event['at'] >= entry['at']:
                        break
                    if event['kind'] in ('drop', 'released'):
                        ground = event['p']
                    elif event['kind'] == 'pick' and event.get('edible'):
                        ground = None
                    elif event['kind'] == 'rot':
                        if (ground is not None and event['at'][0] >= max(entry['exit'], entry['t'] - 180)
                                and math.dist(entry['before'], ground) <= 10):
                            recent_rot = True
                        ground = None
            counts['ground_rot_recent'] += recent_rot
            counts['other_pick_recent'] += bool(prior)
            counts['other_eat_recent'] += any(eaten for _, _, eaten in prior)
            counts['empty_and_other_pick'] += bool(prior) and not local
            counts['empty_and_other_eat'] += any(eaten for _, _, eaten in prior) and not local
            for fruit, pick, eaten in prior:
                detail.append({
                    'trial': trial, 'mode': mode, 'who': entry['who'], 'returnMinute': entry['t'],
                    'exitMinute': entry['exit'], 'tree': entry['tree'],
                    'returnX': round(entry['before'][0], 3), 'returnZ': round(entry['before'][1], 3),
                    'state': entry['state'], 'sameTreeVisible': len(local),
                    'anyVisible': len(entry['near']), 'fruit': fruit['id'],
                    'formedMinute': fruit['formed'][0],
                    'dropMinute': next((e['at'][0] for e in fruit['events'] if e['kind'] == 'drop'), ''),
                    'pickMinute': pick['at'][0], 'picker': pick['who'],
                    'eatMinute': eaten['at'][0] if eaten else '', 'dueMinute': fruit['due'],
                    'fruitX': round(pick['p'][0], 3), 'fruitZ': round(pick['p'][1], 3),
                    'distanceAtReturn': round(math.dist(entry['before'], pick['p']), 3),
                })
        summaries.append({'trial': trial, 'mode': mode, **counts})
fields = ['trial','mode','returns','parent_visible','any_visible','parent_reachable',
          'other_pick_recent','other_eat_recent','empty_and_other_pick','empty_and_other_eat','ground_rot_recent',
          'parent_pick_within60','empty_parent_pick_within60']
with (destination / 'fruit-return-summary.csv').open('w', newline='') as stream:
    writer = csv.DictWriter(stream, fields, lineterminator='\n')
    writer.writeheader()
    for row in summaries:
        writer.writerow({name: row.get(name, 0) for name in fields})
if detail:
    with (destination / 'fruit-return-details.csv').open('w', newline='') as stream:
        writer = csv.DictWriter(stream, detail[0].keys(), lineterminator='\n')
        writer.writeheader()
        writer.writerows(detail)
print(json.dumps(summaries, ensure_ascii=False, indent=2))
