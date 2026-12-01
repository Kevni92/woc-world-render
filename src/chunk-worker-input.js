import {TerrainField} from './terrain.js';
import {revision,terrainRevision} from './compiled-chunk.js';
// Transfer no input buffers: the host retains terrain and source data.
export function workerInput(chunk,config,terrain,generation,quality='full'){
 const tiles=terrain?[...terrain.tileIds(chunk,terrain.step)].filter(id=>terrain.tiles.has(id)).map(id=>{const {values,...raw}=terrain.tiles.get(id);return raw;}):[];
 return {chunkId:chunk.id,chunk,config,configRevision:revision(config),dataRevision:revision(chunk),terrainRevision:terrainRevision(terrain,chunk),generation,quality,scale:terrain?.scale,tiles};
}
export function workerTerrain(manifest,coarseData,input){
 if(!manifest)return null;
 const field=new TerrainField(manifest,{frameId:manifest.frameId,scale:input.scale});
 for(const tile of input.tiles)field.setTile(tile);
 if(coarseData){const tiles=new Map(coarseData.tiles.map(t=>[t.id,t])),{cellsPerTile:n,stride:s,stepM:step,referenceM:ref}=coarseData,size=n*step,c=n/s+1;
 field.fallbackHeight=(x,z,scale)=>{const t=tiles.get('t_'+Math.floor(x/size)+'_'+Math.floor(z/size));if(!t)return 0;const u=(x-t.ix*size)/(step*s),v=(z-t.iz*size)/(step*s),i=Math.min(c-2,Math.floor(u)),j=Math.min(c-2,Math.floor(v)),a=u-i,b=v-j,k=j*c+i,h=t.grid;return ((h[k]*(1-a)*(1-b)+h[k+1]*a*(1-b)+h[k+c]*(1-a)*b+h[k+c+1]*a*b)/10-ref)*scale;};}
 return field;
}
