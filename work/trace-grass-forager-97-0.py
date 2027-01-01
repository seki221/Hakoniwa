"""Reconstruct grass and ground fruit around creature 18's existing 10-minute path."""
import csv
import json
import math
import sys
from pathlib import Path

sight_file, trace_file, output = map(Path, sys.argv[1:4])
sight = json.loads(sight_file.read_text())
trace = json.loads(trace_file.read_text())
output.mkdir(parents=True, exist_ok=True)
who = 'creature_18@0'
recall = next(e for e in trace['recalls'] if e['who'] == who)
assert recall['at'][0] == 5384 and recall['arrival']['tick'] == 5532
place = recall['place']
meal = next(e for e in trace['grass'] if e['who'] == who and e['t'] > 5744)
assert meal['t'] == 5799 and meal['id'] == 'grass_seed_3232'
changes = sorted(trace['grassTimeline'], key=lambda e: e['at'])
fruit_events = sorted(((e['at'], f, e) for f in trace['fruits'] for e in f['events']
                       if e['kind'] in ('drop','released','pick','rot','rot-held','lost-water')),
                      key=lambda x: x[0])
blades, ground = {}, {}
i = j = 0
paths, foods = [], []
for sample in sight['samples'][who]:
    tick, x, z, satiety, thirst, state, target = sample
    if tick < 5530: continue
    if tick > 5840: break
    # The position and body values are pre-action in this minute. The prior
    # minute's complete food state is reproducible without assuming the order
    # of food updates and other creatures' actions in the current minute.
    while i < len(changes) and changes[i]['at'][0] < tick:
        e = changes[i]
        if e['kind'] in ('initial','sprout'):
            assert e['id'] not in blades
            blades[e['id']] = e['position']
        else:
            assert e['id'] in blades
            del blades[e['id']]
        i += 1
    while j < len(fruit_events) and fruit_events[j][0][0] < tick:
        _, fruit, e = fruit_events[j]
        if e['kind'] in ('drop','released'):
            ground[fruit['id']] = (e['p'], fruit['due'])
        else:
            ground.pop(fruit['id'], None)
        j += 1
    center = (x,z)
    nearby_grass = sorted((math.dist(center,pos),id,pos) for id,pos in blades.items()
                          if math.dist(center,pos) <= 10)
    nearby_fruit = sorted((math.dist(center,pos),id,pos) for id,(pos,due) in ground.items()
                          if due > tick and math.dist(center,pos) <= 10)
    next_changes=[]
    for e in changes[i:]:
        if e['at'][0] != tick: break
        if math.dist(center,e['position']) <= 10: next_changes.append(e)
    next_fruit=[]
    for stamp, fruit, e in fruit_events[j:]:
        if stamp[0] != tick: break
        if 'p' in e and math.dist(center,e['p']) <= 10: next_fruit.append(e)
    for kind, items in (('grass',nearby_grass),('groundFruit',nearby_fruit)):
        for distance,id,pos in items:
            foods.append({'minute':tick,'kind':kind,'id':id,'x':pos[0],'z':pos[1], 'distance':distance})
    paths.append({'minute':tick,'x':x,'z':z,'satiety':satiety,'thirst':thirst,'state':state,'targetFoodId':target or '',
                  'distanceToRememberedPlace':math.dist(center,place),
                  'edibleGrassPreviousMinute':len(nearby_grass),
                  'nearestGrassId':nearby_grass[0][1] if nearby_grass else '',
                  'nearestGrassDistance':nearby_grass[0][0] if nearby_grass else '',
                  'grassWithinEatingDistance':sum(d <= .9 for d,_,_ in nearby_grass),
                  'groundFruitPreviousMinute':len(nearby_fruit),
                  'nearestFruitDistance':nearby_fruit[0][0] if nearby_fruit else '',
                  'sameMinuteLocalGrassChanges':len(next_changes),
                  'sameMinuteLocalFruitPositionedChanges':len(next_fruit)})
    if tick == 5800:
        assert meal['id'] not in blades
# Independent check against the earlier post-step arrival observation.
state = {}
for e in changes:
    if e['at'][0] > 5532: break
    if e['kind'] in ('initial','sprout'): state[e['id']] = e['position']
    else: del state[e['id']]
assert sum(math.dist(pos,place) <= 10 for pos in state.values()) == recall['arrival']['grassCount'] == 12
assert any(item['id'] == meal['id'] and item['minute'] == 5790 for item in foods)
for name, data in [('forager-18-path.csv',paths),('forager-18-nearby-food.csv',foods)]:
    with (output/name).open('w',newline='') as file:
        writer=csv.DictWriter(file,data[0].keys(),lineterminator='\n');writer.writeheader();writer.writerows(data)
print('meal',meal)
for row in paths:
    if row['minute'] in (5530,5580,5640,5700,5730,5740,5750,5780,5790,5800,5840):
        print(row)
