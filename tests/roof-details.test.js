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

test('PV arrays are compact, deterministic, reusable and remain in one material batch',async()=>{
 const {solarTemplateCount}=await import('../src/solar-arrays.js');
 const f=rect('solar-home',{building:'house','roof:shape':'gabled','roof:height':'3',height:'10'}),p=plan(f),m=buildingMesh(p);
 const opts={...settings,chimneyChance:0,windowChance:0};
 const first=roofDetails(p,m,opts).filter(x=>x.material==='roofSolar'),count=solarTemplateCount();
 const second=roofDetails(p,m,opts).filter(x=>x.material==='roofSolar');
 assert.equal(first.length,1);assert.ok(first[0].solarModules>=4);assert.equal(solarTemplateCount(),count);
 assert.equal(first[0].geometry.getAttribute('position').count,first[0].solarModules*6);
 assert.deepEqual(first[0].geometry.getAttribute('position').array,second[0].geometry.getAttribute('position').array);
 const sample=roofSampler(m.roof),a=first[0].geometry.getAttribute('position');
 for(let i=0;i<a.count;i++){const s=sample([a.getX(i),a.getZ(i)]);assert.ok(s);assert.ok(a.getY(i)>s.y&&a.getY(i)-s.y<.2);}
 for(const d of [...first,...second])d.geometry.dispose();m.roof.dispose();m.walls.dispose();
 const s=new THREE.Scene(),wr=new WorldRenderer(s,{...cfg,roofDetails:opts},{frameId:'test'});
 const f2={...f,id:'solar-home2',geometry:{type:'Polygon',coordinates:f.geometry.coordinates.map(r=>r.map(([x,z])=>[x+40,z]))}};
 const st=wr.setChunk({id:'c',version:1,frameId:'test',features:[f,f2]});const group=wr.chunks.get('c').groups.roofDetails;
 assert.equal(st.solarGroups,2);assert.ok(st.solarModules>=8);assert.equal(group.children.filter(x=>x.material===wr.materials.roofSolar).length,1);wr.dispose();
});
test('flat roof PV groups have ordered rows, bounded geometry and do not cross courtyard holes',()=>{
 const f=rect('solar-industrial',{building:'industrial','roof:shape':'flat'});f.geometry.coordinates.push([[9,5],[9,11],[15,11],[15,5],[9,5]]);
 const p=plan(f),m=buildingMesh(p),sample=roofSampler(m.roof),all=roofDetails(p,m,settings),groups=all.filter(x=>x.material==='roofSolar');
 assert.ok(groups.length>=1&&groups.length<=4);assert.ok(groups.reduce((sum,g)=>sum+g.solarModules,0)<=48);
 for(const g of groups){const {shape}=g.solarGroup;assert.ok(shape.cols>=2&&shape.tilted);assert.equal(g.geometry.getAttribute('position').count,g.solarModules*6+shape.rows*12);const a=g.geometry.getAttribute('position');for(let i=0;i<a.count;i++){assert.ok(sample([a.getX(i),a.getZ(i)]));}}
 for(const g of all)g.geometry.dispose();m.roof.dispose();m.walls.dispose();
});
