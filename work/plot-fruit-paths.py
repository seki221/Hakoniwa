"""Draw six path maps and matching fruit timelines from fruit-paths.mjs traces."""
import json
import sys
from collections import Counter
from pathlib import Path
from xml.sax.saxutils import escape

source, destination = map(Path, sys.argv[1:3])
parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1320" viewBox="0 0 1200 1320"><rect width="100%" height="100%" fill="#faf9f4"/>']
def label(x, y, value, size=15):
    parts.append(f'<text x="{x}" y="{y}" fill="#193937" font-family="sans-serif" font-size="{size}">{escape(str(value))}</text>')
def line(x,y,u,v,color,width=1):
    parts.append(f'<path d="M{x:.2f} {y:.2f}L{u:.2f} {v:.2f}" stroke="{color}" stroke-width="{width}" fill="none"/>')
def dot(x,y,r,color):
    parts.append(f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r}" fill="{color}"/>')
label(28,40,'木の実と個体の足取り',26)
label(28,69,'地図　灰青＝移動　緑＝木　橙＝実を食べた位置　　右図　個体と対象木の距離・実の一生（橙点＝採食、×＝腐敗、横軸は経過日）')
row = 0
for title,filename in [('97・記録のみ','97-record'),('97・記憶使用','97-recall'),('173・記憶使用','173-recall')]:
    data=json.loads((source/(filename+'.json')).read_text())
    for life in sorted(data['lives'],key=lambda c:c['birth']):
        path,meals=life['path'],life['meals']
        if not path: continue
        y=93+row*200
        row+=1
        label(26,y+17,f"{title}　{life['id'].replace('creature_','')}番　第{life['generation']}世代")
        trees={t['id']:t for t in data['trees']}
        # Most frequently eaten parent, or nearest tree ever for a non-eater.
        from math import hypot
        def closest_approach(key):
            tree = trees[key]
            distances = (hypot(x-tree['x'], z-tree['z']) for tick,x,z,*_ in path
                         if tree['start'] <= tick <= (tree['end'] or float('inf')))
            return min(distances, default=float('inf'))
        eaten = Counter(e['tree'] for e in meals)
        parent = eaten.most_common(1)[0][0] if eaten else min(trees, key=closest_approach)
        tree=trees[parent]
        def xy(x,z):return 125+x*1.07,y+108+z*1.07
        pts=' '.join('%.1f,%.1f'%xy(p[1],p[2]) for p in path)
        parts.append(f'<polyline points="{pts}" fill="none" stroke="#719096" stroke-width="0.65"/>')
        for t in trees.values():
            if t['start']<=path[-1][0] and (t['end'] or 1e12)>=path[0][0]: dot(*xy(t['x'],t['z']),1.6,'#449365')
        dot(*xy(tree['x'],tree['z']),4,'#165235')
        for e in meals: dot(*xy(e['x'],e['z']),2.1,'#d26920')
        lo,hi=path[0][0],path[-1][0]
        def tx(t):return 290+865*(t-lo)/max(1,hi-lo)
        label(290,y+43,f'対象の木 {parent}　　実を食べた回数（全ての木） {len(meals)}')
        distances=[hypot(p[1]-tree['x'],p[2]-tree['z']) for p in path]
        ceiling=max(10,max(distances))
        label(225,y+71,'距離 '+str(round(ceiling)),12)
        pts=' '.join(f'{tx(p[0]):.1f},{y+125-60*d/ceiling:.1f}' for p,d in zip(path,distances))
        parts.append(f'<polyline points="{pts}" fill="none" stroke="#466e79" stroke-width="1.3"/>')
        line(290,y+125,1155,y+125,'#b6bfbd')
        label(215,y+144,'枝の上',12);label(215,y+160,'落果後',12)
        for f in data['fruits']:
            if f['tree']!=parent:continue
            # Unobserved loss at an invalid landing is not a fruit lasting to the horizon.
            crown_end = f['drop'] or min(f['formed']+120, tree['end'] or float('inf'))
            for a,b,dy,col in [(f['formed'],crown_end,140,'#679969'),
                               (f['drop'],f['end'],156,'#bd923d')]:
                if a is None:continue
                a=max(lo,a); b=min(hi,b if b is not None else hi)
                if a<=b:line(tx(a),y+dy,tx(b),y+dy,col,4)
            if f['outcome'] in ('rot','rot-held') and lo<=f['end']<=hi:
                x=tx(f['end'])
                line(x-1.6,y+152,x+1.6,y+156,'#824067')
                line(x-1.6,y+156,x+1.6,y+152,'#824067')
        for e in meals:
            if e['tree']==parent:dot(tx(e['t']),y+164,2.6,'#d26920')
        for j in range(5):
            tick=lo+(hi-lo)*j/4
            label(tx(tick)-10,y+186,f'{tick/1440:.1f}日',12)
assert row==6,row
destination.write_text(''.join(parts)+'</svg>')
