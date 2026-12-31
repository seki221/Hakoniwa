import json,sys,math
from pathlib import Path
root = Path(sys.argv[1])
for name in ('1-record','1-recall','2-record','2-recall','3-record','3-recall'):
 d=json.loads((root / (name + '.json')).read_text())
 events=[]
 for f in d['fruits']:
  for e in f['events']:
   if e['kind'] in ('drop','released','pick','rot','lost-water','rot-held'):
    events.append((tuple(e['at']),f,e))
 events.sort(key=lambda e:e[0])
 ground={}; i=0; bad=[]
 for r in sorted(d['events'],key=lambda r:r['at']):
  while i<len(events) and events[i][0]<tuple(r['at']):
   _,f,e=events[i]
   if e['kind'] in ('drop','released'):ground[f['id']]=(f,e['p'])
   elif e['kind'] in ('pick','rot','lost-water','rot-held'):ground.pop(f['id'],None)
   i+=1
  expected={fid for fid,(f,p) in ground.items() if f['due']>r['t'] and math.dist(r['before'],p)<=10}
  actual={f['id'] for f in r['near']}
  if expected!=actual:bad.append((r['t'],len(expected-actual),len(actual-expected)))
 print(name,len(d['events']),'mismatches',len(bad),bad[:4])
 assert not bad
