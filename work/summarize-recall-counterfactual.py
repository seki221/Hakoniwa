"""Validate paired full-population branches and summarize fruit co-presence."""
import csv
import json
import sys
from pathlib import Path

source, reference, destination = map(Path, sys.argv[1:4])
data = json.loads(source.read_text())
prior = list(csv.DictReader(reference.open()))
rows = []
for trial in range(5):
    arms = [next(r for r in data if r['trial']==trial and r['size']=='full' and r['mode']==mode)
            for mode in ('record','recall')]
    assert arms[0]['branchStart'] == arms[1]['branchStart']
    assert arms[0]['initial'] == arms[1]['initial']
    assert arms[0]['weather'] == arms[1]['weather']
    for arm in arms:
        previous = next(r for r in prior if int(r['trial'])==trial and r['size']=='full' and r['mode']==arm['mode'])
        for field in ('startPopulation','endPopulation','targetedFruits','sharedFruits',
                      'targetDecisions','sharedDecisions','recollections'):
            assert arm[field] == int(previous[field]), (trial,arm['mode'],field)
        for field,oldfield in [('initial','initialHash'),('branchStart','branchHash'),('weather','weatherHash')]:
            assert arm[field] == previous[oldfield]
        assert 0 <= arm['fruitSharedSamples'] <= arm['visibleFruitSamples']
        assert 0 <= arm['recallsNearBoth'] <= min(arm['recallsNearFruit'],arm['recallsNearOther'])
        assert 0 <= arm['recallsNearFruit'] <= arm['recollections']
        rows.append({field:arm[field] for field in (
            'trial','mode','startPopulation','endPopulation','sampleCount','populationSum',
            'edibleFruitSum','localAnimalsSum','localFruitSum','visibleFruitSamples','fruitSharedSamples',
            'targetedFruits','sharedFruits','recollections','recallsNearFruit','recallsNearOther','recallsNearBoth')})
destination.mkdir(parents=True,exist_ok=True)
with (destination/'recalled-food-counterfactual.csv').open('w',newline='') as file:
    writer=csv.DictWriter(file,rows[0].keys(),lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
for r in rows:
    print(r['trial'],r['mode'],'fruit shared',r['fruitSharedSamples'], '/',r['visibleFruitSamples'],
          'recall destination fruit',r['recallsNearFruit'],'/',r['recollections'])
