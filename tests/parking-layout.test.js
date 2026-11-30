import test from 'node:test';import assert from 'node:assert/strict';
import {parkingLayout} from '../src/parking-layout.js';
import {prepareRoadNetwork,buildRoadSurfaces,intersect,polygonArea} from '../src/road-network.js';
import {roadLevels} from '../src/road-layout.js';
const road=(id,line,widthM=6,walk=1.5,tags={highway:'residential'})=>{const f={id,tags},p={id:tags.highway==='service'?'road.service':'road.local'},s={widthM,leftM:walk,rightM:walk,surface:'asphalt'};return {f,p,s,line,levels:roadLevels(tags,s)};};
const ring=(x,z,X,Z)=>[[x,z],[X,z],[X,Z],[x,Z],[x,z]];
const setup=input=>{const network=prepareRoadNetwork(input),s=buildRoadSurfaces(network,()=>true);return {network,...s}};
const area=(a,b)=>polygonArea(intersect(a,b));
test('large mapped parking_space at the Norderstrasse splits into standard bays beside a parking aisle, not oversized outlines',()=>{
 // Simplified metric geometry of OSM ways 219659476/219659475, © OpenStreetMap contributors, ODbL.
 const r=[ring(-13,-5.85,13,5.85)],a=road('aisle',[[-16,0],[16,0]],4.5,0,{highway:'service',service:'parking_aisle'}),{network,masks}=setup([a]);const p=parkingLayout(r,{amenity:'parking_space'},network,masks);
 assert.ok(p.connected);assert.ok(p.stalls.length>=6,p.stalls.length);for(const s of p.stalls){assert.ok(Math.abs(polygonArea(s.polygon)-15)<.001);assert.ok(area(s.polygon,masks(network.roads[0]).outer)<.00001);}
});
test('wide mapped parking lot generates perpendicular bays along the actual aisle; all geometry avoids roads and obstacles',()=>{
 const r=[ring(-20,-10,20,10)],a=road('aisle',[[-25,0],[25,0]],5,0,{highway:'service',service:'parking_aisle'}),obstacle=[[ring(5,3,15,10)]],{network,masks}=setup([a]);const p=parkingLayout(r,{amenity:'parking'},network,masks,obstacle);
 assert.ok(p.stalls.length>8);assert.ok(p.stalls.some(s=>Math.abs(polygonArea(s.polygon)-12.5)<.001));assert.ok(area(p.surface,masks(network.roads[0]).outer)<.00001);for(const s of p.stalls){assert.ok(area(s.polygon,p.surface)>=polygonArea(s.polygon)-.003);assert.ok(area(s.polygon,obstacle[0])<.00001);}
});
test('unmapped short driveway visually joins a parking lot to a street and preserves the sidewalk',()=>{
 const r=[ring(-15,8,15,30)],{network,masks}=setup([road('road',[[-40,0],[40,0]],6,2)]);const p=parkingLayout(r,{amenity:'parking'},network,masks);
 assert.ok(p.connected);assert.ok(p.connector.length);assert.ok(p.stalls.length,p.stalls.length);assert.ok(area(p.connector,masks(network.roads[0]).outer)<.00001);assert.ok(area(p.surface,masks(network.roads[0]).outer)<.00001);
 const no=parkingLayout([ring(-15,20,15,40)],{amenity:'parking'},network,masks);assert.equal(no.connected,false);assert.equal(no.stalls.length,0);
 const blocked=parkingLayout(r,{amenity:'parking'},network,masks,[[ring(-20,5,20,8)]]);assert.equal(blocked.connected,false);
});
test('individual mapped parking stalls retain mapped geometry; aggregate lot does not duplicate mapped stalls',()=>{
 const {network,masks}=setup([road('road',[[-40,0],[40,0]])]);const space=[ring(0,6,2.7,11)],lot=[ring(-10,6,15,25)];const p=parkingLayout(space,{amenity:'parking_space'},network,masks);assert.equal(p.stalls.length,1);const l=parkingLayout(lot,{amenity:'parking'},network,masks,[],[[space[0]]]);assert.equal(l.stalls.length,0);assert.ok(area(l.surface,[space])<.00001);
});
