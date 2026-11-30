import test from 'node:test';import assert from 'node:assert/strict';
import {gardenIndex,gardenPlants,parkingPaint,playgroundLayout,fitsPolygon,nearPolygon,areaHeight} from '../src/yard-layout.js';
const ring=(x,z,X,Z)=>[[x,z],[X,z],[X,Z],[x,Z],[x,z]];
const area=(id,profile,rings)=>({f:{id,geometry:{type:'Polygon',coordinates:rings}},p:{id:profile,family:'area'}});
test('residential vegetation is deterministic and avoids mapped uses, holes and blocked corridors',()=>{
 const r=[ring(0,0,150,150),ring(60,60,90,90)],parking=[ring(0,0,45,150)],other=[ring(100,0,150,100)];
 const index=gardenIndex([area('r','area.residential',r),area('p','area.parking',parking),area('p2','area.playground',other)]);
 const blocked=(q,d)=>Math.abs(q[0]-75)<6+d;
 const first=gardenPlants('r',r,19,index,blocked);assert.ok(first.length>5);
 assert.deepEqual(first,gardenPlants('r',r,19,index,blocked));
 for(const p of first){assert.ok(fitsPolygon(p.p,r));assert.ok(!nearPolygon(p.p,parking,1));assert.ok(!nearPolygon(p.p,other,1));assert.ok(!blocked(p.p,1));}
});
test('overlapping residential areas use stable ownership',()=>{const r=[ring(0,0,100,100)],idx=gardenIndex([area('a','area.residential',r),area('b','area.residential',r)]);assert.ok(gardenPlants('a',r,19,idx,()=>false).length);assert.equal(gardenPlants('b',r,19,idx,()=>false).length,0);});
test('parking paint respects mapped stall footprints and does not guess rows if mapped stalls exist',()=>{
 const single=[ring(0,0,2.7,5)],lot=[ring(0,0,35,17)],blocked=()=>false;
 assert.equal(parkingPaint(single,true,blocked).length,1);assert.equal(parkingPaint(single,true,()=>true).length,0);
 assert.ok(parkingPaint(lot,false,blocked).length>3);assert.equal(parkingPaint(lot,false,blocked,true).length,0);
 for(const path of parkingPaint(lot,false,blocked))for(const p of path)assert.ok(fitsPolygon(p,lot));
});
test('play equipment stays in the mapped playground and avoids excluded obstacles',()=>{const r=[ring(0,0,20,15)],blocked=(q,r)=>q[0]<4+r;const p=playgroundLayout('play',r,blocked);assert.ok(p.length>=2);for(const item of p){assert.ok(fitsPolygon(item.p,r,item.radius));assert.ok(!blocked(item.p,item.radius));}assert.equal(playgroundLayout('tiny',[ring(0,0,2,2)],()=>false).length,0);assert.ok(areaHeight('area.parking')>areaHeight('area.residential'));});
