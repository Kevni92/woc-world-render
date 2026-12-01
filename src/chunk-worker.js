import {compileChunk,compileMarkings,transferList,validateCompiledChunk,COMPILER_VERSION} from './geometry-compiler.js';
import {revision,terrainRevision as terrainFingerprint} from './compiled-chunk.js';
import {compileBuildingDetails,prepareBuildingDetailContext} from './building-detail-compiler.js';
import {workerTerrain} from './chunk-worker-input.js';
import {PayloadLRU,PersistentPayloadCache,compiledCacheKey} from './compiled-cache.js';
let manifest=null,coarseData=null,namespace=null,ram=null,persistent=null;
const clock=()=>performance.now();let lastLayout=null,residentInput=null,residentTerrain=null;
self.onmessage=async({data:m})=>{
 if(m.type==='init'){manifest=m.manifest??null;coarseData=m.coarseData??null;namespace=m.cache?.namespace??null;ram=new PayloadLRU(m.cache?.ramBytes??0);persistent=new PersistentPayloadCache({maxBytes:m.cache?.diskBytes??0});self.postMessage({type:'ready'});return;}
 // The pool owns one job per worker and terminates active cancelled workers.
 if(m.type!=='compile')return;
 try{
  const start=clock(),contextReused=m.reuseContext===true;if(contextReused){if(!residentInput||residentInput.contextKey!==m.contextKey)throw Error('Missing worker context');m={...residentInput,...m};}else if(m.contextKey){residentInput={chunk:m.chunk,config:m.config,tiles:m.tiles,contextKey:m.contextKey};residentTerrain=workerTerrain(manifest,coarseData,m);lastLayout=null;}const terrain=m.contextKey?residentTerrain:workerTerrain(manifest,coarseData,m),markings=m.kind==='markings';
  let key=null,payload=null,cacheStatus='disabled',lookupMs=0,writeMs=0,compileMs=0;
  if(!markings&&namespace){const t=clock();try{key=await compiledCacheKey(namespace,COMPILER_VERSION,m);if(key){payload=ram.get(key);if(payload)cacheStatus='ram';else{const entry=await persistent.get(key);if(entry){payload=entry.payload;cacheStatus='indexeddb';}}if(payload){try{validateCompiledChunk(payload);if(payload.chunkId!==m.chunkId||payload.frameId!==m.chunk.frameId||payload.quality!==m.quality||payload.geometryConfigHash!==m.configRevision||payload.dataRevision!==m.dataRevision||payload.terrainRevision!==m.terrainRevision||payload.detailCellId!==m.detailCellId||Boolean(payload.separateBuildingDetails)!==(['building-base','building-upgrade'].includes(m.kind))||Boolean(payload.reuseBuildingBodies)!==(m.kind==='building-upgrade'))throw Error('Cached identity mismatch');}catch{ram.delete(key);await persistent.delete(key);payload=null;}}if(!payload)cacheStatus='miss';}}catch{key=null;payload=null;cacheStatus='unavailable';}lookupMs=clock()-t;}
  if(!payload){const t=clock();if(m.kind==='building-detail'){const key=m.contextKey??JSON.stringify([m.chunk,m.config]);if(lastLayout?.key!==key)lastLayout={key,context:prepareBuildingDetailContext(m.chunk,m.config)};payload=compileBuildingDetails(m.chunk,m.config,{terrain,cellId:m.detailCellId,context:lastLayout.context});}else payload=markings?{chunkId:m.chunk.id,quality:m.quality,geometryConfigHash:revision(m.config),dataRevision:revision(m.chunk),terrainRevision:terrainFingerprint(terrain,m.chunk),entries:compileMarkings(m.chunk,m.config,terrain)}:compileChunk(m.chunk,m.config,{terrain,quality:m.quality,separateBuildingDetails:['building-base','building-upgrade'].includes(m.kind),reuseBuildingBodies:m.kind==='building-upgrade'});compileMs=clock()-t;}
  const buffers=transferList(payload);
  if(key&&cacheStatus!=='ram'){const t=clock();try{const bytes=buffers.reduce((n,b)=>n+b.byteLength,0)+JSON.stringify(payload.source).length*2+65536;ram.put(key,payload,bytes);if(cacheStatus==='miss')await persistent.put(key,payload,bytes);}catch{}writeMs=clock()-t;}
  const {id,chunkId,generation,quality,configRevision,dataRevision,terrainRevision}=m;
  const compactDetail=m.kind==='building-detail'&&!!m.contextKey;if(compactDetail){const {source,ids,...patch}=payload;payload=patch;}self.postMessage({type:'result',kind:m.kind,id,chunkId,generation,quality,configRevision,dataRevision,terrainRevision,compileMs,cacheStatus,lookupMs,writeMs,contextReused,compactDetail,workerTotalMs:clock()-start,payload},buffers);
 }catch(e){self.postMessage({type:'error',id:m.id,message:String(e?.stack??e)});}
};
