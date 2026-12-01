import test from 'node:test';
import assert from 'node:assert/strict';
import {lodQuality} from '../src/geometry-lod.js';
test('quality thresholds and hysteresis prevent oscillation',()=>{assert.equal(lodQuality(620),'coarse');assert.equal(lodQuality(300),'medium');assert.equal(lodQuality(100),'full');assert.equal(lodQuality(450,{previous:'coarse'}),'coarse');assert.equal(lodQuality(390,{previous:'coarse'}),'medium');assert.equal(lodQuality(550,{previous:'medium'}),'medium');assert.equal(lodQuality(130,{previous:'medium'}),'medium');assert.equal(lodQuality(110,{previous:'medium'}),'full');});

test('parent overview threshold has independent hysteresis',async()=>{const {overviewLod}=await import('../src/geometry-lod.js');assert.equal(overviewLod(1600),false);assert.equal(overviewLod(1900),true);assert.equal(overviewLod(1400,{previous:true}),true);assert.equal(overviewLod(1100,{previous:true}),false);});
