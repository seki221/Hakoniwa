"""Summarize first in-range observations, fruit outcomes and unseen spoilage."""
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

source, destination = map(Path, sys.argv[1:3])
destination.mkdir(parents=True, exist_ok=True)
summaries, observations = [], []
for trial in (1, 2, 3):
    for mode in ('record', 'recall'):
        data = json.loads((source / f'{trial}-{mode}.json').read_text())
        fruits = {f['id']: f for f in data['fruits']}
        deaths = {d['who']: d for d in data['deaths']}
        seen_fruits = set()
        counts = Counter()
        for sight in data['sights']:
            fruit = fruits[sight['id']]
            death = deaths[sight['who']]
            seen_fruits.add(fruit['id'])
            later = [e for e in fruit['events'] if e['at'] > sight['at'] and e['at'][0] <= death['t']]
            own = next((e for e in later if e['kind'] == 'eat' and e.get('who') == sight['who']), None)
            other = next((e for e in later if e['kind'] == 'eat' and e.get('who') != sight['who']), None)
            ground_rot = next((e for e in later if e['kind'] == 'rot'), None)
            own_pick = next((e for e in later if e['kind'] == 'pick' and e.get('edible') and e.get('who') == sight['who']), None)
            first_pick = next((e for e in later if e['kind'] == 'pick' and e.get('edible')), None)
            counts['other_pick_first'] += bool(first_pick and first_pick['who'] != sight['who'])
            if own:
                outcome = 'self_ate'
            elif other:
                outcome = 'other_ate'
            elif ground_rot:
                outcome = 'ground_rot'
            else:
                outcome = 'other_or_alive_until_death'
            counts[outcome] += 1
            counts['first_sights'] += 1
            counts['first_target'] += bool(sight['firstTarget'])
            target = sight['firstTarget']
            chosen = None
            if target and target['at'][0] < fruit['due']:
                counts['target_valid'] += 1
                after_target = [e for e in fruit['events'] if e['at'] > target['at']
                                and e['at'][0] <= death['t'] and e['kind'] == 'pick' and e.get('edible')]
                chosen = after_target[0] if after_target else None
                if not chosen:
                    counts['target_no_pick'] += 1
                elif chosen['who'] == sight['who']:
                    counts['target_self_first'] += 1
                else:
                    counts['target_other_first'] += 1
            counts['self_pick'] += bool(own_pick)
            selected = own or other or ground_rot
            observations.append({
                'trial': trial, 'mode': mode, 'who': sight['who'], 'fruit': fruit['id'],
                'tree': fruit['tree'], 'sightMinute': sight['at'][0], 'sightSeq': sight['at'][1],
                'x': sight['position'][0], 'z': sight['position'][1], 'fruitX': sight['fruitPosition'][0],
                'fruitZ': sight['fruitPosition'][1], 'hunger': sight['hunger'], 'thirst': sight['thirst'],
                'state': sight['state'],
                'dueMinute': fruit['due'],
                'firstTargetMinute': target['at'][0] if target else '',
                'firstTargetHunger': target['hunger'] if target else '',
                'firstTargetThirst': target['thirst'] if target else '',
                'firstTargetValid': bool(target and target['at'][0] < fruit['due']),
                'firstPickAfterTarget': chosen['at'][0] if chosen else '',
                'firstPickerAfterTarget': chosen.get('who','') if chosen else '',
                'firstPickMinute': first_pick['at'][0] if first_pick else '',
                'firstPicker': first_pick.get('who','') if first_pick else '',
                'outcome': outcome, 'outcomeMinute': selected['at'][0] if selected else '',
                'actor': selected.get('who','') if selected else '',
                'deathMinute': death['t'], 'deathCauses': '|'.join(death['causes']),
            })
        for fruit in fruits.values():
            if any(e['kind'] == 'drop' for e in fruit['events']):
                counts['fell'] += 1
            if any(e['kind'] == 'rot' for e in fruit['events']):
                counts['ground_rotted'] += 1
                counts['ground_rotted_unseen'] += fruit['id'] not in seen_fruits
        summaries.append({'trial':trial,'mode':mode, **counts})
fields = ['trial','mode','first_sights','first_target','target_valid','target_self_first','target_other_first','target_no_pick',
          'self_pick','self_ate','other_pick_first','other_ate',
          'ground_rot','other_or_alive_until_death','fell','ground_rotted','ground_rotted_unseen']
with (destination/'fruit-sight-summary.csv').open('w',newline='') as file:
    writer = csv.DictWriter(file,fields,lineterminator='\n')
    writer.writeheader()
    for row in summaries:
        writer.writerow({key:row.get(key,0) for key in fields})
with (destination/'fruit-sight-observations.csv').open('w',newline='') as file:
    writer = csv.DictWriter(file,observations[0].keys(),lineterminator='\n')
    writer.writeheader()
    writer.writerows(observations)
print(json.dumps(summaries,ensure_ascii=False,indent=2))
