"""Validate branch snapshots against the earlier paths and export comparable results."""
import csv
import json
import sys
from pathlib import Path

result_file, reference_dir, output = map(Path, sys.argv[1:4])
output.mkdir(parents=True, exist_ok=True)
rows = json.loads(result_file.read_text())
assert len(rows) == 20
export = []
for trial in range(5):
    arms = {(r['size'],r['mode']):r for r in rows if r['trial']==trial}
    assert len(arms) == 4
    full = arms['full','record']
    assert full['branchStart'] == arms['full','recall']['branchStart']
    assert arms['reduced','record']['branchStart'] == arms['reduced','recall']['branchStart']
    assert len({arm['weather'] for arm in arms.values()}) == 1
    assert len({arm['initial'] for arm in arms.values()}) == 1
    source = full['sourceCreatures']
    removed = set(arms['reduced','record']['removed'])
    assert removed == set(arms['reduced','recall']['removed'])
    assert not any(c['id'] not in removed and c['partnerId'] in removed for c in source)
    historical = json.loads((reference_dir/f'{trial}-record.json').read_text())
    paths = {who.split('@')[0]:row for who,series in historical['paths'].items()
             for row in series if row[0]==28800}
    for creature in source:
        past = paths[creature['id']]
        assert abs(creature['x']-past[1]) < 1e-8 and abs(creature['z']-past[2]) < 1e-8
        assert creature['state'] == past[3]
    dead = {d['who'] for d in historical['deaths'] if d['t']==31680}
    alive = [who for who,series in historical['paths'].items()
             if who not in dead and any(p[0]==31680 for p in series)]
    assert len(alive) == full['endPopulation']
    end_positions = {who.split('@')[0]:next(p for p in historical['paths'][who] if p[0] == 31680)
                     for who in alive}
    for creature in full['endCreatures']:
        past = end_positions[creature['id']]
        assert abs(creature['x']-past[1]) < 1e-8 and abs(creature['z']-past[2]) < 1e-8
        assert creature['state'] == past[3]
    # No removed animal was holding an edible fruit at the branch point.
    for fruit in historical['fruits']:
        holder = None
        for event in fruit['events']:
            if event['at'][0] > 28800:
                break
            if event['kind']=='pick' and event.get('edible'):
                holder = event['who'].split('@')[0]
            elif event['kind'] in ('eat','released','rot-held','lost-water','rot'):
                holder = None
        assert holder not in removed
    for size in ('full','reduced'):
        for mode in ('record','recall'):
            arm=arms[size,mode]
            assert arm['startPopulation'] == len(source) - (len(removed) if size=='reduced' else 0)
            assert arm['sharedFruits'] <= arm['targetedFruits']
            assert arm['sharedDecisions'] <= arm['targetDecisions']
            assert arm['sampleCount'] == 288
            if mode=='record':
                assert arm['recollections'] == 0
            export.append({
                'trial':trial, 'size':size, 'mode':mode,
                'startPopulation':arm['startPopulation'], 'endPopulation':arm['endPopulation'],
                'removedIds':'|'.join(arm['removed']),
                'rememberedAtStart':sum(c['rememberedPlaces']>0 and c['id'] not in (removed if size=='reduced' else set()) for c in source),
                'meanPopulation':arm['populationSum']/arm['sampleCount'],
                'meanGroundFruit':arm['edibleFruitSum']/arm['sampleCount'],
                'meanNearbyAnimals':arm['localAnimalsSum']/arm['populationSum'],
                'meanNearbyFruit':arm['localFruitSum']/arm['populationSum'],
                'targetedFruits':arm['targetedFruits'], 'sharedFruits':arm['sharedFruits'],
                'targetDecisions':arm['targetDecisions'], 'sharedDecisions':arm['sharedDecisions'],
                'recollections':arm['recollections'], 'initialHash':arm['initial'],
                'branchHash':arm['branchStart'], 'weatherHash':arm['weather'],
            })
with (output/'memory-population-branches.csv').open('w',newline='') as file:
    writer=csv.DictWriter(file,export[0].keys(),lineterminator='\n')
    writer.writeheader()
    writer.writerows(export)
for size in ('full','reduced'):
    for mode in ('record','recall'):
        group=[r for r in export if r['size']==size and r['mode']==mode]
        print(size,mode,'targeted',sum(r['targetedFruits'] for r in group),
              'shared',sum(r['sharedFruits'] for r in group),
              'recollections',sum(r['recollections'] for r in group))
