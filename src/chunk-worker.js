import {compileChunk,compileMarkings,transferList} from './geometry-compiler.js';
import {revision,terrainRevision as terrainFingerprint} from './compiled-chunk.js';
import {workerTerrain} from './chunk-worker-input.js';
let manifest=null,coarseData=null;
self.onmessage=({data:m})=>{
 if(m.type==='init'){manifest=m.manifest??null;coarseData=m.coarseData??null;self.postMessage({type:'ready'});return;}
 // Synchronous compilation cannot process cancellation messages until it
 // returns. The pool terminates the worker when an active job is cancelled.
 if(m.type!=='compile')return;
 try{const start=performance.now(),terrain=workerTerrain(manifest,coarseData,m),payload=m.kind==='markings'?{chunkId:m.chunk.id,quality:m.quality,geometryConfigHash:revision(m.config),dataRevision:revision(m.chunk),terrainRevision:terrainFingerprint(terrain,m.chunk),entries:compileMarkings(m.chunk,m.config,terrain)}:compileChunk(m.chunk,m.config,{terrain,quality:m.quality});
 const {id,chunkId,generation,quality,configRevision,dataRevision,terrainRevision}=m;
 self.postMessage({type:'result',kind:m.kind,id,chunkId,generation,quality,configRevision,dataRevision,terrainRevision,compileMs:performance.now()-start,payload},transferList(payload));}
 catch(e){self.postMessage({type:'error',id:m.id,message:String(e?.stack??e)});}
};
