"""Compare later food availability after animals pass grass before hunger."""
import csv
import json
import math
import sys
from bisect import bisect_left
from collections import defaultdict
from pathlib import Path

sight_dir, trace_dir, output = map(Path, sys.argv[1:4])
output.mkdir(parents=True, exist_ok=True)
cases, paths = [], []
for trial in range(5):
    old = json.loads((sight_dir / f'{trial}-recall.json').read_text())
    trace = json.loads((trace_dir / f'{trial}-recall.json').read_text())
    meals = defaultdict(list)
    for e in trace['grass']:
        meals[e['who']].append((e['t'], 'grass', e['id'], e['foodPosition']))
    for fruit in trace['fruits']:
        for e in fruit['events']:
            if e['kind'] == 'eat' and e.get('who'):
                meals[e['who']].append((e['at'][0], 'fruit', fruit['id'], e['p']))
    for values in meals.values(): values.sort()
    deaths = {e['who']:e for e in trace['deaths']}
    candidates = []
    for who, samples in old['samples'].items():
        if trial == 0 and who == 'creature_18@0': continue
        eaten = meals[who]
        times = [m[0] for m in eaten]
        for i, low in enumerate(samples):
            if low[3] > 65: continue
            prior = None
            for previous in reversed(samples[max(0,i-144):i]):
                if previous[5] != 'WANDERING' or previous[3] <= 70 or low[0]-previous[0] > 1440: continue
                if math.dist(previous[1:3], low[1:3]) <= 4: continue
                k = bisect_left(times, previous[0])
                if k < len(times) and times[k] < low[0]: continue
                prior = previous
                break
            if prior is None: continue
            # Follow one unsuccessful six-hour window until its next meal.
            # Aggregate counts below stay within six hours.
            later_meal = next((m for m in eaten if m[0] > low[0]+360), None)
            sample_end = (later_meal[0]+10 if later_meal else low[0]+360) if trial == 1 and who == 'creature_56@28593' else low[0]+360
            selected = [s for s in samples if prior[0] <= s[0] <= sample_end]
            candidates.append({'who':who,'prior':prior,'low':low,'samples':selected,
                               'meal':next((m for m in eaten if low[0] <= m[0] <= low[0]+360),None),
                               'death':deaths.get(who),'observations':[]})
            break
    # A spatial index tracks the prior minute's complete ecological state.
    grass_events = sorted(trace['grassTimeline'],key=lambda e:e['at'])
    fruit_events = sorted(((e['at'],f,e) for f in trace['fruits'] for e in f['events']
                          if e['kind'] in ('drop','released','pick','rot','rot-held','lost-water')),
                         key=lambda e:e[0])
    states = {'grass':{}, 'fruit':{}}
    cells = {'grass':defaultdict(dict),'fruit':defaultdict(dict)}
    def remove(kind,id):
        if id in states[kind]:
            cell,_pos,_due=states[kind].pop(id)
            del cells[kind][cell][id]
    def add(kind,id,pos,due=None):
        remove(kind,id)
        cell=(math.floor(pos[0]/10),math.floor(pos[1]/10))
        states[kind][id]=(cell,pos,due)
        cells[kind][cell][id]=(pos,due)
    def query(kind,pos,tick):
        cx,cz=(math.floor(v/10) for v in pos)
        result=[]
        for dx in (-1,0,1):
            for dz in (-1,0,1):
                for id,(p,due) in cells[kind].get((cx+dx,cz+dz),{}).items():
                    d=math.dist(pos,p)
                    if d<=10 and (due is None or due>tick):result.append((d,id,p))
        return sorted(result)
    observations = sorted((s[0],ci,s) for ci,c in enumerate(candidates) for s in c['samples'])
    i=j=0
    for tick,ci,sample in observations:
        while i<len(grass_events) and grass_events[i]['at'][0]<tick:
            e=grass_events[i]
            if e['kind'] in ('initial','sprout'):add('grass',e['id'],e['position'])
            else:remove('grass',e['id'])
            i+=1
        while j<len(fruit_events) and fruit_events[j][0][0]<tick:
            _,f,e=fruit_events[j]
            if e['kind'] in ('drop','released'):add('fruit',f['id'],e['p'],f['due'])
            else:remove('fruit',f['id'])
            j+=1
        pos=sample[1:3]; grass=query('grass',pos,tick); fruit=query('fruit',pos,tick)
        same_grass=[]
        k=i
        while k < len(grass_events) and grass_events[k]['at'][0] == tick:
            event=grass_events[k]
            if math.dist(pos,event['position'])<=10:same_grass.append(event)
            k+=1
        same_fruit=[]
        k=j
        while k < len(fruit_events) and fruit_events[k][0][0] == tick:
            _,f,event=fruit_events[k]
            if event['kind'] in ('drop','released') and f['due']>tick and math.dist(pos,event['p'])<=10:
                same_fruit.append(event)
            k+=1
        candidates[ci]['observations'].append({'minute':tick,'x':pos[0],'z':pos[1],
            'satiety':sample[3],'thirst':sample[4],'state':sample[5],'target':sample[6] or '',
            'grassCount':len(grass),'nearestGrass':grass[0][0] if grass else '',
            'nearestGrassId':grass[0][1] if grass else '', 'fruitCount':len(fruit),
            'nearestFruit':fruit[0][0] if fruit else '', 'nearestFruitId':fruit[0][1] if fruit else '',
            'sameMinuteGrassChanges':len(same_grass),
            'sameMinuteFoodArrivals':sum(e['kind']=='sprout' for e in same_grass)+len(same_fruit)})
    for c in candidates:
        first=c['observations'][0]
        # Avoid calling the initial grass present if it changed in this same
        # minute, before or during the individual's action.
        if first['minute'] != c['prior'][0] or first['grassCount'] == 0 or first['sameMinuteGrassChanges']:continue
        post=[x for x in c['observations'] if c['low'][0]<=x['minute']<=c['low'][0]+360]
        meal=c['meal'];death=c['death'];low=c['low'];prior=c['prior']
        sampled_grass=sum(x['grassCount']>0 for x in post)
        sampled_fruit=sum(x['fruitCount']>0 for x in post)
        nearby = [x for x in post if x['grassCount'] or x['fruitCount']]
        end=low[0]+360
        row={'trial':trial,'individual':c['who'],'startMinute':prior[0],'startX':prior[1],'startZ':prior[2],
             'startSatiety':prior[3],'startGrass':first['grassCount'],'startNearestGrass':first['nearestGrass'],
             'lowMinute':low[0],'lowX':low[1],'lowZ':low[2],'lowSatiety':low[3],'lowThirst':low[4],
             'lowState':low[5],'movedDistance':math.dist(prior[1:3],low[1:3]),
             'followSamples':len(post),'samplesGrass':sampled_grass,'samplesFruit':sampled_fruit,
             'samplesSameMinuteFoodArrivals':sum(x['sameMinuteFoodArrivals']>0 for x in post),
             'firstNearbySample':nearby[0]['minute'] if nearby else '',
             'mealMinute':meal[0] if meal else '', 'mealKind':meal[1] if meal else '', 'mealId':meal[2] if meal else '',
             'mealX':meal[3][0] if meal else '', 'mealZ':meal[3][1] if meal else '',
             'deathMinute':death['t'] if death and death['t']<=end else '',
             'complete6h':not death or death['t']>end}
        cases.append(row)
        if (trial,c['who']) in ((0,'creature_58@37064'),(1,'creature_56@28593')):
            for x in c['observations']:
                paths.append({'trial':trial,'individual':c['who'],'startMinute':prior[0],
                              'lowMinute':low[0],**x})
    local=[r for r in cases if r['trial']==trial]
    print(trial,'cases',len(local),'ate',sum(bool(r['mealMinute']) for r in local),
          'no meal',sum(not r['mealMinute'] for r in local),
          'no nearby sampled',sum(not r['samplesGrass'] and not r['samplesFruit'] for r in local))
for name,data in [('passed-grass-cases.csv',cases),('passed-grass-paths.csv',paths)]:
    with (output/name).open('w',newline='') as f:
        w=csv.DictWriter(f,data[0].keys(),lineterminator='\n');w.writeheader();w.writerows(data)
