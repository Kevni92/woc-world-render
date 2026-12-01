import test from 'node:test';
import assert from 'node:assert/strict';
import {viewportPlan,satisfiesQuality} from '../src/viewport-priority.js';
const mk=(id,b,range)=>({id,featureBounds:b,featureCount:2,detailCells:[{id:'d_'+id,featureBounds:b,featureCount:2,terrainRangeM:range,heightAllowanceM:45}]});
test('local terrain range and screen center determine priority; offscreen siblings only coarse',()=>{const a=mk('a',[0,0,10,10],[100,110]),b=mk('b',[10,0,20,10],[300,310]),c=mk('c',[20,0,30,10],[100,110]);const p=viewportPlan({chunks:[c,b,a]},{quality:'full',scale:1,intersects:(bounds,lo,hi)=>lo<200&&bounds[0]<25,centerDistance:b=>b[0],expandParents:ranked=>[b,...ranked]});assert.deepEqual(p.selection.map(x=>[x.meta.id,x.quality,x.visible]),[['a','full',true],['c','full',true],['b','coarse',false]]);assert.equal(p.visibleCells,2);assert.equal(p.visibleFeaturesEstimate,4);assert.ok(satisfiesQuality('full','coarse'));assert.ok(!satisfiesQuality('coarse','full'));});
