// Same committed PBF inputs and terrain, same machine, old/new compiler.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as THREE from 'three';
import {WorldRenderer} from '../src/world-renderer.js';
import {TerrainField} from '../src/terrain.js';
import {compileChunk,transferList,validateCompiledChunk} from '../src/geometry-compiler.js';

const dir=process.argv[2]??'demo-data',baselineDir=process.argv[3],reportPath=process.argv[4]??'compiler-comparison.json';
const json=p=>JSON.parse(readFileSync(p,'utf8')),index=json(resolve(dir,'index.json')),config=json('render-config.json');
const terrainManifest=index.terrain?json(resolve(dir,'terrain/index.json')):null;
function field(Type){if(!terrainManifest)return null;const t=new Type(terrainManifest,{frameId:index.frameId,scale:config.terrainScale});for(const tile of terrainManifest.tiles)t.setTile(json(resolve(dir,'terrain',tile.id+'.json')));return t;}
const baseline=baselineDir?await import(pathToFileURL(resolve(baselineDir,'src/world-renderer.js')).href):null;
const BaseTerrain=baselineDir?(await import(pathToFileURL(resolve(baselineDir,'src/terrain.js')).href)).TerrainField:TerrainField;
function renderer(Type,Field){const scene=new THREE.Scene(),r=new Type(scene,config,{frameId:index.frameId,groundBounds:index.bounds,terrain:field(Field)});return {r,scene};}
function arrays(a,b,label){assert.equal(a.length,b.length,label+' length');for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>1e-4||!Number.isFinite(a[i])||!Number.isFinite(b[i]))assert.fail(label+' element '+i+': '+a[i]+' != '+b[i]);}
function nodes(group){const list=[];group.traverse(o=>{if(o.geometry&&!o.isSprite)list.push(o);});return list;}
function compare(a,b){assert.deepEqual(Object.keys(a.groups),Object.keys(b.groups));for(const key of Object.keys(a.groups)){const aa=nodes(a.groups[key]),bb=nodes(b.groups[key]);assert.equal(aa.length,bb.length,key+' mesh count');for(let i=0;i<aa.length;i++){const x=aa[i],y=bb[i],label=key+':'+i;assert.equal(x.type,y.type,label+' type');assert.equal(x.material.type,y.material.type,label+' material');assert.equal(x.castShadow,y.castShadow,label+' shadow');assert.deepEqual(x.userData.featureRanges,y.userData.featureRanges,label+' ranges');assert.deepEqual(Object.keys(x.geometry.attributes).sort(),Object.keys(y.geometry.attributes).sort(),label+' attributes');for(const k of Object.keys(x.geometry.attributes)){const a=x.geometry.attributes[k],b=y.geometry.attributes[k];assert.equal(a.itemSize,b.itemSize);assert.equal(a.normalized,b.normalized);arrays(a.array??a.data.array,b.array??b.data.array,label+' '+k);}assert.equal(Boolean(x.geometry.index),Boolean(y.geometry.index));if(x.geometry.index)arrays(x.geometry.index.array,y.geometry.index.array,label+' index');if(x.isInstancedMesh){assert.equal(x.count,y.count);arrays(x.instanceMatrix.array,y.instanceMatrix.array,label+' matrices');}}}assert.deepEqual(a.businesses,b.businesses);assert.deepEqual(a.transitLocations,b.transitLocations);}
const candidates=index.chunks.filter(c=>c.featureCount>0).sort((a,b)=>a.featureCount-b.featureCount||a.id.localeCompare(b.id));
assert.ok(candidates.length);
const selected=[...new Map([candidates[Math.floor(candidates.length/2)],candidates[Math.floor(candidates.length*.8)],candidates.at(-1)].map(c=>[c.id,c])).values()];
const current=renderer(WorldRenderer,TerrainField),other=renderer(baseline?.WorldRenderer??WorldRenderer,BaseTerrain),timings=[];
try{
 for(const meta of selected){const chunk=json(resolve(dir,meta.id+'.json'));
  // Warm each route once, then alternate measurement order per iteration.
  current.r.setChunk(chunk);other.r.setChunk(chunk);compare(other.r.chunks.get(chunk.id),current.r.chunks.get(chunk.id));current.r.removeChunk(chunk.id);other.r.removeChunk(chunk.id);
  for(let i=0;i<3;i++){let oldMs,newMs,compileMs,mountMs;
   const old=()=>{const t=performance.now();other.r.setChunk(chunk);oldMs=performance.now()-t;};
   const next=()=>{const t=performance.now();const stats=current.r.setChunk(chunk);newMs=performance.now()-t;compileMs=stats.compileMs;mountMs=stats.mountMs;};
   if(i%2){next();old();}else{old();next();}
   timings.push({id:chunk.id,iteration:i,oldMs,newMs,compileMs,mountMs});
   compare(other.r.chunks.get(chunk.id),current.r.chunks.get(chunk.id));current.r.removeChunk(chunk.id);other.r.removeChunk(chunk.id);
  }
  const start=performance.now(),payload=compileChunk(chunk,config,{terrain:current.r.terrain}),compileMs=performance.now()-start;
  const list=transferList(payload),bytes=list.reduce((n,b)=>n+b.byteLength,0);validateCompiledChunk(payload);assert.equal(new Set(list).size,list.length);
  const t=performance.now(),copy=structuredClone(payload,{transfer:list}),transferMs=performance.now()-t;assert.ok(list.every(b=>b.byteLength===0));
  const mountStart=performance.now();current.r.mountCompiledChunk(copy);const validatedMountMs=performance.now()-mountStart;other.r.setChunk(chunk);
  compare(other.r.chunks.get(chunk.id),current.r.chunks.get(chunk.id));current.r.removeChunk(chunk.id);other.r.removeChunk(chunk.id);
  console.log('Roundtrip',chunk.id,JSON.stringify({bytes,compileMs,transferMs,validatedMountMs}));timings.push({id:chunk.id,bytes,roundtripCompileMs:compileMs,transferMs,validatedMountMs});
 }
 const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)],samples=timings.filter(t=>t.oldMs!==undefined),summary={baselineMedianMs:median(samples.map(t=>t.oldMs)),currentMedianMs:median(samples.map(t=>t.newMs)),compileMedianMs:median(samples.map(t=>t.compileMs)),mountMedianMs:median(samples.map(t=>t.mountMs))};
 const ratio=median(samples.map(t=>t.newMs/Math.max(.1,t.oldMs)));const report={baseline:baselineDir??'same implementation',chunks:selected.map(c=>c.id),summary,pairedMedianRatio:ratio,timings};writeFileSync(reportPath,JSON.stringify(report,null,2)+'\n');console.log('PERF-004 '+JSON.stringify(report));
 if(baselineDir)assert.ok(ratio<=1.35||summary.currentMedianMs<=summary.baselineMedianMs+30,'Material compile+mount regression: paired median '+ratio);
}finally{current.r.dispose();other.r.dispose();}
