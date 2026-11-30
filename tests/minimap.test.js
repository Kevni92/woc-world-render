import test from 'node:test';import assert from 'node:assert/strict';
import {fitMinimap} from '../src/minimap.js';
test('minimap preserves metric proportions and north-up orientation',()=>{const fit=fitMinimap([100,-50,500,150],220,160,10);assert.equal(fit.scale,.5);assert.deepEqual(fit.toPixel([100,-50]),[10,30]);assert.deepEqual(fit.toPixel([500,150]),[210,130]);assert.deepEqual(fit.toWorld(fit.toPixel([260,70])),[260,70]);});
test('minimap clamps navigation into world bounds and rejects invalid dimensions',()=>{const fit=fitMinimap([-10,-20,10,20],100,100);assert.deepEqual(fit.toWorld([-500,1000]),[-10,20]);assert.throws(()=>fitMinimap([0,0,0,1],100,100),/Invalid/);});
