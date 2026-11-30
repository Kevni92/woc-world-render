import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {planBridges} from '../src/bridge-layout.js';
import {WorldRenderer} from '../src/world-renderer.js';
import {TerrainField} from '../src/terrain.js';
import {readFileSync} from 'node:fs';
const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url)));
const way=(id,coordinates,tags={})=>({id,tags:{highway:'residential',...tags},geometry:{type:'LineString',coordinates}});
const a=way('a',[[5,25],[20,25]]),b=way('b',[[20,25],[80,25]],{bridge:'yes',layer:'1'}),c=way('c',[[80,25],[95,25]]);
const road=f=>({f,p:{id:'road.local'},s:{widthM:6,leftM:1,rightM:1},line:f.geometry.coordinates});
const terrain=()=>{const t=new TerrainField({version:1,frameId:'test',stepM:50,cellsPerTile:1,referenceM:0,tiles:[{id:'t_0_0',ix:0,iz:0},{id:'t_1_0',ix:1,iz:0}]},{frameId:'test',scale:1});t.setTile({version:1,frameId:'test',id:'t_0_0',ix:0,iz:0,samplesDm:[100,0,100,0]});t.setTile({version:1,frameId:'test',id:'t_1_0',ix:1,iz:0,samplesDm:[0,100,0,100]});return t;};
test('bridge spans valley and approaches have identical seam elevation; untagged crossing stays unchanged',()=>{const lower=way('lower',[[50,5],[50,45]]),t=terrain(),p=planBridges([a,b,c,lower].map(road),[],[],t),bridge=p.get(b,b.geometry.coordinates),left=p.get(a,a.geometry.coordinates),right=p.get(c,c.geometry.coordinates);
 assert.deepEqual(left.sample(20,25),bridge.sample(20,25));assert.deepEqual(right.sample(80,25),bridge.sample(80,25));assert.ok(bridge.sample(50,25)[1]>t.height(50,25,1)+4);assert.ok(bridge.sample(50,25)[0]>=5);assert.equal(left.sample(5,25)[0],0);assert.equal(p.get(lower,lower.geometry.coordinates).sample,undefined);assert.ok(bridge.blocked([50,25],1));});
test('renderer creates solid bridge, retains height coefficients on live relief changes and removes chunk',()=>{const t=terrain(),r=new WorldRenderer(new THREE.Scene(),cfg,{frameId:'test',terrain:t});r.setChunk({version:1,id:'c',frameId:'test',features:[a,b,c]});const group=r.chunks.get('c').groups;assert.ok(group.bridges.children.length);assert.ok(group.bridgeDetails.children.length);const mesh=group.bridges.children[0],p=mesh.geometry.getAttribute('position'),e=mesh.geometry.getAttribute('terrainElevation');assert.ok(e);r.setVisualSettings({version:1,theme:{terrainScale:2}});assert.equal(group.bridges.children[0],mesh);for(let i=0;i<p.count;i++)assert.ok(Math.abs(p.getY(i)-e.getX(i)-2*e.getY(i))<.001);r.update({spanM:2000});assert.equal(group.bridgeDetails.visible,false);assert.ok(r.removeChunk('c'));r.dispose();});

test('compatible parallel rail carriers share a mapped bridge footprint',()=>{
 const make=(id,z)=>({id,tags:{railway:'rail',bridge:'yes',layer:'1'},geometry:{type:'LineString',coordinates:[[20,z],[80,z]]}});
 const f=make('rail1',24),g=make('rail2',27),outline={id:'outline',tags:{man_made:'bridge',layer:'1','bridge:structure':'arch'},geometry:{type:'Polygon',coordinates:[[[20,21],[80,21],[80,30],[20,30],[20,21]]]}};
 const p=planBridges([], [f,g].map(f=>({f,p:{id:'transit.track'}})),[f,g,outline],terrain());
 assert.equal(p.bridges.length,1);assert.equal(p.bridges[0].structure,'arch');assert.deepEqual(p.bridges[0].deck,[outline.geometry.coordinates]);assert.deepEqual(p.get(f,f.geometry.coordinates).sample(40,24),p.get(g,g.geometry.coordinates).sample(40,24));
});
test('flat compatibility and rail overview use actual bridge height instead of layer offset',()=>{
 const rail={id:'rail',tags:{railway:'rail',bridge:'yes',layer:'1'},geometry:{type:'LineString',coordinates:[[20,25],[80,25]]}};
 const r=new WorldRenderer(new THREE.Scene(),cfg,{frameId:'test'});r.setChunk({version:1,id:'flat',frameId:'test',features:[rail]});const group=r.chunks.get('flat').groups;
 assert.ok(group.bridges.children.length);const m=group.railOverview.children[0],a=m.geometry.getAttribute('instanceStart');assert.ok(a.count>1);assert.ok(a.getY(0)<1);assert.ok(Array.from({length:a.count},(_,i)=>a.getY(i)).some(y=>y>1.3));r.dispose();
});
