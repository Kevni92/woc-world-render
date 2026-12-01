import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classify,validateConfig} from '../src/classifier.js';
import {compileChunk} from '../src/geometry-compiler.js';
import {createBuildingPlanner,facadeLayout} from '../src/building-layout.js';
import {buildingMesh} from '../src/roof-builder.js';
const config=validateConfig(JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url))));
const rect=(id,tags,x=0,z=0,w=40,h=25)=>({id,tags,geometry:{type:'Polygon',coordinates:[[[x,z],[x+w,z],[x+w,z+h],[x,z+h],[x,z]]]}});
test('new mapped categories and building precedence',()=>{for(const [tags,id] of [[{leisure:'pitch',sport:'soccer'},'area.soccer'],[{leisure:'swimming_pool'},'water.pool'],[{amenity:'school'},'area.school'],[{building:'school',amenity:'school'},'building.education'],[{historic:'castle'},'area.castle_site'],[{building:'castle',ruins:'yes'},'building.castle_ruin'],[{landuse:'cemetery'},'area.cemetery'],[{tourism:'camp_site'},'area.camp'],[{man_made:'wastewater_plant'},'area.sewage'],[{amenity:'marketplace'},'area.market']])assert.equal(classify(rect('x',tags),config).id,id);});
test('castle ruins have no facade windows or filled roof, churches retain tall steeple',()=>{const fs=[rect('ruin',{building:'castle',ruins:'yes'}),rect('church',{building:'church','roof:shape':'gabled'},50)];const planner=createBuildingPlanner(fs.map(f=>({f,p:classify(f,config)})),config);const ruin=planner.plan(fs[0]);assert.equal(ruin.kind,'castle_ruin');assert.equal(facadeLayout(ruin).length,0);const rm=buildingMesh(ruin);assert.equal(rm.segments.length,0);rm.walls.dispose();rm.roof.dispose();const c=planner.plan(fs[1]),m=buildingMesh(c);assert.ok(m.facadePlan.baseM<c.heightM*.6);m.roof.dispose();m.walls.dispose();});
test('sports and landscape details are batched and farmland has UVs',()=>{const features=[rect('pitch',{leisure:'pitch',sport:'soccer'},0,0,90,55),rect('cemetery',{landuse:'cemetery'},120),rect('vines',{landuse:'vineyard'},200),rect('pool',{leisure:'swimming_pool'},280),{id:'fountain',tags:{amenity:'fountain'},geometry:{type:'Point',coordinates:[350,20]}}];const chunk={version:1,id:'test',frameId:'test',features};const p=compileChunk(chunk,config);assert.ok(p.groups.yardDetails.some(e=>e.material==='mark'));assert.ok(p.groups.yardDetails.some(e=>e.material==='prop.sport_goal'));assert.ok(p.groups.yardDetails.some(e=>e.material==='prop.fountain'));assert.ok(p.groups.terrain.some(e=>e.material==='area.vineyard'));});

test('swimming pools use the water palette and a narrow constructed rim, not a natural shore',()=>{const f=rect('pool',{leisure:'swimming_pool'});const p=classify(f,config);assert.equal(p.family,'water');assert.equal(p.id,'water.pool');const result=compileChunk({version:1,id:'pool',frameId:'test',features:[f]},config);assert.ok(result.groups.terrain.some(e=>e.material==='water.pool'));assert.ok(result.groups.terrain.some(e=>e.material==='prop.stone'));assert.ok(!result.groups.terrain.some(e=>e.material==='coastOuter'));});

test('landmark props and sports decorations only compile at full LOD',()=>{
 const features=[
  {id:'fountain',tags:{amenity:'fountain'},geometry:{type:'Point',coordinates:[0,0]}},
  {id:'statue',tags:{tourism:'artwork',artwork_type:'statue'},geometry:{type:'Point',coordinates:[12,0]}},
  {id:'wall',tags:{historic:'citywalls'},geometry:{type:'LineString',coordinates:[[24,0],[32,0]]}},
  rect('pitch',{leisure:'pitch',sport:'soccer'},50,0,90,55),
  rect('pool',{leisure:'swimming_pool'},160,0,40,25),
  rect('cemetery',{landuse:'cemetery'},220,0,40,25)
 ];
 const chunk={version:1,id:'landmark-lod',frameId:'test',features};
 for(const quality of ['coarse','medium']){
  const p=compileChunk(chunk,config,{quality});
  assert.equal(p.groups.yardDetails.length,0,quality);
  for(const material of ['area.soccer','water.pool','area.cemetery'])assert.ok(p.groups.terrain.some(e=>e.material===material),quality+' '+material);
 }
 const full=compileChunk(chunk,config,{quality:'full'});
 for(const material of ['prop.fountain','prop.statue','prop.historic_wall','prop.sport_goal'])assert.ok(full.groups.yardDetails.some(e=>e.material===material),material);
});
