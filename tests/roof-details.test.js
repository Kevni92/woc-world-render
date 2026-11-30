import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';import {readFileSync} from 'node:fs';
import {createBuildingPlanner} from '../src/building-layout.js';import {buildingMesh} from '../src/roof-builder.js';import {roofDetails,roofSampler} from '../src/roof-details.js';import {classify} from '../src/classifier.js';import {WorldRenderer} from '../src/world-renderer.js';
const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url)));
const rect=(id,tags)=>({id,tags,geometry:{type:'Polygon',coordinates:[[[0,0],[24,0],[24,16],[0,16],[0,0]]]}});
const plan=f=>createBuildingPlanner([{f,p:classify(f,cfg)}],cfg).plan(f);
const settings={windowChance:1,chimneyChance:1,residentialPvChance:1,industrialPvChance:1};
test('real sloped roof sampling and deterministic smoke-free residential details',()=>{
 const p=plan(rect('house',{building:'house','roof:shape':'gabled','roof:height':'3',height:'10'})),m=buildingMesh(p),sample=roofSampler(m.roof);
 assert.ok(Math.abs(sample([12,8]).y-10)<1e-5);assert.equal(sample([-1,0]),null);assert.ok(sample([12,3]).normal.y<1);
 const a=roofDetails(p,m,settings),b=roofDetails(p,m,settings);assert.ok(a.some(x=>x.material==='roofChimney'));assert.ok(a.some(x=>x.material==='roofSolar'));assert.deepEqual(a.map(x=>x.material),b.map(x=>x.material));
 for(const x of [...a,...b]){assert.ok([...x.geometry.getAttribute('position').array].every(Number.isFinite));x.geometry.dispose();}m.roof.dispose();m.walls.dispose();
});
test('flat industrial roof has parapet, mounted PV, independent detail LOD and proper disposal',()=>{
 const f=rect('industrial',{building:'industrial','roof:shape':'flat'}),p=plan(f),m=buildingMesh(p),a=roofDetails(p,m,settings);assert.ok(a.some(x=>x.material==='roofTrim'));assert.ok(a.some(x=>x.material==='roofSolar'));assert.ok(!a.some(x=>x.material==='roofChimney'));for(const x of a)x.geometry.dispose();m.roof.dispose();m.walls.dispose();
 const s=new THREE.Scene(),w=new WorldRenderer(s,{...cfg,roofDetails:settings},{frameId:'test'});const st=w.setChunk({id:'c',version:1,frameId:'test',features:[f]});assert.ok(st.roofDetails>0);const g=w.chunks.get('c').groups;w.update({spanM:100});assert.ok(g.roofDetails.visible&&g.roofDetails.children.length);w.update({spanM:1000});assert.equal(g.roofDetails.visible,false);w.dispose();assert.equal(s.children.length,0);
});
