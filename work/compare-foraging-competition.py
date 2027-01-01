"""Compare the 17 no-meal cases with paired same-trial eaters and recorded food losses."""
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

cases_file, sight_dir, trace_dir, output = map(Path, sys.argv[1:5])
output.mkdir(parents=True,exist_ok=True)
with cases_file.open(newline='') as f: source=list(csv.DictReader(f))
failures=[r for r in source if not r['mealMinute'] and (int(r['samplesGrass']) or int(r['samplesFruit']))]
assert len(failures)==17
# Greedy descriptive pairing, one distinct comparison in the same trial.
# Prefer same starting state, then similar thirst and time; no causal matching claim.
used=set()
pairs=[]
for r in sorted(failures,key=lambda x:(int(x['trial']),int(x['lowMinute']),x['individual'])):
    options=[x for x in source if x['trial']==r['trial'] and x['mealMinute'] and (x['trial'],x['individual']) not in used]
    control=min(options,key=lambda x:(x['lowState']!=r['lowState'],
                 abs(float(x['lowThirst'])-float(r['lowThirst']))/2 + abs(int(x['lowMinute'])-int(r['lowMinute']))/1440,
                 x['individual']))
    used.add((control['trial'],control['individual']))
    pairs.append((r,control))
rows, paths, events, close_meals = [], [], [], []
for trial in range(5):
    selected=[(idx,case,group) for idx,pair in enumerate(pairs,1)
              for case,group in ((pair[0],'no_meal'),(pair[1],'ate')) if int(case['trial'])==trial]
    old=json.loads((sight_dir/f'{trial}-recall.json').read_text())
    trace=json.loads((trace_dir/f'{trial}-recall.json').read_text())
    grass_by_id={}
    all_grass=[]
    for item in trace['grass']:
        grass_by_id[item['id']]=item
        all_grass.append(item)
    fruit_by_id={fruit['id']:fruit for fruit in trace['fruits']}
    for pair,case,group in selected:
        who=case['individual']; low=int(case['lowMinute']);end=low+360
        meal=int(case['mealMinute']) if case['mealMinute'] else None
        samples=[x for x in old['samples'][who] if low<=x[0]<=end]
        assert len(samples)==37
        counts=Counter(x[5] for x in samples)
        # The comparator's activity before its first meal is distinct from its
        # full six-hour behavior, which can include post-meal behavior.
        before=[x for x in samples if meal is None or x[0]<=meal]
        before_counts=Counter(x[5] for x in before)
        future = [(item['t'],'grass',item['id']) for item in all_grass if item['who']==who and item['t']>end]
        future += [(e['at'][0],'fruit',fruit['id']) for fruit in trace['fruits'] for e in fruit['events']
                   if e['kind']=='eat' and e.get('who')==who and e['at'][0]>end]
        next_meal=min(future) if future else None
        target_losses={}
        def witness(other,tick):
            sample=next((s for s in old['samples'].get(other,[]) if s[0]==tick),None)
            return {'otherStateAtSample':sample[5] if sample else '',
                    'otherTargetAtSample':sample[6] or '' if sample else '',
                    'otherXAtSample':sample[1] if sample else '', 'otherZAtSample':sample[2] if sample else ''}
        for x in samples:
            tick,id=x[0],x[6]
            if not id: continue
            loss=grass_by_id.get(id)
            if loss and loss['who']!=who and tick<loss['t']<min(tick+10,end+1):
                key=(id,loss['t'],loss['who'])
                target_losses.setdefault(key,{'pair':pair,'group':group,'trial':trial,'individual':who,
                    'sampleMinute':tick,'targetId':id,'lossMinute':loss['t'],'event':'grass_eaten',
                    'other':loss['who'],'foodX':loss['foodPosition'][0],'foodZ':loss['foodPosition'][1],
                    'focalXAtSample':x[1],'focalZAtSample':x[2], 'focalSatiety':x[3], 'focalThirst':x[4],
                    **witness(loss['who'],tick)})
            fruit=fruit_by_id.get(id)
            if fruit:
                for e in fruit['events']:
                    if e['kind']=='pick' and e.get('who') and e['who']!=who and tick<e['at'][0]<min(tick+10,end+1):
                        key=(id,e['at'][0],e['who'])
                        target_losses.setdefault(key,{'pair':pair,'group':group,'trial':trial,'individual':who,
                            'sampleMinute':tick,'targetId':id,'lossMinute':e['at'][0],'event':'fruit_picked',
                            'other':e['who'],'foodX':e['p'][0],'foodZ':e['p'][1],
                            'focalXAtSample':x[1],'focalZAtSample':x[2], 'focalSatiety':x[3], 'focalThirst':x[4],
                            **witness(e['who'],tick)})
        events.extend(target_losses.values())
        # Nearby meals are counted only where a position is directly sampled at
        # that same integer minute; action order in that minute is not known.
        by_tick={x[0]:x for x in samples}
        nearby=[]
        for item in all_grass:
            if item['who']==who or item['t'] not in by_tick:continue
            x=by_tick[item['t']]
            distance=math.dist(x[1:3],item['foodPosition'])
            if distance<=10:
                near={'pair':pair,'group':group,'trial':trial,'individual':who,'minute':item['t'],
                      'other':item['who'],'grassId':item['id'],'distanceAtSample':distance,
                      'grassX':item['foodPosition'][0],'grassZ':item['foodPosition'][1]}
                nearby.append(near);close_meals.append(near)
        for x in samples:
            paths.append({'pair':pair,'group':group,'trial':trial,'individual':who,'lowMinute':low,
                          'minute':x[0],'x':x[1],'z':x[2],'satiety':x[3],'thirst':x[4],
                          'state':x[5],'targetId':x[6] or '', 'mealMinute':meal or ''})
        rows.append({'pair':pair,'group':group,'trial':trial,'individual':who,'lowMinute':low,
                     'lowState':case['lowState'],'lowThirst':case['lowThirst'],
                     'samplesGrass':case['samplesGrass'],'samplesFruit':case['samplesFruit'],
                     'mealMinute':meal or '', 'mealKind':case['mealKind'],
                     'nextMealAfterWindowMinute':next_meal[0] if next_meal else '',
                     'nextMealAfterWindowKind':next_meal[1] if next_meal else '',
                     'nextMealAfterWindowId':next_meal[2] if next_meal else '',
                     'waterSamples':counts['HEADING_TO_WATER']+counts['DRINKING'],
                     'restSamples':counts['RESTING']+counts['SHELTERING'],
                     'foodSeekSamples':counts['HEADING_TO_FOOD'],
                     'sampledBeforeMeal':len(before),
                     'waterBeforeMeal':before_counts['HEADING_TO_WATER']+before_counts['DRINKING'],
                     'restBeforeMeal':before_counts['RESTING']+before_counts['SHELTERING'],
                     'foodSeekBeforeMeal':before_counts['HEADING_TO_FOOD'],
                     'lostSampledTargets':len(target_losses),
                     'lostTargetsBeforeMeal':sum(meal is None or e['lossMinute']<meal for e in target_losses.values()),
                     'nearOtherGrassMealsSampled':len(nearby)})
for name,data in [('foraging-priorities-cases.csv',rows),('foraging-priorities-paths.csv',paths),
                  ('foraging-priorities-target-losses.csv',events),('foraging-priorities-nearby-grazing.csv',close_meals)]:
    assert data, name
    with (output/name).open('w',newline='') as f:
        writer=csv.DictWriter(f,data[0].keys(),lineterminator='\n');writer.writeheader();writer.writerows(data)
for group in ('no_meal','ate'):
    part=[x for x in rows if x['group']==group]
    print(group,'individuals',len(part),'water_any',sum(x['waterSamples']>0 for x in part),
          'rest_any',sum(x['restSamples']>0 for x in part),'seeking_any',sum(x['foodSeekSamples']>0 for x in part),
          'lost_target_people',sum(x['lostSampledTargets']>0 for x in part),'loss_events',sum(x['lostSampledTargets'] for x in part),
          'lost_before_meal_people',sum(x['lostTargetsBeforeMeal']>0 for x in part),
          'other_grazing_people',sum(x['nearOtherGrassMealsSampled']>0 for x in part),
          'before_meal_samples',sum(x['sampledBeforeMeal'] for x in part),
          'water_before',sum(x['waterBeforeMeal'] for x in part),'rest_before',sum(x['restBeforeMeal'] for x in part),
          'food_before',sum(x['foodSeekBeforeMeal'] for x in part))
print('pairs matching state',sum(p[0]['lowState']==p[1]['lowState'] for p in pairs))
