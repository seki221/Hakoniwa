"""Export verified one-minute examples and local grass life histories."""
import csv
import json
import math
import sys
from pathlib import Path

replay_dir, trace_dir, output=map(Path,sys.argv[1:4]);output.mkdir(parents=True,exist_ok=True)
configs={
  1:('creature_13',910,956,'grass_seed_2551','grass_patch_40_9_blade_5'),
  2:('creature_7',820,846,'grass_seed_1578','grass_seed_1600'),
  3:('creature_61',54870,54878,'grass_seed_125373',None),
}
records=[];ecology=[];areas=[]
for trial,(who,start,end,lost,eaten) in configs.items():
    replay=json.loads((replay_dir/f'drinking-replay-{trial}.json').read_text())
    trace=json.loads((trace_dir/f'{trial}-recall.json').read_text())
    initial=next(r for r in replay['records'] if r['id']==who and r['tick']==start)
    center=initial['p']; initial_ids={b['id'] for b in initial['near']}
    assert lost in initial_ids
    if eaten:assert eaten in initial_ids
    by_tick={(r['id'],r['tick']):r for r in replay['records']}
    for r in replay['records']:
        index={b['id']:b['p'] for b in r['near']}
        def distance(id):return math.dist(r['p'],index[id]) if id and id in index else ''
        records.append({'trial':trial,'individual':r['id'],'minute':r['tick'],'x':r['p'][0],'z':r['p'][1],
            'satiety':r['satiety'],'thirst':r['thirst'],'stamina':r['stamina'],'state':r['state'],
            'waterTarget':r['targetWaterSourceId'] or '', 'foodTarget':r['targetFoodId'] or '',
            'actionState':r['actionState'],'actionWater':r['actionWater'] or '', 'actionFood':r['actionFood'] or '',
            'nearGrass':len(r['near']),'distanceLostGrass':distance(lost),'distanceEatenGrass':distance(eaten)})
    for event in trace['grassTimeline']:
        if event['id'] in {lost,eaten}:
            ecology.append({'trial':trial,'focal':who,'grassId':event['id'],'minute':event['at'][0],
                            'sequence':event['at'][1],'kind':event['kind'],'eater':event.get('who',''),
                            'x':event['position'][0],'z':event['position'][1]})
    delta=[e for e in trace['grassTimeline'] if start<e['at'][0]<=end and math.dist(center,e['position'])<=10]
    areas.append({'trial':trial,'individual':who,'firstMinute':start,'endMinute':end,
                  'centerX':center[0],'centerZ':center[1],'grassAtStart':len(initial['near']),
                  'sprouts':sum(e['kind']=='sprout' for e in delta),
                  'withered':sum(e['kind']=='wither' for e in delta),
                  'eatenByOthers':sum(e['kind']=='eat' and not e.get('who','').startswith(who+'@') for e in delta),
                  'eatenByFocal':sum(e['kind']=='eat' and e.get('who','').startswith(who+'@') for e in delta)})
    if trial in (1,2):
        other_eat=next(m for m in replay['meals'] if m['id']==lost)
        r=by_tick[(who,other_eat['tick'])]
        assert r['state']=='DRINKING' and r['actionState']=='DRINKING'
        own=next(m for m in replay['meals'] if m['id']==eaten)
        assert own['who']==who and own['tick']==end
    else:
        assert by_tick[(who,54877)]['state']=='DRINKING' and by_tick[(who,54877)]['actionState']=='WANDERING'
        assert by_tick[(who,54878)]['state']=='WANDERING'
        assert any(m['id']==lost and m['tick']==54878 for m in replay['meals'])
for name,data in [('drinking-grass-replay.csv',records),('drinking-grass-example-life.csv',ecology),('drinking-grass-fixed-areas.csv',areas)]:
    with (output/name).open('w',newline='') as f:
        w=csv.DictWriter(f,data[0].keys(),lineterminator='\n');w.writeheader();w.writerows(data)
for area in areas:print(area)
