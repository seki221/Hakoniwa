"""Compare grass near used and unused remembered locations in paired worlds."""
import csv
from bisect import bisect_right
import json
import math
import sys
from collections import Counter
from pathlib import Path

root, output = map(Path, sys.argv[1:3])
output.mkdir(parents=True, exist_ok=True)
summaries, individuals, meals, example_paths, example_changes = [], [], [], [], []
for trial in range(5):
    for mode in ('record', 'recall'):
        data = json.loads((root / f'{trial}-{mode}.json').read_text())
        expected = 'shadow' if mode == 'record' else 'used'
        assert all(event['kind'] == expected for event in data['recalls'])
        changes = sorted(data['grassTimeline'], key=lambda item: item['at'])
        change_times = [tuple(item['at']) for item in changes]
        first = {}
        for event in data['recalls']:
            first.setdefault(event['who'], event)
        counts = Counter()
        for who, event in first.items():
            tick = event['at'][0]
            end = tick + 360
            example = (trial == 2 and ((who == 'creature_3@0' and tick == 405) or
                                       (mode == 'recall' and who == 'creature_4@0' and tick == 7925)))
            if example:
                actors = [who, 'creature_20@635']
                if who == 'creature_4@0':
                    actors += ['creature_9@0', 'creature_0@0']
                for actor in actors:
                    for sample in data['paths'].get(actor, []):
                        if tick <= sample[0] <= end:
                            example_paths.append({'trial':trial, 'mode':mode, 'observer':who,
                                                  'memoryMinute':tick, 'actor':actor, 'minute':sample[0],
                                                  'x':sample[1], 'z':sample[2], 'action':sample[3],
                                                  'target':sample[4] or ''})
                start = bisect_right(change_times, tuple(event['at']))
                end_index = bisect_right(change_times, (end, float('inf')))
                for change in changes[start:end_index]:
                    if math.dist(change['position'], event['place']) <= 10:
                        example_changes.append({'trial':trial, 'mode':mode, 'observer':who,
                                                'memoryMinute':tick, 'minute':change['at'][0],
                                                'sequence':change['at'][1], 'kind':change['kind'],
                                                'grassId':change['id'], 'eater':change.get('who', ''),
                                                'x':change['position'][0], 'z':change['position'][1]})
            nearby = [meal for meal in data['grass']
                      if event['at'] < meal['at'] and meal['t'] <= end
                      and math.dist(meal['foodPosition'], event['place']) <= 10]
            own = [meal for meal in nearby if meal['who'] == who]
            others = [meal for meal in nearby if meal['who'] != who]
            non_companion = [meal for meal in others if meal['who'].split('@')[0] != event['companion']]
            arrival = event['arrival']
            local_changes = Counter()
            if arrival:
                start = bisect_right(change_times, tuple(event['at']))
                end_index = bisect_right(change_times, (arrival['tick'], float('inf')))
                local_changes.update(change['kind'] for change in changes[start:end_index]
                                     if math.dist(change['position'], event['place']) <= 10)
                assert (event['grassAtPlace'] + local_changes['sprout'] - local_changes['wither'] -
                        local_changes['eat']) == arrival['grassCount']
            # Arrival is recorded after the whole world step, so the same minute
            # cannot be safely ordered as a post-arrival action.
            after_own = [meal for meal in own if arrival and meal['t'] > arrival['tick']]
            after_others = [meal for meal in others if arrival and meal['t'] > arrival['tick']]
            after_non_companion = [meal for meal in non_companion if arrival and meal['t'] > arrival['tick']]
            for meal in nearby:
                phase = ('no_arrival' if not arrival else 'before_arrival' if meal['t'] < arrival['tick']
                         else 'arrival_minute' if meal['t'] == arrival['tick'] else 'after_arrival')
                meals.append({'trial':trial,'mode':mode,'observer':who,'memoryMinute':tick,
                              'arrivalMinute':arrival['tick'] if arrival else '',
                              'eater':meal['who'],'isObserver':meal['who']==who,
                              'isCompanion':meal['who'].split('@')[0]==event['companion'],
                              'mealMinute':meal['t'],'phase':phase,'grassId':meal['id'],
                              'x':meal['foodPosition'][0],'z':meal['foodPosition'][1]})
            counts['individuals'] += 1
            counts['grassAtPlace'] += event['grassAtPlace']
            counts['grassAtSource'] += event['grassAtSource']
            counts['zeroGrassAtPlace'] += event['grassAtPlace'] == 0
            counts['arrivals'] += bool(arrival)
            counts['grassAtArrival'] += arrival['grassCount'] if arrival else 0
            counts['arrivalNoGrass'] += bool(arrival and arrival['grassCount'] == 0)
            counts['ownAteWithin6h'] += bool(own)
            counts['othersAteWithin6h'] += bool(others)
            counts['ownAteAfterArrival'] += bool(after_own)
            counts['othersAteAfterArrival'] += bool(after_others)
            counts['nonCompanionAteAfterArrival'] += bool(after_non_companion)
            counts['ownMealsWithin6h'] += len(own)
            counts['othersMealsWithin6h'] += len(others)
            individuals.append({
                'trial':trial,'mode':mode,'who':who,'kind':event['kind'],
                'minute':tick,'sequence':event['at'][1],
                'fromX':event['from'][0],'fromZ':event['from'][1],
                'placeX':event['place'][0],'placeZ':event['place'][1],
                'hunger':event['hunger'], 'experienceFood':event['experience']['food'],
                'experienceRest':event['experience']['rest'],
                'sourceGrass':event['grassAtSource'],'placeGrass':event['grassAtPlace'],
                'otherAtPlace':len(event['neighbors']),
                'arrivalMinute':arrival['tick'] if arrival else '',
                'arrivalGrass':arrival['grassCount'] if arrival else '',
                'sproutsBeforeArrival':local_changes['sprout'] if arrival else '',
                'witheredBeforeArrival':local_changes['wither'] if arrival else '',
                'grazedBeforeArrival':local_changes['eat'] if arrival else '',
                'ownMealsWithin6h':len(own),'otherMealsWithin6h':len(others),
                'firstOwnMealMinute':own[0]['t'] if own else '',
                'firstOtherMealMinute':others[0]['t'] if others else '',
                'firstOwnAfterArrival':after_own[0]['t'] if after_own else '',
                'firstOtherAfterArrival':after_others[0]['t'] if after_others else '',
                'firstNonCompanionAfterArrival':after_non_companion[0]['t'] if after_non_companion else '',
                'ended':event['ended'] or '',
            })
        summaries.append({'trial':trial,'mode':mode,'directionDecisions':len(data['recalls']),**counts})
fields=['trial','mode','directionDecisions','individuals','grassAtPlace','grassAtSource',
        'zeroGrassAtPlace','arrivals','grassAtArrival','arrivalNoGrass',
        'ownAteWithin6h','othersAteWithin6h','ownAteAfterArrival','othersAteAfterArrival','nonCompanionAteAfterArrival',
        'ownMealsWithin6h','othersMealsWithin6h']
for name,rows,names in [('grass-recall-summary.csv',summaries,fields),
                        ('grass-recall-individuals.csv',individuals,list(individuals[0])),
                        ('grass-recall-meals.csv',meals,list(meals[0])),
                        ('grass-recall-example-paths.csv',example_paths,list(example_paths[0])),
                        ('grass-recall-example-changes.csv',example_changes,list(example_changes[0]))]:
    with (output/name).open('w',newline='') as file:
        writer=csv.DictWriter(file,names,lineterminator='\n')
        writer.writeheader()
        for row in rows:
            writer.writerow({key:row.get(key,0) for key in names})
print(json.dumps(summaries,ensure_ascii=False,indent=2))
