"""Validate first-sight records against recorded fruit and action events."""
import json
import math
import sys
from pathlib import Path

root = Path(sys.argv[1])
for trial in (1, 2, 3):
    for mode in ('record', 'recall'):
        data = json.loads((root / f'{trial}-{mode}.json').read_text())
        fruits = {f['id']:f for f in data['fruits']}
        observations = {}
        for sight in data['sights']:
            key = (sight['who'], sight['id'])
            assert key not in observations
            observations[key] = sight
            assert math.dist(sight['position'], sight['fruitPosition']) <= 10 + 1e-8
            fruit = fruits[sight['id']]
            assert sight['at'][0] < fruit['due']
            ground = None
            for event in fruit['events']:
                if event['at'] >= sight['at']:
                    break
                if event['kind'] in ('drop', 'released'):
                    ground = event['p']
                elif event['kind'] in ('pick', 'rot', 'rot-held', 'lost-water'):
                    ground = None
            assert ground == sight['fruitPosition'], key
            if sight['firstTarget']:
                assert sight['firstTarget']['at'] > sight['at']
        checked = 0
        for fruit in fruits.values():
            for event in fruit['events']:
                if event['kind'] != 'pick' or not event.get('edible'):
                    continue
                key = (event['who'], fruit['id'])
                assert key in observations, key
                assert observations[key]['at'] < event['at'], key
                checked += 1
        print(trial, mode, len(observations), 'first sightings,', checked, 'edible pickups verified')
