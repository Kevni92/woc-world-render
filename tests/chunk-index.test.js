import test from 'node:test';
import assert from 'node:assert/strict';
import {validateChunkIndex,queryChunkIndex} from '../src/chunk-index.js';
import {percentiles} from '../src/performance-metrics.js';
const chunk={id:'c_-1_0',cellBounds:[-500,0,0,500],featureBounds:[-500,0,1200,5],bounds:[-500,0,1200,5],featureCount:1,contextCount:0,sizeBytes:100};
const index={version:1,manifestVersion:2,chunkSizeM:500,frameId:'f',bounds:[-1000,-1000,2000,2000],chunks:[chunk]};
test('index uses real bounds rather than nominal cell',()=>{assert.equal(validateChunkIndex(index,500),index);assert.deepEqual(queryChunkIndex(index,[1100,0,1200,10]),[chunk]);assert.deepEqual(queryChunkIndex(index,[1300,0,1400,10]),[]);assert.throws(()=>validateChunkIndex(index,2000));assert.throws(()=>validateChunkIndex({...index,chunks:[chunk,chunk]}));assert.throws(()=>validateChunkIndex({...index,manifestVersion:1}));});
test('nearest rank percentiles',()=>assert.deepEqual(percentiles([5,1,3,2,4]),{count:5,p50:3,p95:5,max:5,sum:15}));
