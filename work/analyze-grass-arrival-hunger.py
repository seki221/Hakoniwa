"""Inspect first memory use, grass availability, food and later sampled actions."""
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

sight_dir, grass_dir, output = map(Path, sys.argv[1:4])
output.mkdir(parents=True, exist_ok=True)
rows, paths, foods = [], [], []
for trial in range(5):
    sight = json.loads((sight_dir / f'{trial}-recall.json').read_text())
    trace = json.loads((grass_dir / f'{trial}-recall.json').read_text())
    first = {}
    for event in trace['recalls']:
        assert event['kind'] == 'used'
        first.setdefault(event['who'], event)
    for who, event in first.items():
        arrival = event['arrival']
        if not arrival or arrival['grassCount'] <= 0:
            continue
        start, at, end = event['at'][0], arrival['tick'], event['at'][0] + 360
        place = event['place']
        all_grass = [dict(item, kind='grass', foodPosition=item['foodPosition']) for item in trace['grass'] if item['who'] == who]
        fruit = []
        for item in trace['fruits']:
            for e in item['events']:
                if e['kind'] == 'eat' and e.get('who') == who:
                    fruit.append({'who': who, 't': e['at'][0], 'id': item['id'], 'kind': 'fruit', 'foodPosition': e['p']})
        meals = sorted(all_grass + fruit, key=lambda item: item['t'])
        samples_by_tick = {s[0]: s for s in sight['samples'][who]}
        for meal in all_grass:
            sample = samples_by_tick.get(meal['t'])
            if sample:
                assert sample[1:3] == meal['position']
        # Same-minute eating may occur before or after the recorded post-step arrival.
        local_after = [m for m in all_grass if at <= m['t'] <= end and math.dist(m['foodPosition'], place) <= 10]
        if local_after:
            continue
        prior = [m for m in meals if at - 360 <= m['t'] < at]
        prior_since_memory = [m for m in prior if m['t'] >= start]
        outside = [m for m in prior if math.dist(m['foodPosition'], place) > 10]
        outside_since = [m for m in prior_since_memory if math.dist(m['foodPosition'], place) > 10]
        after_elsewhere = [m for m in meals if at < m['t'] <= end and math.dist(m['foodPosition'], place) > 10]
        samples = [s for s in sight['samples'][who] if start - 10 <= s[0] <= end]
        next_sample = next((s for s in samples if at < s[0] <= at + 10), None)
        pre_sample = next((s for s in reversed(samples) if s[0] <= at), None)
        in_gap = [m for m in meals if at <= m['t'] <= (next_sample[0] if next_sample else at)]
        after = [s for s in samples if s[0] > at]
        states = Counter(s[5] for s in after)
        for sample in samples:
            tick, x, z, satiety, thirst, state, target = sample
            paths.append({'trial':trial, 'individual':who, 'memoryMinute':start, 'arrivalMinute':at,
                          'minute':tick, 'relativeToArrival':tick-at, 'x':x, 'z':z,
                          'satiety':satiety, 'thirst':thirst, 'state':state, 'targetFoodId':target or '',
                          'distanceFromPlace':math.dist((x,z),place)})
        for m in meals:
            if at-360 <= m['t'] <= end:
                foods.append({'trial':trial,'individual':who,'memoryMinute':start,'arrivalMinute':at,
                              'minute':m['t'],'relativeToArrival':m['t']-at,'kind':m['kind'], 'foodId':m['id'],
                              'x':m['foodPosition'][0], 'z':m['foodPosition'][1],
                              'distanceFromPlace':math.dist(m['foodPosition'],place)})
        def fields(m):
            return (m['kind'],m['t'],m['id'],round(math.dist(m['foodPosition'],place),3)) if m else ('','','','')
        last = prior[-1] if prior else None
        any_prior = [m for m in meals if m['t'] < at]
        last_ever = any_prior[-1] if any_prior else None
        last_out = outside[-1] if outside else None
        last_kind,last_time,last_id,last_distance=fields(last)
        ever_kind,ever_time,ever_id,ever_distance=fields(last_ever)
        out_kind,out_time,out_id,out_distance=fields(last_out)
        rows.append({'trial':trial,'individual':who,'memoryMinute':start,'arrivalMinute':at,
                     'minutesToArrival':at-start,'observationRemaining':end-at,'grassOnArrival':arrival['grassCount'],
                     'placeX':place[0],'placeZ':place[1], 'foodBeforeArrival6h':len(prior),
                     'outsideFoodBeforeArrival6h':len(outside), 'foodAfterMemoryBeforeArrival':len(prior_since_memory),
                     'outsideFoodAfterMemoryBeforeArrival':len(outside_since),
                     'outsideFoodAfterArrival':len(after_elsewhere),
                     'lastFoodKind':last_kind,'lastFoodMinute':last_time,'lastFoodId':last_id,'lastFoodDistance':last_distance,
                     'lastKnownFoodKind':ever_kind,'lastKnownFoodMinute':ever_time,'lastKnownFoodId':ever_id,'lastKnownFoodDistance':ever_distance,
                     'lastOutsideFoodKind':out_kind,'lastOutsideFoodMinute':out_time,'lastOutsideFoodId':out_id,'lastOutsideFoodDistance':out_distance,
                     'preSampleMinute':pre_sample[0] if pre_sample else '',
                     'preSampleSatiety':pre_sample[3] if pre_sample else '', 'preSampleThirst':pre_sample[4] if pre_sample else '',
                     'postSampleMinute':next_sample[0] if next_sample else '',
                     'postSampleSatiety':next_sample[3] if next_sample else '', 'postSampleThirst':next_sample[4] if next_sample else '',
                     'postSampleState':next_sample[5] if next_sample else '', 'foodInArrivalSampleGap':len(in_gap),
                     'sampledAfterCount':len(after), 'sampledAfterStates':';'.join(f'{k}:{v}' for k,v in sorted(states.items())),
                     'endReason':event['ended'] or ''})
for name, data in [('grass-arrival-cases.csv',rows),('grass-arrival-paths.csv',paths),('grass-arrival-meals.csv',foods)]:
    with (output/name).open('w',newline='') as file:
        writer=csv.DictWriter(file,data[0].keys(),lineterminator='\n')
        writer.writeheader();writer.writerows(data)
for trial in range(5):
    group=[r for r in rows if r['trial']==trial]
    print(trial, 'cases',len(group), 'ate outside within prior 6h',sum(r['outsideFoodBeforeArrival6h']>0 for r in group),
          'ate outside since memory',sum(r['outsideFoodAfterMemoryBeforeArrival']>0 for r in group),
          'no prior food in 6h',sum(not r['foodBeforeArrival6h'] for r in group),
          'post samples',sum(bool(r['postSampleMinute']) for r in group),
          'sample gaps with meal',sum(r['foodInArrivalSampleGap']>0 for r in group))
