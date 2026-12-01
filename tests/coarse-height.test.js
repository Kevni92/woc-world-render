import test from 'node:test';
import assert from 'node:assert/strict';
import {coarseCell,coarseHeightSampler} from '../src/coarse-height.js';
const t={id:'t_0_0',ix:0,iz:0,grid:[0,20,40,60],north:[0,100,20],south:[40,50,60],west:[0,30,40],east:[20,40,60]},data={cellsPerTile:2,stride:2,stepM:50,referenceM:0,tiles:[t]};
test('coarse sampler uses exact fan triangles and preserves original edge samples',()=>{const h=coarseHeightSampler(data);assert.equal(h(50,0),10);assert.equal(h(25,0),5);assert.equal(h(100,50),4);assert.equal(h(50,50),3);for(const tri of coarseCell(data,t,0,0)){const x=tri.reduce((n,p)=>n+p[0],0)*50/3,z=tri.reduce((n,p)=>n+p[1],0)*50/3,y=tri.reduce((n,p)=>n+p[2],0)/30;assert.ok(Math.abs(h(x,z)-y)<1e-8);assert.ok(Math.abs(h(x,z,2)-2*y)<1e-8);}});
