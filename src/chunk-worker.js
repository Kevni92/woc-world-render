import {compileChunk,transferList} from './geometry-compiler.js';
import {workerTerrain} from './chunk-worker-input.js';
let manifest=null,coarseData=null;
self.onmessage=({data:m})=>{
 if(m.type==='init'){manifest=m.manifest??null;coarseData=m.coarseData??null;self.postMessage({type:'ready'});return;}
 // Synchronous compilation cannot process cancellation messages until it
 // returns. The pool terminates the worker when an active job is cancelled.
 if(m.type!=='compile')return;
 try{const start=performance.now(),payload=compileChunk(m.chunk,m.config,{terrain:workerTerrain(manifest,coarseData,m),quality:m.quality});
 const {id,chunkId,generation,quality,configRevision,dataRevision,terrainRevision}=m;
 self.postMessage({type:'result',id,chunkId,generation,quality,configRevision,dataRevision,terrainRevision,compileMs:performance.now()-start,payload},transferList(payload));}
 catch(e){self.postMessage({type:'error',id:m.id,message:String(e?.stack??e)});}
};
