"""Track the first empty-parent return per lifetime to the next grass or fruit meal."""
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

source = Path(sys.argv[1])
destination = Path(sys.argv[2])
destination.mkdir(parents=True, exist_ok=True)
summary = []
records = []
for trial in (1, 2, 3):
    for mode in ('record', 'recall'):
        data = json.loads((source / f'{trial}-{mode}.json').read_text())
        deaths = {row['who']: row for row in data['deaths']}
        meals = defaultdict(list)
        for item in data['grass']:
            meals[item['who']].append({
                'at': item['at'], 'type': 'grass', 'position': item['position'],
                'foodPosition': item['foodPosition'], 'tree': '', 'fruit': '', 'pickedAt': None,
            })
        for fruit in data['fruits']:
            picks = []
            for event in fruit['events']:
                if event['kind'] == 'pick' and event.get('edible'):
                    picks.append(event)
                if event['kind'] != 'eat':
                    continue
                prior = [pick for pick in picks if pick['who'] == event['who'] and pick['at'] < event['at']]
                meals[event['who']].append({
                    'at': event['at'], 'type': 'fruit', 'position': event['p'],
                    'foodPosition': prior[-1]['p'] if prior else None,
                    'tree': fruit['tree'], 'fruit': fruit['id'],
                    'pickedAt': prior[-1]['at'] if prior else None,
                })
        for values in meals.values():
            values.sort(key=lambda item: item['at'])
        cohort = {}
        for event in sorted(data['events'], key=lambda e: e['at']):
            if any(item['tree'] == event['tree'] for item in event['near']):
                continue
            cohort.setdefault(event['who'], event)
        counts = Counter()
        for who, event in cohort.items():
            death = deaths[who]
            future = [meal for meal in meals[who] if meal['at'] > event['at']]
            meal = future[0] if future else None
            kind = meal['type'] if meal else 'none'
            counts[kind] += 1
            if meal and kind == 'fruit' and meal['tree'] != event['tree']:
                counts['other_tree_fruit'] += 1
            if meal and kind == 'fruit' and meal['pickedAt'] and meal['pickedAt'] < event['at']:
                counts['carried_or_earlier_pick'] += 1
            if not meal:
                for cause in death['causes']:
                    counts['no_meal_' + cause.lower()] += 1
            records.append({
                'trial':trial, 'mode':mode, 'who':who, 'returnMinute':event['t'],
                'returnSeq':event['at'][1], 'tree':event['tree'],
                'returnX':event['before'][0], 'returnZ':event['before'][1],
                'hunger':event['hunger'], 'thirst':event['thirst'], 'stateAfter':event['state'],
                'anyFruitVisible':event['sight'], 'mealType':kind,
                'mealMinute':meal['at'][0] if meal else '',
                'mealTree':meal['tree'] if meal else '', 'mealFruit':meal['fruit'] if meal else '',
                'pickedMinute':meal['pickedAt'][0] if meal and meal['pickedAt'] else '',
                'mealX':meal['position'][0] if meal else '', 'mealZ':meal['position'][1] if meal else '',
                'foodX':meal['foodPosition'][0] if meal and meal['foodPosition'] else '',
                'foodZ':meal['foodPosition'][1] if meal and meal['foodPosition'] else '',
                'deathMinute':death['t'], 'deathCauses':'|'.join(death['causes']),
                'deathX':death['position'][0], 'deathZ':death['position'][1],
            })
        summary.append({'trial':trial,'mode':mode,'individuals':len(cohort), **counts})
fields = ['trial','mode','individuals','grass','fruit','other_tree_fruit',
          'carried_or_earlier_pick','none','no_meal_starvation','no_meal_dehydration','no_meal_old_age']
with (destination / 'after-empty-summary.csv').open('w',newline='') as file:
    writer=csv.DictWriter(file,fields,lineterminator='\n')
    writer.writeheader()
    for row in summary:
        writer.writerow({key:row.get(key,0) for key in fields})
if records:
    with (destination / 'after-empty-individuals.csv').open('w',newline='') as file:
        writer=csv.DictWriter(file,records[0].keys(),lineterminator='\n')
        writer.writeheader()
        writer.writerows(records)
print(json.dumps(summary,ensure_ascii=False,indent=2))
