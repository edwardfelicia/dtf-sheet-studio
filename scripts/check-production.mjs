// Read-only production probe. No artwork, accounts or analytics.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const base='https://edwardfelicia.github.io/dtf-sheet-studio/';
const hash=data=>createHash('sha256').update(data).digest('hex');
const paths=['index.html','src/simple-app.js','src/export.js','src/storage.js','src/reliability.js','src/download-local.js','sw.js','manifest.webmanifest'];
for(const path of paths){
  let failure;
  for(let attempt=0;attempt<3;attempt++){
    try{
      const response=await fetch(new URL(path+'?health='+Date.now(),base),{
        cache:'no-store',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}});
      if(!response.ok)throw Error('HTTP '+response.status);
      const actual=Buffer.from(await response.arrayBuffer());
      const expected=await readFile(new URL('../'+path,import.meta.url));
      if(hash(actual)!==hash(expected))throw Error('Deployed file differs from main (stale or incomplete release)');
      console.log('OK '+path+' '+actual.length+' bytes');
      failure=null;break;
    }catch(error){failure=error;if(attempt<2)await new Promise(resolve=>setTimeout(resolve,3000));}
  }
  if(failure)throw Error(path+': '+failure.message);
}
