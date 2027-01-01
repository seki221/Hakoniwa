"""Extract comparable 10-minute observations and exact meals from prior trial 2 traces."""
import csv
import json
import math
import sys
from pathlib import Path

sight = json.loads(Path(sys.argv[1]).read_text())
grass = json.loads(Path(sys.argv[2]).read_text())
output = Path(sys.argv[3])
output.mkdir(parents=True, exist_ok=True)
cases = [
    ('creature_3@0', 405, 765, (-15.331247585281853, -35.05129239714544), 'grass_seed_2635', 551),
    ('creature_4@0', 7925, 8285, (-34.52613170679266, 30.0574641356992), 'grass_seed_9354', 7930),
]
rows, meal_rows = [], []
for who, start, end, place, grass_id, meal_time in cases:
    observations = [sample for sample in sight['samples'][who] if start - 10 <= sample[0] <= end]
    meal = next(item for item in grass['grass'] if item['who'] == who and item['t'] == meal_time and item['id'] == grass_id)
    meals_in_window = [item for item in grass['grass'] if item['who'] == who and start < item['t'] <= end]
    assert meals_in_window == [meal]
    # This verifies both prior instruments recorded the same pre-action position
    # when a meal happens exactly on a 10-minute sampling boundary.
    if meal_time % 10 == 0:
        sample = next(sample for sample in observations if sample[0] == meal_time)
        assert sample[1:3] == meal['position'] and sample[6] == grass_id
    assert any(sample[6] == grass_id for sample in observations if sample[0] <= meal_time)
    for tick, x, z, satiety, thirst, state, target in observations:
        rows.append({'individual':who,'memoryMinute':start,'minute':tick,'relativeMinute':tick-start,
                     'x':x,'z':z,'satiety':satiety,'thirst':thirst,'state':state,'targetFoodId':target or '',
                     'distanceFromRememberedPlace':math.dist((x,z),place)})
    meal_rows.append({'individual':who,'memoryMinute':start,'minute':meal_time,'grassId':grass_id,
                      'actorX':meal['position'][0],'actorZ':meal['position'][1],
                      'grassX':meal['foodPosition'][0],'grassZ':meal['foodPosition'][1],
                      'grassDistanceFromPlace':math.dist(meal['foodPosition'],place)})
for name, data in [('grass-appetite-paths.csv', rows), ('grass-appetite-meals.csv', meal_rows)]:
    with (output / name).open('w', newline='') as file:
        writer = csv.DictWriter(file, fieldnames=data[0].keys(), lineterminator='\n')
        writer.writeheader()
        writer.writerows(data)
