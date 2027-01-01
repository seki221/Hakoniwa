"""Compare matching clock times with similar population and ground fruit availability."""
import csv
import sys
from pathlib import Path

source = Path(sys.argv[1])
output = Path(sys.argv[2])
output.mkdir(parents=True, exist_ok=True)
summaries, matched_rows, all_timelines = [], [], []
for trial in range(5):
    root = source / f'crowding-trial{trial}'
    summaries_by_mode = {r['mode']:r for r in csv.DictReader((root/'fruit-crowding-summary.csv').open())}
    rows = list(csv.DictReader((root/'fruit-crowding-timeline.csv').open()))
    all_timelines.extend({'trial':trial, **row} for row in rows)
    by_mode = {mode:{int(r['tick']):r for r in rows if r['mode']==mode} for mode in ('record','recall')}
    assert by_mode['record'].keys() == by_mode['recall'].keys()
    matches = []
    for tick, left in by_mode['record'].items():
        right = by_mode['recall'][tick]
        if abs(int(left['population']) - int(right['population'])) > 2:
            continue
        if abs(int(left['groundFruit']) - int(right['groundFruit'])) > 1:
            continue
        matches.append((left,right))
        matched_rows.append({
            'trial':trial, 'tick':tick,
            **{f'{mode}_{name}':row[name] for mode,row in (('record',left),('recall',right))
               for name in ('population','groundFruit','meanNearbyAnimals','meanNearbyFruit',
                            'fruitTargets','peopleSharingTarget','sharedTargets')},
        })
    result = {'trial':trial, 'allPairedSnapshots':len(by_mode['record']), 'matchedSnapshots':len(matches)}
    for index,mode in enumerate(('record','recall')):
        all_row = summaries_by_mode[mode]
        result[f'{mode}_meanPopulation'] = all_row['meanPopulation']
        result[f'{mode}_meanGroundFruit'] = all_row['meanGroundFruit']
        result[f'{mode}_meanNearbyAnimals'] = all_row['meanNearbyAnimals']
        result[f'{mode}_nearPairFraction'] = all_row['fractionOtherAnimalsNear']
        result[f'{mode}_targetedFruits'] = all_row['targetedFruits']
        result[f'{mode}_multiTargeted'] = all_row['multipleTargeters']
        result[f'{mode}_withinHour'] = all_row['targetedWithinHour']
        result[f'{mode}_simultaneousSnapshots'] = all_row['snapshotsSharedTarget']
        selected = [pair[index] for pair in matches]
        result[f'{mode}_matchedMeanPopulation'] = sum(int(r['population']) for r in selected)/len(selected) if selected else ''
        result[f'{mode}_matchedMeanFruit'] = sum(int(r['groundFruit']) for r in selected)/len(selected) if selected else ''
        result[f'{mode}_matchedMeanNearby'] = sum(float(r['meanNearbyAnimals']) for r in selected)/len(selected) if selected else ''
        result[f'{mode}_matchedTargetSamples'] = sum(int(r['fruitTargets']) for r in selected)
        result[f'{mode}_matchedSharedTargetSamples'] = sum(int(r['peopleSharingTarget']) for r in selected)
        result[f'{mode}_matchedSnapshotsShared'] = sum(int(r['sharedTargets']) > 0 for r in selected)
    summaries.append(result)
for filename, rows in [('crowding-trials-summary.csv',summaries),('crowding-matched-snapshots.csv',matched_rows),('crowding-all-timelines.csv',all_timelines)]:
    if not rows:
        continue
    with (output/filename).open('w',newline='') as file:
        writer=csv.DictWriter(file,rows[0].keys(),lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)
for r in summaries:
    print(r)
