import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {readFileSync} from 'node:fs';
import {WorldRenderer} from '../src/world-renderer.js';
import {TerrainField} from '../src/terrain.js';
import {compileChunk,transferList,validateCompiledChunk} from '../src/geometry-compiler.js';

const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url)));
const point=(id,tags,coordinates)=>({id,tags,geometry:{type:'Point',coordinates}});
const line=(id,tags,coordinates)=>({id,tags,geometry:{type:'LineString',coordinates}});
const chunk={version:1,id:'mixed',frameId:'test',features:[
 {id:'way:10:area:0',tags:{building:'yes'},geometry:{type:'Polygon',coordinates:[[[10,10],[22,10],[22,20],[10,20],[10,10]]]}},
 point('node:1:0',{amenity:'bar',name:'Test Bar'},[15,15]),point('node:2:0',{natural:'tree'},[30,30]),
 line('way:20:line:0',{highway:'secondary',lanes:'2'},[[2,40],[95,40]]),
 line('way:21:line:0',{highway:'secondary',bridge:'yes',layer:'1',lanes:'2'},[[10,65],[90,65]]),
 line('way:22:line:0',{railway:'rail'},[[35,5],[35,95]]),
 point('node:3:0',{highway:'bus_stop',name:'Test stop'},[25,40])
]};
function terrain(){const m={version:1,frameId:'test',stepM:100,cellsPerTile:1,referenceM:0,tiles:[{id:'t_0_0',ix:0,iz:0}]};return new TerrainField(m,{frameId:'test',scale:1}).setTile({version:1,frameId:'test',id:'t_0_0',ix:0,iz:0,samplesDm:[100,200,300,500]});}
function renderer(t=null){return new WorldRenderer(new THREE.Scene(),cfg,{frameId:'test',terrain:t});}
function describe(c){const out=[];for(const [key,g] of Object.entries(c.groups))g.traverse(o=>{if(!o.geometry||o.isSprite)return;out.push({key,kind:o.type,attributes:Object.fromEntries(Object.entries(o.geometry.attributes).map(([k,a])=>[k,{size:a.itemSize,values:[...(a.array??a.data.array)]}])),index:o.geometry.index?[...o.geometry.index.array]:null,matrix:o.isInstancedMesh?[...o.instanceMatrix.array]:null,ranges:o.userData.featureRanges,shadow:o.castShadow});});return out;}
test('CPU-only deterministic compilation, complete transfer, zero-copy mesh/instance mount',()=>{
 const t=terrain(),p=compileChunk(chunk,cfg,{terrain:t});assert.equal(globalThis.document,undefined);validateCompiledChunk(p);
 assert.deepEqual(p,compileChunk(chunk,cfg,{terrain:t}));
 const transfer=transferList(p);assert.ok(transfer.length>0);assert.equal(new Set(transfer).size,transfer.length);const alias=new Float32Array(2);assert.equal(transferList({a:alias,b:alias.subarray(1)}).length,1);
 const received=structuredClone(p,{transfer});assert.ok(transfer.every(b=>b.byteLength===0));validateCompiledChunk(received);
 const a=renderer(terrain()),b=renderer(terrain());a.setChunk(chunk);b.mountCompiledChunk(received);
 assert.deepEqual(describe(a.chunks.get(chunk.id)),describe(b.chunks.get(chunk.id)));
 const c=b.chunks.get(chunk.id),meshEntry=received.groups.structures.find(e=>e.kind==='mesh');assert.ok(meshEntry);assert.equal(c.groups.structures.children[0].geometry.getAttribute('position').array,meshEntry.geometry.attributes.position.array);
 const instance=received.groups.trees.find(e=>e.kind==='instances');assert.equal(c.groups.trees.children[0].instanceMatrix.array,instance.matrices);
 assert.deepEqual(a.getBusinesses(),b.getBusinesses());assert.deepEqual(a.getTransitLocations(),b.getTransitLocations());
 for(const r of [a,b]){r.setBusinessFilter('bar');r.setBusinessHover('node:1:0');r.update({spanM:200,seconds:0});r.update({spanM:200,seconds:1});r.setVisualSettings({version:1,theme:{terrainScale:2,markWidthM:.22,markDashM:4,markGapM:4}});}
 assert.deepEqual(describe(a.chunks.get(chunk.id)),describe(b.chunks.get(chunk.id)));
 const cam=new THREE.OrthographicCamera(-50,50,50,-50,.1,500);cam.position.set(15,100,15);cam.up.set(0,0,-1);cam.lookAt(15,0,15);cam.updateMatrixWorld();const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(0,0),cam);assert.deepEqual(a.pickBusiness(ray),b.pickBusiness(ray));assert.equal(b.pickBusiness(ray)?.type,'bar');
 for(const r of [a,b]){assert.throws(()=>r.removeTerrainTile('t_0_0'),/in use/);r.dispose();}
});
test('reject malformed/stale payload before replacing a resident chunk',()=>{
 const r=renderer(),p=compileChunk(chunk,cfg);r.setChunk(chunk);const old=r.chunks.get(chunk.id);
 const invalid=structuredClone(p);invalid.groups.structures[0].geometry.attributes.position.array[0]=NaN;assert.throws(()=>r.mountCompiledChunk(invalid),/Invalid compiled chunk/);
 const index=structuredClone(p);index.groups.structures[0].geometry.index=new Uint32Array([0,1,99999999]);assert.throws(()=>r.mountCompiledChunk(index),/index/);
 const stale=structuredClone(p);stale.geometryConfigHash='stale';assert.throws(()=>r.mountCompiledChunk(stale),/Stale/);
 const missing=structuredClone(p);missing.groups.structures[0].material='not-a-material';assert.throws(()=>r.mountCompiledChunk(missing),/material/);
 assert.throws(()=>validateCompiledChunk(p,{maxBytes:1}),/budget/);assert.equal(r.chunks.get(chunk.id),old);assert.equal(r.owners.size,chunk.features.length);
 const ac=new AbortController();assert.throws(()=>compileChunk(chunk,cfg,{signal:ac.signal,checkpoint:stage=>{if(stage==='bridges')ac.abort(Error('cancelled'));}}),/cancelled/);
 const duplicate=compileChunk({...chunk,id:'other'},cfg);assert.throws(()=>r.mountCompiledChunk(duplicate),/belongs to/);assert.equal(r.chunks.size,1);r.dispose();
});
