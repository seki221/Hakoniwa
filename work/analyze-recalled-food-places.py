"""Summarize actual recalled locations and subsequent arrivals in five replayed worlds."""
import csv
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

root, output = map(Path, sys.argv[1:3])
output.mkdir(parents=True, exist_ok=True)
summaries, details = [], []
for trial in range(5):
    data = json.loads((root / f'{trial}-recall.json').read_text())
    assert len(data['deaths']) > 0
    meals = defaultdict(list)
    for fruit in data['fruits']:
        for event in fruit['events']:
            if event['kind'] == 'eat':
                meals[event['who']].append({'type':'fruit','at':event['at'],'position':event['p'],'id':fruit['id']})
    for event in data['grass']:
        meals[event['who']].append({'type':'grass','at':event['at'],'position':event['position'],'id':''})
    first = {}
    for event in data['recalls']:
        first.setdefault(event['who'], event)
    counts = Counter()
    for event in data['recalls']:
        source_ids = {f['id'] for f in event['sourceGround']}
        dest_ids = {f['id'] for f in event['ground']}
        counts['allDestGround'] += bool(dest_ids)
        counts['allSourceGround'] += bool(source_ids)
        counts['allArrived'] += bool(event['arrival'])
        counts['allArrivedWithGround'] += bool(event['arrival'] and event['arrival']['ground'])
    for who, e in first.items():
        source = {f['id'] for f in e['sourceGround']}
        dest = {f['id'] for f in e['ground']}
        arrived = e['arrival'] is not None
        nearby_meals = [meal for meal in meals[who] if e['at'] < meal['at'] and
                        meal['at'][0] <= e['at'][0]+360 and math.dist(meal['position'],e['place'])<=10]
        fruit_meals = [meal for meal in nearby_meals if meal['type']=='fruit']
        grass_meals = [meal for meal in nearby_meals if meal['type']=='grass']
        others = [person for person in e['neighbors'] if person['id'] != e['companion']]
        source_others = [person for person in e['sourceNeighbors'] if person['id'] != e['companion']]
        arrival_others = [person for person in e['arrival']['neighbors'] if person != e['companion']] if arrived else []
        counts['individuals'] += 1
        counts['experiencedFoodGain'] += e['experience']['food'] > 0
        counts['experiencedFoodGainDestFruit'] += e['experience']['food'] > 0 and bool(dest)
        counts['destGround'] += bool(dest)
        counts['sourceGround'] += bool(source)
        counts['destOnlyFruit'] += bool(dest - source)
        counts['sourceOnlyFruit'] += bool(source - dest)
        counts['destFruitingTree'] += bool(e['bearing'])
        counts['destNeighbors'] += bool(e['neighbors'])
        counts['destOtherNotCompanion'] += bool(others)
        counts['destFruitAndOtherNotCompanion'] += bool(dest and others)
        counts['destFruitAndNeighbor'] += bool(dest and e['neighbors'])
        counts['arrived'] += arrived
        counts['diedWithinWindow'] += e['ended'] == 'death'
        counts['arrivedWithGround'] += bool(arrived and e['arrival']['ground'])
        counts['arrivedWithNeighbor'] += bool(arrived and e['arrival']['neighbors'])
        counts['arrivedWithOtherNotCompanion'] += bool(arrival_others)
        counts['arrivedWithFruitAndOtherNotCompanion'] += bool(arrived and e['arrival']['ground'] and arrival_others)
        counts['arrivedWithFruitAndNeighbor'] += bool(arrived and e['arrival']['ground'] and e['arrival']['neighbors'])
        counts['sameFruitAtArrival'] += bool(arrived and dest.intersection(e['arrival']['ground']))
        counts['ateFruitNearPlace'] += bool(fruit_meals)
        counts['ateGrassNearPlace'] += bool(grass_meals)
        distance = math.dist(e['from'],e['place'])
        details.append({
            'trial':trial,'who':who,'minute':e['at'][0], 'sequence':e['at'][1],
            'fromX':e['from'][0], 'fromZ':e['from'][1], 'placeX':e['place'][0], 'placeZ':e['place'][1],
            'distance':distance,'hunger':e['hunger'],'weight':e['weight'],
            'experienceFood':e['experience']['food'],'experienceWater':e['experience']['water'],
            'experienceRest':e['experience']['rest'],
            'sourceFruitCount':len(source),'destFruitCount':len(dest),'destOnlyFruitCount':len(dest-source),
            'sourceOnlyFruitCount':len(source-dest),'destFruitingFoodCount':len(e['bearing']),
            'sourceNeighborCount':len(e['sourceNeighbors']),'destNeighborCount':len(e['neighbors']),
            'sourceOtherNotCompanion':len(source_others), 'destOtherNotCompanion':len(others),
            'arrivalMinute':e['arrival']['tick'] if arrived else '',
            'arrivalFruitCount':len(e['arrival']['ground']) if arrived else '',
            'arrivalNeighborCount':len(e['arrival']['neighbors']) if arrived else '',
            'arrivalOtherNotCompanion':len(arrival_others) if arrived else '',
            'sameFruitAtArrival':bool(arrived and dest.intersection(e['arrival']['ground'])),
            'ateFruitNearPlace':bool(fruit_meals), 'ateGrassNearPlace':bool(grass_meals),
            'firstFruitMealMinute':min((meal['at'][0] for meal in fruit_meals),default=''),
            'firstGrassMealMinute':min((meal['at'][0] for meal in grass_meals),default=''),
            'distanceAfter60':e['after60']['distance'] if e['after60'] else '',
            'ended':e['ended'] or '',
        })
    summaries.append({'trial':trial,'allRecalls':len(data['recalls']),**counts})
fields=['trial','allRecalls','allDestGround','allSourceGround','allArrived','allArrivedWithGround',
        'individuals','experiencedFoodGain','experiencedFoodGainDestFruit','destGround','sourceGround','destOnlyFruit','sourceOnlyFruit',
        'destFruitingTree','destNeighbors','destOtherNotCompanion','destFruitAndNeighbor','destFruitAndOtherNotCompanion',
        'arrived','diedWithinWindow','arrivedWithGround','arrivedWithNeighbor',
        'arrivedWithOtherNotCompanion','arrivedWithFruitAndNeighbor','arrivedWithFruitAndOtherNotCompanion','sameFruitAtArrival',
        'ateFruitNearPlace','ateGrassNearPlace']
for filename, rows, names in [
    ('recalled-food-summary.csv', summaries, fields),
    ('recalled-food-individuals.csv', details, list(details[0])),
]:
    with (output/filename).open('w',newline='') as file:
        writer=csv.DictWriter(file,names,lineterminator='\n')
        writer.writeheader()
        for row in rows:
            writer.writerow({key:row.get(key,0) for key in names})
print(json.dumps(summaries,ensure_ascii=False,indent=2))
