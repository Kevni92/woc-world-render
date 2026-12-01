import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compileChunk,validateCompiledChunk} from '../src/geometry-compiler.js';
import {pathSurface} from '../src/classifier.js';
import {visibleWater} from '../src/water-layout.js';
const config=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url)));
const line=(id,tags,coordinates)=>({id,tags,geometry:{type:'LineString',coordinates}});
test('explicit path surfaces outrank urban context and buried streams stay hidden',()=>{
 assert.equal(pathSurface({highway:'footway',surface:'ground'},true),'trail');assert.equal(pathSurface({highway:'path',surface:'asphalt'},false),'asphalt');assert.equal(pathSurface({highway:'footway',footway:'sidewalk'},true),'paving_stones');assert.equal(pathSurface({highway:'track',tracktype:'grade3'}),'track');assert.equal(visibleWater({tunnel:'culvert'}),false);assert.equal(visibleWater({layer:'-1'}),false);
});
test('ground water crosses below roads, path styles and draped light pool compile',()=>{
 const features=[line('road',{highway:'residential',lit:'yes'},[[-70,0],[70,0]]),line('water',{waterway:'stream'},[[0,-30],[0,30]]),line('buried',{waterway:'stream',tunnel:'culvert'},[[30,-30],[30,30]]),line('trail',{highway:'path',surface:'ground'},[[-50,20],[50,20]])];
 const p=compileChunk({version:1,id:'visual',frameId:'test',features},config);validateCompiledChunk(p);
 assert.ok(p.groups.markings.length);assert.ok(p.groups.minorStreet.some(e=>e.material==='road.walk_trail'));assert.ok(p.groups.pools.every(e=>e.kind==='mesh'&&e.geometry.attributes.uv));assert.ok(p.groups.pools.length>0);
});

import {forestPositions} from '../src/forest-visuals.js';
import {inPolygon} from '../src/geometry.js';
const ring=(x,z,X,Z)=>[[x,z],[X,z],[X,Z],[x,Z],[x,z]];
test('forest positions are deterministic, capped and exclude polygon holes and obstacles',()=>{
 const rings=[ring(0,0,150,150),ring(30,30,70,70)],f={id:'woods'},p={id:'area.forest.mixed'},a=new Map(),b=new Map(),blocked=q=>q[0]<15;
 forestPositions(f,p,rings,a,blocked,config);forestPositions(f,p,rings,b,blocked,config);assert.deepEqual(a,b);assert.ok(a.size>0&&a.size<=config.forestGeometry.maxTreesPerChunk);
 for(const v of a.values())assert.ok(inPolygon(v.q,rings)&&!blocked(v.q));
});
