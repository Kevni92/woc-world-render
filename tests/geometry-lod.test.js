import test from 'node:test';
import assert from 'node:assert/strict';
import {lodQuality,overviewLod} from '../src/geometry-lod.js';
test('fixed world-meter boundaries independent of resolution and previous quality',()=>{for(const viewportHeight of [300,600,1080,1800])for(const previous of ['coarse','medium','full']){const options={settings:{overviewSpanM:1000,coarseSpanM:1000,fullSpanM:300},viewportHeight,previous};assert.equal(lodQuality(1215,options),'coarse');assert.equal(lodQuality(1000,options),'medium');assert.equal(lodQuality(301,options),'medium');assert.equal(lodQuality(300,options),'full');assert.equal(overviewLod(1001,options),true);assert.equal(overviewLod(1000,options),false);}});
