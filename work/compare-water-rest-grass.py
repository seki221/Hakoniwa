"""Follow sampled water/rest episodes near grass to the next meal or death."""
import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

cases_file,sight_dir,trace_dir,water_file,output=map(Path,sys.argv[1:6])
output.mkdir(parents=True,exist_ok=True)
with cases_file.open(newline='') as f: baseline=list(csv.DictReader(f))
layout=json.loads(water_file.read_text())
assert layout['hash']=='64ad15483bc9a30493868d1bd6c2c76b1e5f9e7c0fd80b87eb64b701d4439564'
basins=[b for b in layout['basins'] if b['terrainKind']=='POND']
requested=[tuple(arg.split(':',2)) for arg in sys.argv[6:]]
requested_keys={(int(t),who,kind) for t,who,kind in requested}
rows=[]; episode_paths={}; grass_lifetimes=[]; witness_paths=[]
for trial in range(5):
    sight=json.loads((sight_dir/f'{trial}-recall.json').read_text())
    trace=json.loads((trace_dir/f'{trial}-recall.json').read_text())
    group=[r for r in baseline if int(r['trial'])==trial]
    meals=defaultdict(list)
    for e in trace['grass']:meals[e['who']].append((e['t'],'grass',e['id'],e['foodPosition']))
    for fruit in trace['fruits']:
        for e in fruit['events']:
            if e['kind']=='eat' and e.get('who'):
                meals[e['who']].append((e['at'][0],'fruit',fruit['id'],e['p']))
    for values in meals.values():values.sort()
    death={d['who']:d for d in trace['deaths']}
    focus=[]
    for r in group:
        who=r['individual'];low=int(r['lowMinute']);first_meal=next((m for m in meals[who] if m[0]>=low),None)
        # Look before any meal after the earlier low-satiety checkpoint.
        stop=min(low+360,first_meal[0]-1 if first_meal else low+360)
        for s in sight['samples'][who]:
            if low<=s[0]<=stop and s[5] in ('RESTING','SHELTERING','HEADING_TO_WATER','DRINKING'):
                focus.append((s[0],who,s,'initial_episode'))
    # Separately search the last six hours of every starvation death. This is
    # retrospective and must not be combined with the earlier cohort's rates.
    for who,d in death.items():
        if 'STARVATION' not in d['causes']:continue
        last_meal=max((m[0] for m in meals[who] if m[0]<d['t']),default=-1)
        for s in sight['samples'].get(who,[]):
            if max(d['t']-360,last_meal+1)<=s[0]<d['t'] and s[3]<=65 and s[5] in ('RESTING','SHELTERING','HEADING_TO_WATER','DRINKING'):
                focus.append((s[0],who,s,'end_of_life'))
    focus.sort(key=lambda e:(e[0],e[1],e[3]));seen=set();active={};cells=defaultdict(dict)
    grass_events=sorted(trace['grassTimeline'],key=lambda e:e['at']);i=0
    for tick,who,s,selection in focus:
        if (who,selection) in seen:continue
        while i<len(grass_events) and grass_events[i]['at'][0]<tick:
            e=grass_events[i];id=e['id']
            if e['kind'] in ('initial','sprout'):
                assert id not in active
                pos=e['position'];cell=tuple(math.floor(v/10) for v in pos)
                active[id]=(cell,pos);cells[cell][id]=pos
            else:
                assert id in active
                cell,_=active.pop(id);del cells[cell][id]
            i+=1
        pos=s[1:3];cx,cz=(math.floor(v/10) for v in pos)
        nearby=sorted((math.dist(pos,p),id,p) for dx in (-1,0,1) for dz in (-1,0,1)
                      for id,p in cells.get((cx+dx,cz+dz),{}).items() if math.dist(pos,p)<=10)
        if not nearby:continue
        k=i;changed=False
        while k<len(grass_events) and grass_events[k]['at'][0]==tick:
            if math.dist(pos,grass_events[k]['position'])<=10:changed=True;break
            k+=1
        if changed:continue
        seen.add((who,selection))
        food=next((m for m in meals[who] if m[0]>tick),None)
        d=death.get(who); outcome='ate' if food and (not d or food[0]<=d['t']) else ('died_without_food' if d else 'unresolved')
        ids={item[1] for item in nearby}
        same=bool(food and food[1]=='grass' and food[2] in ids)
        same_area=bool(food and math.dist(pos,food[3])<=10)
        end=food[0] if outcome=='ate' else (d['t'] if d else tick+360)
        follow=[sample for sample in sight['samples'][who] if tick<=sample[0]<=end]
        # This is the nearest physical pond rim, not necessarily its target,
        # source quality, or an actual drinking site.
        def nearest_water(point):
            values=[]
            for basin in basins:
                bp=(basin['position']['x'],basin['position']['z'])
                radius=max(basin['size'])/2
                values.append((max(0,math.dist(point,bp)-radius),basin['id'],bp))
            return min(values)
        drinking=[q for q in follow if q[5]=='DRINKING']
        nearest=nearby[0]
        row={'trial':trial,'individual':who,'selection':selection,'episodeMinute':tick,'episodeState':s[5],
             'x':pos[0],'z':pos[1],'satiety':s[3],'thirst':s[4],
             'grassCount':len(nearby),'nearestGrassId':nearest[1],
             'nearestGrassX':nearest[2][0],'nearestGrassZ':nearest[2][1],'nearestGrassDistance':nearest[0],
             'grassIds':';'.join(g[1] for g in nearby),
             'outcome':outcome,'foodMinute':food[0] if food else '',
             'foodKind':food[1] if food else '', 'foodId':food[2] if food else '',
             'foodX':food[3][0] if food else '', 'foodZ':food[3][1] if food else '',
             'sameGrass':same,'sameArea':same_area,
             'deathMinute':d['t'] if d else '', 'deathCauses':';'.join(d['causes']) if d else '',
             'endMinute':end,'drinkSamples':len(drinking),
             'firstDrinkMinute':drinking[0][0] if drinking else '',
             'firstDrinkNearestPond':nearest_water(drinking[0][1:3])[1] if drinking else '',
             'firstDrinkPondRimDistance':nearest_water(drinking[0][1:3])[0] if drinking else ''}
        rows.append(row)
        if (trial,who,selection) in requested_keys:
            ids_to_trace={nearest[1]}
            if same:ids_to_trace.add(food[2])
            for event in grass_events:
                if event['id'] not in ids_to_trace:continue
                grass_lifetimes.append({'trial':trial,'individual':who,'selection':selection,
                    'grassId':event['id'],'minute':event['at'][0],'sequence':event['at'][1],
                    'kind':event['kind'],'x':event['position'][0],'z':event['position'][1],
                    'eater':event.get('who','')})
                other=event.get('who')
                if other and other!=who and tick<=event['at'][0]<=end:
                    for q in sight['samples'].get(other,[]):
                        if event['at'][0]-20<=q[0]<=event['at'][0]+10:
                            witness_paths.append({'trial':trial,'observer':who,'individual':other,
                                'grassId':event['id'],'minute':q[0],'x':q[1],'z':q[2],
                                'satiety':q[3],'thirst':q[4],'state':q[5],'targetFoodId':q[6] or ''})
        episode_paths[(trial,who,selection)]=[{'trial':trial,'individual':who,'selection':selection,'episodeMinute':tick,
             'minute':q[0],'x':q[1],'z':q[2],'satiety':q[3],'thirst':q[4],'state':q[5],
             'targetFoodId':q[6] or '', 'distanceToOriginalGrass':math.dist(q[1:3],nearest[2]),
             'distanceToMealPosition':math.dist(q[1:3],food[3]) if food else '',
             'nearestPond':nearest_water(q[1:3])[1], 'nearestPondRimDistance':nearest_water(q[1:3])[0]} for q in follow]
    local=[r for r in rows if r['trial']==trial and r['selection']=='initial_episode']
    print(trial,'episodes',len(local),'ate',sum(r['outcome']=='ate' for r in local),
          'ate original grass',sum(r['sameGrass'] for r in local),'ate in initial area',sum(r['sameArea'] for r in local),
          'died before food',sum(r['outcome']=='died_without_food' for r in local),
          'end of life episodes',sum(r['trial']==trial and r['selection']=='end_of_life' for r in rows))
with (output/'water-rest-grass-cases.csv').open('w',newline='') as f:
    w=csv.DictWriter(f,rows[0].keys(),lineterminator='\n');w.writeheader();w.writerows(rows)
# Select examples after inspecting the case results; use explicit optional pairs.
selected=[item for t,w,kind in requested for item in episode_paths[(int(t),w,kind)]]
if selected:
    for name,data in [('water-rest-grass-paths.csv',selected),('water-rest-grass-life.csv',grass_lifetimes),
                      ('water-rest-grass-witness.csv',witness_paths)]:
        if not data:continue
        with (output/name).open('w',newline='') as f:
            w=csv.DictWriter(f,data[0].keys(),lineterminator='\n');w.writeheader();w.writerows(data)
with (output/'water-layout-97.csv').open('w',newline='') as f:
    w=csv.DictWriter(f,['id','x','z','sizeX','sizeZ','terrain','initialSourceState'],lineterminator='\n');w.writeheader()
    for basin in layout['basins']:
        source=next(s for s in layout['sources'] if s['basinId']==basin['id'])
        w.writerow({'id':basin['id'],'x':basin['position']['x'],'z':basin['position']['z'],
                    'sizeX':basin['size'][0],'sizeZ':basin['size'][1],
                    'terrain':basin['terrainKind'],'initialSourceState':source['state']})
