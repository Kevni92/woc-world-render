import test from 'node:test';
import assert from 'node:assert/strict';
import {ParentCoverage,validateHierarchy} from '../src/parent-coverage.js';
const chunks=[-1,0,1,2].map(x=>({id:'c_'+x+'_0',cellBounds:[500*x,0,500*(x+1),500]}));
const p=(size,x,children)=>({id:`p_${size}_${x}_0`,cellBounds:[size*x,0,size*(x+1),size],children});
const index={chunkSizeM:500,chunks,lodHierarchy:{version:1,baseSizeM:500,levels:[{sizeM:1000,parents:[p(1000,-1,['c_-1_0']),p(1000,0,['c_0_0','c_1_0']),p(1000,1,['c_2_0'])]},{sizeM:2000,parents:[p(2000,-1,['c_-1_0']),p(2000,0,['c_0_0','c_1_0','c_2_0'])]}]}};
test('parent selection is complete and bounded; no partial replacement',()=>{const h=new ParentCoverage(index);assert.deepEqual(h.select([chunks[1],chunks[3]],2).map(c=>c.id),['c_0_0','c_1_0']);assert.deepEqual([...h.plan(new Set(['c_0_0']),false).covered],[]);const complete=h.plan(new Set(['c_0_0','c_1_0']),false);assert.deepEqual([...complete.covered],['c_0_0','c_1_0']);assert.ok(!complete.parents.includes('p_1000_0_0'));assert.equal(h.plan(new Set(chunks.map(c=>c.id)),true).covered.size,0);assert.equal(h.plan(new Set(),true).parents.length,2);});
test('parent manifests reject incomplete and duplicate child ownership',()=>{const broken=structuredClone(index);broken.lodHierarchy.levels[0].parents[1].children.pop();assert.throws(()=>validateHierarchy(broken),/Incomplete/);const h=new ParentCoverage(index);assert.throws(()=>h.validateFeatures([{id:'long-road',ownerChunkId:'unknown'}]),/Invalid overview owner/);});
