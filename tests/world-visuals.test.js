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
 assert.ok(p.groups.markings.length);assert.ok(p.groups.minorStreet.some(e=>e.material==='walkTrail'));assert.ok(p.groups.pools.every(e=>e.kind==='mesh'&&e.geometry.attributes.uv));assert.ok(p.groups.pools.length>0);
});
