"""Reconstruct food along trial 4, individual 66's last days from existing traces."""
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path

sight_file, trace_file, output=map(Path,sys.argv[1:4])
sight=json.loads(sight_file.read_text()); trace=json.loads(trace_file.read_text())
output.mkdir(parents=True,exist_ok=True)
who='creature_66@48664'; start=49160
samples=[s for s in sight['samples'][who] if start<=s[0]<=51426]
death=next(d for d in trace['deaths'] if d['who']==who)
assert death['t']==51426 and 'STARVATION' in death['causes']
assert not [e for e in trace['grass'] if e['who']==who and start<=e['t']<=death['t']]
assert not [e for f in trace['fruits'] for e in f['events'] if e.get('who')==who and e['kind']=='eat' and start<=e['at'][0]<=death['t']]
grasst=sorted(trace['grassTimeline'],key=lambda e:e['at'])
fruitt=sorted(((e['at'],fruit,e) for fruit in trace['fruits'] for e in fruit['events']
               if e['kind'] in ('drop','released','pick','rot','rot-held','lost-water')),key=lambda x:x[0])
blades={};ground={};i=j=0;rows=[];near_food=[]
for tick,x,z,satiety,thirst,state,target in samples:
    while i<len(grasst) and grasst[i]['at'][0]<tick:
        e=grasst[i]
        if e['kind'] in ('initial','sprout'):
            assert e['id'] not in blades
            blades[e['id']]=e['position']
        else:
            assert e['id'] in blades
            del blades[e['id']]
        i+=1
    while j<len(fruitt) and fruitt[j][0][0]<tick:
        _,fruit,e=fruitt[j]
        if e['kind'] in ('drop','released'):ground[fruit['id']]=(e['p'],fruit['due'])
        else:ground.pop(fruit['id'],None)
        j+=1
    pos=(x,z)
    nearest=sorted((math.dist(pos,p),id,p) for id,p in blades.items())
    fruit=sorted((math.dist(pos,p),id,p) for id,(p,due) in ground.items() if due>tick)
    grassnear=[item for item in nearest if item[0]<=10]
    fruitnear=[item for item in fruit if item[0]<=10]
    same=[];k=i
    while k<len(grasst) and grasst[k]['at'][0]==tick:
        e=grasst[k]
        if math.dist(pos,e['position'])<=10:same.append(e)
        k+=1
    for kind,items in [('grass',grassnear),('fruit',fruitnear)]:
        for distance,id,p in items:
            near_food.append({'minute':tick,'kind':kind,'id':id,'x':p[0],'z':p[1],'distance':distance})
    rows.append({'minute':tick,'x':x,'z':z,'satiety':satiety,'thirst':thirst,'state':state,'targetId':target or '',
                 'nearGrass':len(grassnear),'nearFruit':len(fruitnear),
                 'nearestGrassDistance':nearest[0][0] if nearest else '',
                 'nearestGrassId':nearest[0][1] if nearest else '',
                 'nearestGrassX':nearest[0][2][0] if nearest else '',
                 'nearestGrassZ':nearest[0][2][1] if nearest else '',
                 'nearestFruitDistance':fruit[0][0] if fruit else '',
                 'nearestFruitId':fruit[0][1] if fruit else '',
                 'sameMinuteLocalGrassChanges':len(same),
                 'sameMinuteLocalGrassSprouts':sum(e['kind']=='sprout' for e in same)})
# The earlier six-hour dataset counted exactly six grass-near observations.
assert sum(r['nearGrass']>0 for r in rows if r['minute']<=start+360)==6
near_grass_ids={item['id'] for item in near_food if item['kind']=='grass'}
food_events=[{'minute':e['at'][0],'sequence':e['at'][1],'kind':e['kind'],'id':e['id'],
              'x':e['position'][0],'z':e['position'][1],'eater':e.get('who','')}
             for e in grasst if e['id'] in near_grass_ids]
for name,data in [('forager-66-path.csv',rows),('forager-66-nearby-food.csv',near_food),
                  ('forager-66-food-events.csv',food_events)]:
    assert data
    with (output/name).open('w',newline='') as f:
        w=csv.DictWriter(f,data[0].keys(),lineterminator='\n');w.writeheader();w.writerows(data)
print('death',death)
print('states',dict(Counter(r['state'] for r in rows)))
print('near grass samples',[(r['minute'],r['nearGrass'],r['state'],round(r['nearestGrassDistance'],2)) for r in rows if r['nearGrass']])
for r in rows:
    if r['minute'] in (49160,49520,49880,50240,50600,50960,51320,51420):print(r)
