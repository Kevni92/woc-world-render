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
