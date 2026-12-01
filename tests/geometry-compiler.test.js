import test from 'node:test';
import {estimateGeometryBytes,estimateCpuBufferBytes} from '../src/performance-metrics.js';
import {chunkBounds} from '../src/chunk-culling.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {readFileSync} from 'node:fs';
import {WorldRenderer} from '../src/world-renderer.js';
import {TerrainField} from '../src/terrain.js';
import {compileChunk,transferList,validateCompiledChunk} from '../src/geometry-compiler.js';
import {compileBuildingDetails,prepareBuildingDetailContext,BUILDING_DETAIL_GROUPS} from '../src/building-detail-compiler.js';
import {assertDetailParity} from '../scripts/detail-parity.mjs';
import {finishSteps} from '../src/compiled-chunk.js';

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

test('100m detail layers preserve geometry, original ownership and mounted objects across LOD upgrade',()=>{
 const features=[{...chunk.features[0],tags:{building:'apartments','building:levels':'3','roof:shape':'gabled'}},...chunk.features.slice(1),{id:'way:99:area:0',tags:{building:'house','building:levels':'2','roof:shape':'gabled'},geometry:{type:'Polygon',coordinates:[[[60,10],[74,10],[74,24],[60,24],[60,10]]]}}];const source={...chunk,features,detailCells:[{id:'d_0_0',featureIds:features.slice(0,2).map(f=>f.id)},{id:'d_1_0',featureIds:features.slice(2,-1).map(f=>f.id)},{id:'d_2_0',featureIds:[features.at(-1).id]}]},terrainField=terrain(),full=compileChunk(source,cfg,{terrain:terrainField}),base=compileChunk(source,cfg,{terrain:terrainField,separateBuildingDetails:true}),medium=compileChunk(source,cfg,{terrain:terrainField,quality:'medium',separateBuildingDetails:true}),ctx=prepareBuildingDetailContext(source,cfg),patches=source.detailCells.map(c=>compileBuildingDetails(source,cfg,{terrain:terrainField,cellId:c.id,context:ctx}));
 for(const p of [base,medium,...patches])validateCompiledChunk(p);
 for(const k of BUILDING_DETAIL_GROUPS){assert.equal(base.groups[k].length,0);assert.equal(medium.groups[k].length,0);}
 assert.deepEqual(base.groups.structures,full.groups.structures);assert.deepEqual(medium.groups.structures,full.groups.structures);assertDetailParity(full,patches);
 assert.ok(patches[0].stats.buildingDetails>0);assert.equal(patches[1].stats.features,0);assert.ok(patches[2].stats.buildingDetails>0);
 const r=renderer(terrain());r.mountCompiledChunk(medium);const old=r.chunks.get(source.id),body=old.groups.structures.children[0],owners=[...r.owners];
 const stage=finishSteps(r.prepareBuildingDetailSteps(patches[0],old));assert.equal(old.detailLayers.size,0);assert.equal(stage.commit(),true);stage.dispose();assert.equal(old.groups.structures.children[0],body);assert.deepEqual([...r.owners],owners);const layer=old.detailLayers.get('d_0_0'),window=layer.groups.windows.children[0];assert.ok(window);assert.equal(old.bufferBytes,estimateGeometryBytes(old.group));assert.equal(old.cpuBufferBytes,estimateCpuBufferBytes(old.group));const measured=chunkBounds(old.group,{terrain:r.terrain});assert.ok(old.bounds.current.containsBox(measured.current));assert.ok(old.bounds.maximum.containsBox(measured.maximum));
 assert.throws(()=>r.mountCompiledChunk(patches[0]),/patch mount/);
 const upgrade=compileChunk(source,cfg,{terrain:terrainField,separateBuildingDetails:true,reuseBuildingBodies:true});validateCompiledChunk(upgrade);assert.equal(upgrade.groups.structures.length,0);assert.equal(upgrade.groups.buildingOverview.length,0);for(const k of Object.keys(base.groups).filter(k=>!['structures','buildingOverview'].includes(k)))assert.deepEqual(upgrade.groups[k],base.groups[k]);const emptyRenderer=renderer(terrain());assert.throws(()=>emptyRenderer.mountCompiledChunk(upgrade),/Missing compatible/);emptyRenderer.dispose();r.mountCompiledChunk(upgrade);const next=r.chunks.get(source.id);assert.equal(next.groups.structures.children[0],body);assert.equal(next.detailLayers.get('d_0_0'),layer);assert.equal(next.detailLayers.get('d_0_0').groups.windows.children[0],window);assert.deepEqual([...r.owners],owners);
 assert.equal(r.removeBuildingDetail(source.id,'d_0_0'),true);assert.equal(next.detailLayers.size,0);assert.equal(next.groups.windows.children.length,0);assert.deepEqual([...r.owners],owners);r.dispose();
});

test('cached full buildings obey displayed world-meter zoom limits without recompiling',()=>{const r=renderer(terrain());r.setChunk(chunk);const c=r.chunks.get(chunk.id),mesh=c.groups.structures.children[0];for(const [span,bodies,details] of [[1215,false,false],[1000,true,false],[301,true,false],[300,true,true],[65,true,true],[1215,false,false]]){r.update({spanM:span,viewportHeight:1080});assert.equal(c.groups.structures.visible,bodies);assert.equal(c.groups.buildingOverview.visible,!bodies);for(const k of ['windows','roofDetails','buildingDetails','lamps','pools'])assert.equal(c.groups[k].visible,details,k+' at '+span);assert.equal(c.groups.structures.children[0],mesh);assert.equal(r.chunks.get(chunk.id),c);}r.dispose();});

test('idle material batching preserves layer ownership, exact instance data and terrain rescaling',()=>{const source={...chunk,features:[{...chunk.features[0],tags:{building:'apartments','building:levels':'3','roof:shape':'gabled'}},{...chunk.features[0],id:'way:99:area:0',tags:{building:'apartments','building:levels':'3','roof:shape':'gabled'},geometry:{type:'Polygon',coordinates:[[[60,10],[74,10],[74,24],[60,24],[60,10]]]}}],detailCells:[{id:'d_0_0',featureIds:[chunk.features[0].id]},{id:'d_1_0',featureIds:['way:99:area:0']}]};const tf=terrain(),r=renderer(tf);r.mountCompiledChunk(compileChunk(source,cfg,{terrain:tf,separateBuildingDetails:true}));const c=r.chunks.get(source.id);for(const cell of source.detailCells){const stage=finishSteps(r.prepareBuildingDetailSteps(compileBuildingDetails(source,cfg,{terrain:tf,cellId:cell.id}),c));assert.equal(stage.commit(),true);stage.dispose();}const owner=[...r.owners],before=c.bufferBytes,result=r.compactBuildingDetails(source.id);assert.ok(result&&result.before>result.after);assert.equal(c.detailLayers.size,2);assert.deepEqual([...r.owners],owner);assert.ok(c.detailBatch.originals.every(m=>!m.visible));assert.equal(c.bufferBytes,before+result.extraGpuBytes);assert.equal(c.bufferBytes,estimateGeometryBytes(c.group));assert.equal(c.cpuBufferBytes,estimateCpuBufferBytes(c.group));for(const g of Object.values(c.detailBatch.groups))for(const m of g.children)if(m.isInstancedMesh){const originals=c.detailBatch.originals.filter(o=>o.isInstancedMesh&&o.material===m.material);assert.deepEqual([...m.instanceMatrix.array],originals.flatMap(o=>[...o.instanceMatrix.array]));}r.applyTerrainScale(1.5);assert.equal(c.detailBatch,null);assert.ok([...c.detailLayers.values()].every(l=>Object.values(l.groups).every(g=>g.children.every(m=>m.visible))));assert.equal(c.bufferBytes,before);assert.ok(r.compactBuildingDetails(source.id));assert.equal(r.removeBuildingDetail(source.id,'d_0_0'),true);assert.equal(c.detailBatch,null);assert.equal(c.detailLayers.size,1);assert.deepEqual([...r.owners],owner);r.dispose();});

test('shader facades retain wall ownership, omit regular window instances, and preserve complex fallback and LOD',()=>{
 const house={...chunk.features[0],tags:{building:'apartments','building:levels':'3',height:'10','roof:shape':'flat'}},church={...house,id:'way:99:area:0',tags:{building:'church',height:'12','roof:shape':'gabled'},geometry:{type:'Polygon',coordinates:[[[60,10],[74,10],[74,24],[60,24],[60,10]]]}},source={...chunk,features:[house,church],detailCells:[{id:'d_0_0',featureIds:[house.id]},{id:'d_1_0',featureIds:[church.id]}]},config={...cfg,facadeWindows:'shader'},tf=terrain();
 const mesh=compileChunk(source,cfg,{terrain:tf,quality:'medium',separateBuildingDetails:true}),base=compileChunk(source,config,{terrain:tf,quality:'medium',separateBuildingDetails:true});validateCompiledChunk(base);assert.equal(base.stats.shaderFacades,1);const walls=base.groups.structures.filter(e=>e.material.endsWith('.wall.shader'));assert.ok(walls.length>0);for(const w of walls){assert.ok(w.featureRanges.every(x=>x.id===house.id));assert.equal(w.geometry.attributes.wocFacadeCoord.itemSize,4);assert.ok(w.geometry.attributes.wocFacadeCoord.array.some(x=>x>0));assert.equal(w.geometry.attributes.wocFacadeShape.array.length,w.geometry.attributes.wocFacadeCoord.array.length);}
 assert.deepEqual(base.ids,mesh.ids);for(const c of source.detailCells){const before=compileBuildingDetails(source,cfg,{terrain:tf,cellId:c.id}),after=compileBuildingDetails(source,config,{terrain:tf,cellId:c.id});validateCompiledChunk(after);assert.deepEqual(before.groups.roofDetails,after.groups.roofDetails);assert.deepEqual(before.groups.buildingDetails,after.groups.buildingDetails);if(c.id==='d_0_0'){assert.ok(before.groups.windows.length);assert.equal(after.groups.windows.length,0);assert.equal(after.stats.shaderFacades,1);}else assert.deepEqual(after.groups.windows,before.groups.windows);}
 const malformed=structuredClone(base);delete malformed.groups.structures.find(e=>e.material.endsWith('.wall.shader')).geometry.attributes.wocFacadeExtra;assert.throws(()=>validateCompiledChunk(malformed),/facade shader attributes/);
 const r=new WorldRenderer(new THREE.Scene(),config,{frameId:'test',terrain:tf});r.mountCompiledChunk(base);const c=r.chunks.get(source.id),wall=c.groups.structures.children.find(m=>m.geometry.getAttribute('wocFacadeCoord')),attribute=wall.geometry.getAttribute('wocFacadeCoord'),saved=attribute.array.slice();assert.equal(r.owners.size,2);r.update({spanM:65});assert.equal(r.facadeUniforms.wocWindowsEnabled.value,1);r.setNight(false);assert.equal(r.facadeUniforms.wocWindowEmission.value,0);r.setNight(true);assert.ok(r.facadeUniforms.wocWindowEmission.value>0);r.setBudgetPressure(true);assert.equal(r.facadeUniforms.wocWindowsEnabled.value,0);r.setBudgetPressure(false);r.update({spanM:900});assert.equal(r.facadeUniforms.wocWindowsEnabled.value,0);r.update({spanM:65});r.applyTerrainScale(1.5);assert.deepEqual(attribute.array,saved);assert.equal(c.groups.structures.children.find(m=>m.geometry.getAttribute('wocFacadeCoord')),wall);r.dispose();
});
