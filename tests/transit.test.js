import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {classify,validateConfig} from '../src/classifier.js';import {gaugeM,railVisible,renderTransit,railIndex} from '../src/transit-layout.js';
const cfg=validateConfig(JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url))));
const point={type:'Point',coordinates:[0,0]},line={type:'LineString',coordinates:[[0,0],[10,0]]};
test('transit tagging and precedence',()=>{for(const [tags,geometry,id] of [[{highway:'bus_stop',public_transport:'platform',bus:'yes'},point,'bus'],[{public_transport:'stop_position',bus:'yes'},point,'position'],[{railway:'station'},point,'station'],[{railway:'rail'},line,'track'],[{railway:'level_crossing'},point,'crossing'],[{railway:'platform'},line,'platform']])assert.equal(classify({tags,geometry},cfg)?.id,'transit.'+id);assert.notEqual(classify({tags:{railway:'disused'},geometry:line},cfg)?.id,'transit.track');});
test('track visibility and metric gauge',()=>{assert.equal(gaugeM({gauge:'1435'}),1.435);assert.equal(gaugeM({gauge:'1000'}),1);assert.equal(railVisible({tunnel:'yes'}),false);assert.equal(railVisible({bridge:'yes'}),true);assert.equal(railVisible({disused:'yes'}),false);});

test('rail sleepers omit only those on a nearby road and ignore remote roads',()=>{
 const track={f:{id:'track',tags:{railway:'rail'},geometry:{type:'LineString',coordinates:[[0,0],[20,0]]}},p:{family:'transit',id:'transit.track'}};
 const mk=(x,z)=>({f:{id:'road'+x+':'+z,tags:{highway:'residential'}},line:[[x,z-10],[x,z+10]],s:{widthM:4}});
 const run=roads=>{let sleepers=0;const batches=Object.fromEntries(['rail','railDetails','transitStops','transitStations'].map(k=>[k,{add:(name,g)=>{if(name==='transit.sleeper')sleepers++;g.dispose();}}]));const stats={transitTracks:0};renderTransit({known:[track],environment:[track],ownedIds:new Set(['track']),roads,batches,stats,put:()=>{},blocked:()=>false,rails:railIndex([track])});return sleepers;};
 const empty=run([]),near=run([mk(10,0)]);assert.ok(near<empty&&near>0);assert.equal(run([mk(10,0),...Array.from({length:100},(_,i)=>mk(100+i*10,100))]),near);
});
