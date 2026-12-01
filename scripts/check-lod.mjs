// Matched real 500 m chunks, all three compiler qualities, identical input
// and terrain. Potential draw counts are mounted renderables, not GPU timings;
// actual Chromium main/shadow draw counts are reported by check-browser.py.
import * as THREE from 'three';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {compileChunk,validateCompiledChunk,transferList} from '../src/geometry-compiler.js';
import {WorldRenderer} from '../src/world-renderer.js';
import {TerrainField} from '../src/terrain.js';
import {validateHierarchy} from '../src/parent-coverage.js';
import {percentiles,estimateGeometryBytes} from '../src/performance-metrics.js';
const directory=process.argv[2]??'demo-data',out=process.argv[3]??'lod-comparison.json',json=p=>JSON.parse(readFileSync(p,'utf8')),index=json(join(directory,'index.json')),config=json('render-config.json');
assert.equal(index.chunkSizeM,500);validateHierarchy(index);
const manifest=json(join(directory,'terrain/index.json')),terrain=new TerrainField(manifest,{frameId:index.frameId,scale:config.terrainScale});
for(const t of manifest.tiles)terrain.setTile(json(join(directory,'terrain',t.id+'.json')));
const byDensity=[...index.chunks].sort((a,b)=>a.featureCount-b.featureCount||a.id.localeCompare(b.id));
const selected=new Map([.25,.5,.75,.9,1].map(q=>{const c=byDensity[Math.min(byDensity.length-1,Math.floor(q*byDensity.length))];return [c.id,c];}));
for(const key of ['bridge','railway','building','natural']){const c=index.chunks.find(meta=>json(join(directory,meta.id+'.json')).features.some(f=>key==='bridge'?f.tags.bridge==='yes':key==='railway'?f.tags.railway==='rail':key==='natural'?f.tags.natural==='wood':f.tags.building));if(c)selected.set(c.id,c);}
const scene=new THREE.Scene(),renderer=new WorldRenderer(scene,config,{frameId:index.frameId,groundBounds:index.bounds,terrain}),rows=[];
const measure=(group,visible=false)=>{let calls=0,triangles=0;group[visible?'traverseVisible':'traverse'](o=>{if(o.isSprite){calls++;triangles+=2;return;}if(!o.isMesh&&!o.isLine&&!o.isLineSegments2)return;const g=o.geometry;if(!g)return;calls++;if(o.isMesh){const instances=o.isInstancedMesh?o.count:o.isLineSegments2?(g.attributes.instanceStart?.count??1):1;triangles+=Math.floor((g.index?.count??g.attributes.position?.count??0)/3)*instances;}});return {calls,triangles};};
try{for(const meta of selected.values()){const chunk=json(join(directory,meta.id+'.json')),owned=chunk.features.map(f=>f.id);for(const quality of ['coarse','medium','full']){const t=performance.now(),payload=compileChunk(chunk,config,{terrain,quality}),compileMs=performance.now()-t;validateCompiledChunk(payload);assert.deepEqual(payload.ids,owned);const bytes=transferList(payload).reduce((n,b)=>n+b.byteLength,0),m=performance.now();renderer.mountCompiledChunk(payload);const mountMs=performance.now()-m,group=renderer.chunks.get(chunk.id).group;renderer.update({spanM:620});rows.push({id:chunk.id,quality,compileMs,mountMs,bytes,mountedBytes:estimateGeometryBytes(group),all:measure(group),visible:measure(group,true)});renderer.removeChunk(chunk.id);}}}finally{renderer.dispose();}
const summaries=Object.fromEntries(['coarse','medium','full'].map(q=>{const a=rows.filter(r=>r.quality===q);return [q,{chunks:a.length,compile:percentiles(a.map(r=>r.compileMs)),mount:percentiles(a.map(r=>r.mountMs)),bytes:a.reduce((n,r)=>n+r.bytes,0),triangles:a.reduce((n,r)=>n+r.all.triangles,0),potentialDrawCalls:a.reduce((n,r)=>n+r.all.calls,0),visibleTriangles:a.reduce((n,r)=>n+r.visible.triangles,0),visiblePotentialDrawCalls:a.reduce((n,r)=>n+r.visible.calls,0)}];}));
assert.ok(summaries.coarse.triangles<summaries.full.triangles,'Coarse geometry must omit actual triangles');assert.ok(summaries.coarse.bytes<summaries.full.bytes,'Coarse payload must be smaller');
writeFileSync(out,JSON.stringify({gridM:index.chunkSizeM,rows,summaries},null,2)+'\n');console.log('PERF-006 MATCHED '+JSON.stringify(summaries));
