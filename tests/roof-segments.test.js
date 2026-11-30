import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {splitBuildingWings,roofSegmentPlans} from '../src/building-segments.js';import {footprintArea,footprintAxes,createBuildingPlanner} from '../src/building-layout.js';import {buildingMesh} from '../src/roof-builder.js';import {inPolygon} from '../src/geometry.js';import {classify} from '../src/classifier.js';
const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url)));
const fixture=JSON.parse(readFileSync(new URL('./fixtures/eckernfoerde-roof-100002246.json',import.meta.url)));
const shapes=[[[0,0],[24,0],[24,8],[8,8],[8,24],[0,24],[0,0]],[[0,0],[30,0],[30,8],[19,8],[19,24],[11,24],[11,8],[0,8],[0,0]],[[0,0],[30,0],[30,25],[22,25],[22,8],[8,8],[8,25],[0,25],[0,0]]];
test('L/T/U and real OSM complex split deterministically and preserve area',()=>{
 for(const r of [...shapes,fixture.geometry.coordinates[0]]){
  const parts=splitBuildingWings([r]);assert.ok(parts.length>1);assert.deepEqual(parts,splitBuildingWings([r]));assert.ok(Math.abs(parts.reduce((s,p)=>s+footprintArea(p),0)-footprintArea([r]))<.03);
  const f={...fixture,geometry:{type:'Polygon',coordinates:[r]}},plan=createBuildingPlanner([{f,p:classify(f,cfg)}],cfg).plan(f),mesh=buildingMesh(plan),pos=mesh.roof.getAttribute('position');
  assert.ok(mesh.segments.length>1);assert.ok(mesh.segments.every(s=>s.roof==='gabled'&&s.baseM===plan.baseM));
  let top=0;for(let i=0;i<pos.count;i+=3){const q=[0,0];for(let j=i;j<i+3;j++){q[0]+=pos.getX(j)/3;q[1]+=pos.getZ(j)/3;top=Math.max(top,pos.getY(j));}assert.ok(inPolygon(q,[r]));}
  assert.ok(Math.abs(top-plan.heightM)<1e-4);mesh.roof.dispose();mesh.walls.dispose();
 }
});
test('simple rectangles remain intact and courtyard holes survive',()=>{
 const r=[[0,0],[20,0],[20,16],[0,16],[0,0]],h=[[5,5],[5,11],[15,11],[15,5],[5,5]];
 assert.equal(splitBuildingWings([r]).length,1);const parts=splitBuildingWings([r,h]);assert.ok(Math.abs(parts.reduce((s,p)=>s+footprintArea(p),0)-footprintArea([r,h]))<.01);
});
