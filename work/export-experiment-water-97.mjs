// Run from the archived 008b44b checkout: node work/export-experiment-water-97.mjs output.json
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {rolldown} from 'rolldown';

assert(process.argv[2], 'output path required');
const dir=await mkdtemp(join(tmpdir(),'hakoniwa-water-'));
try {
  const input=join(dir,'entry.mjs'), output=join(dir,'model.mjs');
  const source=name=>JSON.stringify(resolve('src/simulation/'+name+'.ts'));
  await writeFile(input,`export {createPlantExperiment} from ${source('createInitialWorld')};\nexport {randomStream,withRandomSource} from ${source('random')};`);
  const bundle=await rolldown({input,platform:'node'});
  await bundle.write({file:output,format:'esm'});await bundle.close();
  const model=await import(pathToFileURL(output).href);
  const world=model.withRandomSource(model.randomStream(97),model.createPlantExperiment);
  const hash=createHash('sha256').update(JSON.stringify(world)).digest('hex');
  assert.equal(hash,'64ad15483bc9a30493868d1bd6c2c76b1e5f9e7c0fd80b87eb64b701d4439564');
  await writeFile(process.argv[2],JSON.stringify({hash,basins:world.waterBasins,sources:world.waterSources}));
} finally {await rm(dir,{recursive:true,force:true});}
