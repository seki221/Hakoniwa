"""Trace grass present at sampled drinking and the subsequent sample window."""
import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

cases_file,sight_dir,trace_dir,output=map(Path,sys.argv[1:5]);output.mkdir(parents=True,exist_ok=True)
with cases_file.open(newline='') as f: cases=list(csv.DictReader(f))
rows=[];changes=[]; paths=[]
for trial in range(5):
    sight=json.loads((sight_dir/f'{trial}-recall.json').read_text());trace=json.loads((trace_dir/f'{trial}-recall.json').read_text())
    grass_events=sorted(trace['grassTimeline'],key=lambda x:x['at'])
    transitions=defaultdict(list)
    for e in grass_events:transitions[e['id']].append(e)
    targets=[];used=set()
    for c in sorted((r for r in cases if int(r['trial'])==trial),key=lambda r:int(r['episodeMinute'])):
        who=c['individual']
        if who in used:continue
        end=int(c['endMinute']);start=int(c['episodeMinute']);seq=sight['samples'][who]
        matches=[i for i,s in enumerate(seq) if start<=s[0]<=end and s[5]=='DRINKING']
        if not matches:continue
        idx=matches[0];first=seq[idx];last=first
        while idx+1<len(seq) and seq[idx+1][0]==last[0]+10 and seq[idx+1][5]=='DRINKING':
            idx+=1;last=seq[idx]
        nextsample=seq[idx+1] if idx+1<len(seq) and seq[idx+1][0]==last[0]+10 else None
        upper=nextsample[0] if nextsample else last[0]
        if upper==first[0]:continue
        targets.append((first[0],who,first,last,upper,c));used.add(who)
    targets.sort(key=lambda x:(x[0],x[1]))
    active={};cells=defaultdict(dict);i=0
    for tick,who,first,last,upper,c in targets:
        while i<len(grass_events) and grass_events[i]['at'][0]<tick:
            e=grass_events[i];id=e['id']
            if e['kind'] in ('initial','sprout'):
                pos=e['position'];cell=tuple(math.floor(v/10) for v in pos);active[id]=(cell,pos);cells[cell][id]=pos
            else:
                cell,_=active.pop(id);del cells[cell][id]
            i+=1
        pos=first[1:3];cx,cz=(math.floor(v/10) for v in pos)
        near=sorted((math.dist(pos,p),id,p) for dx in (-1,0,1) for dz in (-1,0,1)
                    for id,p in cells.get((cx+dx,cz+dz),{}).items() if math.dist(pos,p)<=10)
        if not near:continue
        k=i;local_same=False
        while k<len(grass_events) and grass_events[k]['at'][0]==tick:
            if math.dist(pos,grass_events[k]['position'])<=10:local_same=True;break
            k+=1
        if local_same:continue
        loss=[]
        for distance,id,p in near:
            for e in transitions[id]:
                if tick<e['at'][0]<upper and e['kind'] in ('eat','wither'):
                    loss.append((id,distance,e));break
        sprout=[e for e in grass_events if e['kind']=='sprout' and tick<e['at'][0]<upper and math.dist(pos,e['position'])<=10]
        chosen=c['foodId'] if c['foodKind']=='grass' else ''
        initial_ids={id for _,id,_ in near}
        other_loss=[item for item in loss if item[2]['kind']=='eat' and item[2].get('who')!=who]
        own_loss=[item for item in loss if item[2]['kind']=='eat' and item[2].get('who')==who]
        row={'trial':trial,'individual':who,'selection':c['selection'],'episodeMinute':c['episodeMinute'],
             'firstDrinkMinute':tick,'lastDrinkSample':last[0],'nextNonDrinkSample':upper,
             'sampledDrinkCount':(last[0]-tick)//10+1,'x':pos[0],'z':pos[1],
             'satiety':first[3],'thirst':first[4],'initialGrass':len(near),
             'lossCount':len(loss),'lossEat':sum(e['kind']=='eat' for _,_,e in loss),
             'lossOtherEat':len(other_loss),'lossOwnEat':len(own_loss),
             'lossWither':sum(e['kind']=='wither' for _,_,e in loss),
             'lossBetweenDrinkSamples':sum(e['at'][0]<last[0] for _,_,e in loss),
             'otherEatBetweenDrinkSamples':sum(e['at'][0]<last[0] for _,_,e in other_loss),
             'sproutsInWindow':len(sprout),'nextMealMinute':c['foodMinute'],
             'nextMealKind':c['foodKind'],'nextMealId':c['foodId'],
             'ateInitialGrass':bool(chosen and chosen in initial_ids),
             'outcome':c['outcome'],'deathMinute':c['deathMinute']}
        rows.append(row)
        for id,distance,e in loss:
            changes.append({'trial':trial,'individual':who,'firstDrinkMinute':tick,
                            'lastDrinkSample':last[0],'nextNonDrinkSample':upper,
                            'grassId':id,'distanceAtStart':distance,'minute':e['at'][0],
                            'kind':e['kind'],'eater':e.get('who',''),'x':e['position'][0],'z':e['position'][1]})
        if (trial,who) in ((3,'creature_61@51122'),):
            for s in sight['samples'][who]:
                if tick-30<=s[0]<=upper+90:
                    paths.append({'trial':trial,'individual':who,'minute':s[0],'x':s[1],'z':s[2],
                                  'satiety':s[3],'thirst':s[4],'state':s[5],'targetId':s[6] or ''})
for name,data in [('drinking-grass-cases.csv',rows),('drinking-grass-losses.csv',changes)]:
    with (output/name).open('w',newline='') as f:
        w=csv.DictWriter(f,data[0].keys(),lineterminator='\n');w.writeheader();w.writerows(data)
for t in range(5):
    r=[x for x in rows if x['trial']==t]
    print(t,'cases',len(r),'loss',sum(x['lossCount']>0 for x in r),
          'bounded_other_eat',sum(x['otherEatBetweenDrinkSamples']>0 for x in r),
          'returned grass',sum(x['ateInitialGrass'] for x in r))
