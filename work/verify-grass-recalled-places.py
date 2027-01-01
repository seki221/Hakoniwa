"""Independently reconstruct edible grass at recall and post-step arrival."""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

root = Path(sys.argv[1])
reference = Path(sys.argv[2]) if len(sys.argv)>2 else None
for trial in range(5):
    for mode in ('record','recall'):
        data=json.loads((root/f'{trial}-{mode}.json').read_text())
        changes=sorted(data['grassTimeline'],key=lambda e:e['at'])
        meals=[(e['id'],e['who'],e['at']) for e in changes if e['kind']=='eat']
        assert meals == [(e['id'],e['who'],e['at']) for e in data['grass']]
        def new_state():
            return {},defaultdict(dict)
        def apply(state, cells, event):
            key=event['id']
            if event['kind'] in ('initial','sprout'):
                assert key not in state
                pos=event['position']
                cell=(math.floor(pos[0]/10),math.floor(pos[1]/10))
                state[key]=(cell,pos)
                cells[cell][key]=pos
            else:
                assert key in state, (trial,mode,event)
                cell,_=state.pop(key)
                del cells[cell][key]
        def nearby(cells,position):
            x,z=position
            cx,cz=math.floor(x/10),math.floor(z/10)
            return sum(math.dist(position,pos)<=10
                       for dx in (-1,0,1) for dz in (-1,0,1)
                       for pos in cells.get((cx+dx,cz+dz),{}).values())
        state,cells=new_state()
        index=0
        for event in sorted(data['recalls'],key=lambda e:e['at']):
            while index<len(changes) and changes[index]['at']<event['at']:
                apply(state,cells,changes[index]);index+=1
            assert nearby(cells,event['place'])==event['grassAtPlace']
            assert nearby(cells,event['from'])==event['grassAtSource']
        state,cells=new_state()
        index=0
        arrivals=sorted((event for event in data['recalls'] if event['arrival']),
                        key=lambda event:event['arrival']['tick'])
        for event in arrivals:
            tick=event['arrival']['tick']
            while index<len(changes) and changes[index]['at'][0]<=tick:
                apply(state,cells,changes[index]);index+=1
            assert nearby(cells,event['place'])==event['arrival']['grassCount']
        if mode == 'recall' and reference:
            old = json.loads((reference/f'{trial}-recall.json').read_text())
            assert len(old['recalls']) == len(data['recalls'])
            unchanged = ('who','from','place','companion','weight','experience','hunger',
                         'trees','ground','sourceGround','sourceNeighbors','bearing','neighbors',
                         'after60','ended')
            for current,previous in zip(data['recalls'],old['recalls']):
                assert current['at'][0] == previous['at'][0]
                assert all(current[key] == previous[key] for key in unchanged)
                if current['arrival']:
                    assert {k:v for k,v in current['arrival'].items() if k != 'grassCount'} == previous['arrival']
                else:
                    assert previous['arrival'] is None
        print(trial,mode,len(data['recalls']),'memory observations,',len(arrivals),'arrivals verified')
