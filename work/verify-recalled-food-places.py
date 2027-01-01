"""Cross-check remembered-place food, approach bounds, and old baseline paths."""
import json
import math
import sys
from pathlib import Path

root, reference = map(Path, sys.argv[1:3])
for trial in range(5):
    data = json.loads((root/f'{trial}-recall.json').read_text())
    old = json.loads((reference/f'{trial}-recall.json').read_text())
    fruit_by_id = {f['id']:f for f in data['fruits']}
    transitions = []
    for fruit in data['fruits']:
        for event in fruit['events']:
            if event['kind'] in ('drop','released','pick','rot','rot-held','lost-water'):
                transitions.append((event['at'],fruit,event))
    transitions.sort(key=lambda x:x[0])
    first_seen = {who:{row[0]:row for row in samples} for who,samples in old['samples'].items()}
    ground = {}
    cursor = 0
    for recall in sorted(data['recalls'],key=lambda e:e['at']):
        while cursor<len(transitions) and transitions[cursor][0] < recall['at']:
            _,fruit,event=transitions[cursor]
            if event['kind'] in ('drop','released'):
                ground[fruit['id']]=event['p']
            else:
                ground.pop(fruit['id'],None)
            cursor += 1
        tick = recall['at'][0]
        def in_range(center):
            return {fid for fid,pos in ground.items()
                    if fruit_by_id[fid]['due'] > tick and math.dist(center,pos) <= 10}
        assert {x['id'] for x in recall['ground']} == in_range(recall['place'])
        assert {x['id'] for x in recall['sourceGround']} == in_range(recall['from'])
        nearby_trees = {tree['id'] for tree in recall['trees']}
        for food in recall['bearing']:
            fruit = fruit_by_id[food['id']]
            assert food['tree'] == fruit['tree'] and food['tree'] in nearby_trees
            if food['ground']:
                assert food['id'] in ground and fruit['due'] > tick
            else:
                assert fruit['formed'] < recall['at'] and tick <= fruit['due'] - 180, (trial, tick, fruit['id'], fruit['due'])
        if tick % 10 == 0:
            previous=first_seen[recall['who']][tick]
            assert math.dist(previous[1:3],recall['from']) < 1e-8
            assert abs(previous[3]-recall['hunger']) < 1e-8
        if recall['arrival']:
            assert tick < recall['arrival']['tick'] <= tick + 360
            assert math.dist(recall['arrival']['position'],recall['place']) <= 4 + 1e-8
        if recall['after60']:
            assert recall['after60']['tick'] == tick + 60
            assert abs(recall['after60']['distance'] -
                       math.dist(recall['after60']['position'],recall['place'])) < 1e-8
    # Arrival observations occur after the complete world step in that minute.
    ground = {}
    cursor = 0
    arrivals = sorted((event for event in data['recalls'] if event['arrival']),
                      key=lambda event:event['arrival']['tick'])
    for recall in arrivals:
        tick = recall['arrival']['tick']
        while cursor < len(transitions) and transitions[cursor][0][0] <= tick:
            _, fruit, event = transitions[cursor]
            if event['kind'] in ('drop','released'):
                ground[fruit['id']] = event['p']
            else:
                ground.pop(fruit['id'],None)
            cursor += 1
        expected = {fid for fid,pos in ground.items() if fruit_by_id[fid]['due'] > tick
                    and math.dist(recall['place'],pos) <= 10}
        assert set(recall['arrival']['ground']) == expected
    print(trial, len(data['recalls']), 'recalls and', len(arrivals), 'arrivals verified')
