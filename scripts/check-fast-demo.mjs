// Validate the complete real dataset, but compile only a stratified sample.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {validateChunkIndex} from '../src/chunk-index.js';
import {validateChunk,validateConfig} from '../src/classifier.js';
import {TerrainField} from '../src/terrain.js';
import {WorldRenderer} from '../src/world-renderer.js';
import {compileChunk,validateCompiledChunk} from '../src/geometry-compiler.js';
import {chooseSample,checkDetailOwnership} from './ci-sample.mjs';

const start=performance.now(),dir=process.argv[2]??'demo-data',out=process.argv[3]??'fast-demo.json';
const json=p=>JSON.parse(readFileSync(p,'utf8')),read=id=>json(join(dir,id+'.json'));
const region=json('demo-region.json'),cfg=validateConfig(json('render-config.json')),index=validateChunkIndex(json(join(dir,'index.json')),region.chunkSizeM);
assert.deepEqual(index.bboxWgs84,region.bboxWgs84);assert.equal(index.source,region.source);assert.equal(index.name,region.name);
let terrain=null;
if(index.terrain){const m=json(join(dir,'terrain/index.json'));terrain=new TerrainField(m,{frameId:index.frameId,scale:cfg.terrainScale});for(const t of m.tiles)terrain.setTile(json(join(dir,'terrain',t.id+'.json')));assert.ok(terrain.tiles.size===m.tiles.length&&terrain.max>terrain.min);}
const owners=new Map(),records=[];
for(const meta of index.chunks){
 const raw=readFileSync(join(dir,meta.id+'.json')),chunk=validateChunk(JSON.parse(raw.toString('utf8')),index.frameId);
 assert.equal(raw.byteLength,meta.sizeBytes,meta.id);assert.equal(chunk.id,meta.id);assert.equal(chunk.features.length,meta.featureCount);assert.equal(chunk.context?.length??0,meta.contextCount);
 checkDetailOwnership(chunk,meta);
 const categories=new Set();
 if(terrain&&terrain.requiredTiles(chunk).size>1)categories.add('terrainBoundary');
 for(const f of chunk.features){
  assert.ok(!owners.has(f.id),'Duplicate feature owner '+f.id);owners.set(f.id,meta.id);
  const t=f.tags;
  if(t.building&&t.building!=='no')categories.add('building');
  if(t.bridge&&t.bridge!=='no')categories.add('bridge');
  if(t.railway==='rail')categories.add('rail');
  if(t.natural==='wood'||t.landuse==='forest')categories.add('forest');
  if(t.shop||t.office||t.amenity&&['restaurant','bar','bank','hospital','doctors','fuel'].includes(t.amenity))categories.add('business');
  if(t.highway)categories.add('road');
  if(t.amenity==='parking'||t.amenity==='parking_space')categories.add('parking');
  if(t.natural==='water'||t.waterway)categories.add('water');
 }
 records.push({...meta,categories:[...categories]});
}
const overview=json(join(dir,'overview.json'));if(index.lodHierarchy)for(const f of overview.features)assert.equal(owners.get(f.id),f.ownerChunkId,'Overview owner '+f.id);
const selection=chooseSample(records);
for(const category of selection.available)assert.ok(selection.covered.includes(category),'Missing sample category '+category);
for(const category of ['building','bridge','rail','forest','business','road'])assert.ok(selection.covered.includes(category),'Expected real dataset category '+category);
if(terrain)assert.ok(selection.covered.includes('terrainBoundary'),'Expected terrain seam case');
const metadataMs=performance.now()-start,scene=new THREE.Scene(),renderer=new WorldRenderer(scene,cfg,{frameId:index.frameId,groundBounds:index.bounds,terrain}),rows=[];
try{
 for(const id of selection.ids){
  const chunk=read(id),row={id,features:chunk.features.length,qualities:{}};
  for(const quality of ['coarse','medium','full']){
   const t=performance.now(),payload=compileChunk(chunk,cfg,{terrain,quality});validateCompiledChunk(payload);assert.equal(payload.quality,quality);assert.deepEqual(payload.ids,chunk.features.map(f=>f.id));
   if(quality==='coarse')for(const k of ['structures','roofDetails','windows','buildingDetails','yardDetails','lamps','pools','signals','crossings','markings','bridgeDetails','transitProps','trees','forestBillboards','forestNear'])assert.equal(payload.groups[k].length,0,id+' '+quality+' '+k);
   if(quality==='medium')for(const k of ['roofDetails','windows','buildingDetails','yardDetails','lamps','pools','signals','crossings','bridgeDetails','transitProps','forestNear'])assert.equal(payload.groups[k].length,0,id+' '+quality+' '+k);
   renderer.mountCompiledChunk(payload);renderer.update({spanM:quality==='coarse'?1500:quality==='medium'?620:100});assert.equal(renderer.owners.size,chunk.features.length);assert.equal(renderer.chunks.size,1);renderer.removeChunk(id);assert.equal(renderer.owners.size,0);row.qualities[quality]=Math.round(performance.now()-t);
  }
  rows.push(row);
 }
}finally{renderer.dispose();}
assert.equal(scene.children.length,0);
const report={chunks:index.chunks.length,features:owners.size,metadataMs:Math.round(metadataMs),totalMs:Math.round(performance.now()-start),...selection,rows};
writeFileSync(out,JSON.stringify(report,null,2)+'\n');console.log('FAST DEMO '+JSON.stringify(report));
