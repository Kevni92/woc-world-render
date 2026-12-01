import test from 'node:test';
import assert from 'node:assert/strict';
import {RenderQuality,normalizeQuality,initialProfile,frameDemand} from '../src/render-quality.js';
test('hardware selects initial auto profile; manual selection stays stable',()=>{
 assert.equal(initialProfile({mobile:true,hardwareConcurrency:16,deviceMemory:16}),'mobile');
 assert.equal(initialProfile({hardwareConcurrency:8,deviceMemory:8}),'high');assert.equal(normalizeQuality('old'),'auto');
 const q=new RenderQuality({mode:'high',hardware:{mobile:true},clock:()=>10000});
 for(let i=0;i<200;i++)assert.equal(q.sample(60,{active:true}),false);
 assert.equal(q.settings.shadowSize,2048);assert.equal(q.settings.dpr,1.5);
 assert.equal(q.setMode('mobile'),true);assert.equal(q.settings.shadowSize,0);assert.equal(q.settings.bloom,false);
});
test('auto lowers DPR under sustained active load, ignores idle and CPU work, recovers slowly',()=>{
 let now=0;const q=new RenderQuality({hardware:{hardwareConcurrency:8,deviceMemory:8},clock:()=>now});
 const samples=(n,ms,options)=>{for(let i=0;i<n;i++){now+=ms;q.sample(ms,options);}};
 samples(100,50,{active:false});samples(100,50,{active:true,cpuBusy:true});assert.equal(q.level,0);
 samples(40,55,{active:true});assert.equal(q.level,1);assert.equal(q.settings.dpr,1.4);
 samples(120,12,{active:true});assert.equal(q.level,1);
 now+=11000;samples(120,16.67,{active:true,submitMs:5});assert.equal(q.level,0);
});
test('static or hidden scenes do not request frames; work and real animations keep scheduler alive',()=>{
 assert.equal(frameDemand({}),false);for(const k of ['dirty','moving','working','animated']){assert.equal(frameDemand({[k]:true}),true);assert.equal(frameDemand({hidden:true,[k]:true}),false);}
});
