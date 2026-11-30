import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
let THREE;try{THREE=await import('three');}catch(e){if(process.env.WOC_REQUIRE_THREE==='1')throw e;}
const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url),'utf8'));
const rect=(id,tags,x=0,z=0,w=12,h=8)=>({id,tags,geometry:{type:'Polygon',coordinates:[[[x,z],[x+w,z],[x+w,z+h],[x,z+h],[x,z]]]}});
const env=async fs=>{const {classify}=await import('../src/classifier.js');return fs.map(f=>({f,p:classify(f,cfg)}));};
test('deterministic residential heights, explicit dimensions and stable neighbor order',{skip:!THREE},async()=>{
 const {createBuildingPlanner}=await import('../src/building-layout.js');
 const f=rect('house',{building:'house'}),neighbors=Array.from({length:6},(_,i)=>rect('n'+i,{building:'house','building:levels':'2','roof:shape':'gabled'},20+i*15,20));
 const e=await env([f,...neighbors]),a=createBuildingPlanner(e,cfg).plan(f),b=createBuildingPlanner([...e].reverse(),cfg).plan(f);
 assert.ok(a.levels>=1&&a.levels<=2);assert.equal(a.heightM,b.heightM);assert.equal(a.roof,b.roof);
 const explicit=rect('explicit',{building:'house',height:'12','building:levels':'3','roof:shape':'hipped','roof:height':'3'});
 const p=createBuildingPlanner(await env([explicit]),cfg).plan(explicit);assert.equal(p.heightM,12);assert.equal(p.baseM,9);assert.equal(p.levels,3);
});
test('four roof shapes respect footprint holes and explicit total height',{skip:!THREE},async()=>{
 const {createBuildingPlanner}=await import('../src/building-layout.js'),{buildingMesh}=await import('../src/roof-builder.js'),{inPolygon}=await import('../src/geometry.js');
 for(const shape of ['flat','gabled','hipped','skillion']){
  const f=rect(shape,{building:'house',height:'10','roof:shape':shape,'roof:height':'3'},0,0,20,16);f.geometry.coordinates.push([[7,6],[7,10],[13,10],[13,6],[7,6]]);
  const p=createBuildingPlanner(await env([f]),cfg).plan(f),m=buildingMesh(p),pos=m.roof.getAttribute('position');let top=0;
  assert.ok(pos.count>0);
  for(let i=0;i<pos.count;i+=3){const q=[0,0];for(let j=i;j<i+3;j++){top=Math.max(top,pos.getY(j));q[0]+=pos.getX(j)/3;q[1]+=pos.getZ(j)/3;}assert.ok(inPolygon(q,f.geometry.coordinates));}
  assert.ok(Math.abs(top-10)<.0001,shape);m.roof.dispose();m.walls.dispose();
 }
});
test('villa details, church steeple and mapped tower use existing batched renderer and LOD',{skip:!THREE},async()=>{
 const {WorldRenderer}=await import('../src/world-renderer.js'),{createBuildingPlanner,facadeLayout}=await import('../src/building-layout.js');
 const villa=rect('villa',{building:'villa','building:levels':'2'},0,0,20,12),church=rect('church',{building:'church'},35,0,24,12),tower={id:'tower',tags:{man_made:'tower',height:'18'},geometry:{type:'Point',coordinates:[75,10]}},duplicate={...tower,id:'duplicate',geometry:{type:'Point',coordinates:[45,5]}};
 const fs=[villa,church,tower,duplicate],planner=createBuildingPlanner(await env(fs),cfg);const details=facadeLayout(planner.plan(villa));
 assert.ok(details.some(d=>d.material==='door'));assert.ok(details.some(d=>d.material==='trim'));assert.equal(planner.plan(duplicate),null);
 const scene=new THREE.Scene(),w=new WorldRenderer(scene,cfg,{frameId:'test'}),stats=w.setChunk({id:'c',version:1,frameId:'test',features:fs});
 assert.equal(stats.buildings,3);assert.equal(stats.buildingArchetypes.church,1);assert.equal(stats.buildingArchetypes.tower,1);assert.ok(stats.buildingDetails>0);
 const g=w.chunks.get('c').groups;w.update({spanM:100});assert.ok(g.buildingDetails.visible&&g.buildingDetails.children.length);w.update({spanM:1000});assert.equal(g.buildingDetails.visible,false);w.dispose();
});
