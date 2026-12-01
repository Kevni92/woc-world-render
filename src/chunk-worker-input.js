import {TerrainField} from './terrain.js';
import {revision,terrainRevision} from './compiled-chunk.js';
import {coarseHeightSampler} from './coarse-height.js';
// Transfer no input buffers: the host retains terrain and source data.
export function workerInput(chunk,config,terrain,generation,quality='full'){
 const tiles=terrain?[...terrain.tileIds(chunk,terrain.step)].filter(id=>terrain.tiles.has(id)).map(id=>{const {values,...raw}=terrain.tiles.get(id);return raw;}):[];
 return {chunkId:chunk.id,chunk,config,configRevision:revision(config),dataRevision:revision(chunk),terrainRevision:terrainRevision(terrain,chunk),generation,quality,scale:terrain?.scale,tiles};
}
export function workerTerrain(manifest,coarseData,input){
 if(!manifest)return null;
 const field=new TerrainField(manifest,{frameId:manifest.frameId,scale:input.scale});
 for(const tile of input.tiles)field.setTile(tile);
 if(coarseData)field.fallbackHeight=coarseHeightSampler(coarseData);
 return field;
}

// A source/config/terrain snapshot is reused while immutable inputs remain
// resident. Tokens are local to this pool; persistent cache keys still hash
// the actual source and terrain rather than the token.
export function createWorkerInputCache(){
 const records=new WeakMap();let next=0;
 return (chunk,config,terrain,generation,quality)=>{
  let record=records.get(chunk);
  if(!record||record.config!==config||record.terrain!==terrain||record.scale!==terrain?.scale||record.refs.some(([id,tile])=>terrain.tiles.get(id)!==tile)){
   const input=workerInput(chunk,config,terrain,0,quality),refs=terrain?[...terrain.tileIds(chunk,terrain.step)].map(id=>[id,terrain.tiles.get(id)]):[];
   record={input,config,terrain,scale:terrain?.scale,refs,key:'snapshot-'+(++next)};records.set(chunk,record);
  }
  return {...record.input,generation,quality,contextKey:record.key};
 };
}
