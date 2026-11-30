import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
let THREE;try{THREE=await import('three');}catch(e){if(e.code!=='ERR_MODULE_NOT_FOUND'||process.env.WOC_REQUIRE_THREE==='1')throw e;}
const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url),'utf8'));
const ring=(x,z,X,Z)=>[[x,z],[X,z],[X,Z],[x,Z],[x,z]];
const f={id:'wood',tags:{natural:'wood',leaf_type:'mixed'},geometry:{type:'Polygon',coordinates:[ring(-256,-256,256,256),ring(-25,-25,25,25)]}};
test('forest candidates are stable, irregular, respect holes, ownership and exclusion', {skip:!THREE},async()=>{
 const {forestCells,forestTrees,forestLod}=await import('../src/forest-layout.js');
 const cells=forestCells([{f,p:{id:'area.forest.mixed',...cfg.profiles['area.forest.mixed']}}],128),opts={profiles:cfg.profiles,allowed:q=>Math.abs(q[0]-65)>8};
 const all=[...cells.values()].flatMap(c=>forestTrees(c,opts));
 assert.ok(all.length>2500);assert.deepEqual(all,[...cells.values()].flatMap(c=>forestTrees(c,opts)));
 assert.equal(new Set(all.map(t=>t.q.join(','))).size,all.length);
 assert.ok(all.every(t=>!(Math.abs(t.q[0])<25&&Math.abs(t.q[1])<25)&&Math.abs(t.q[0]-65)>8));
 assert.ok(new Set(all.map(t=>t.height)).size>100);assert.ok(new Set(all.map(t=>t.id)).size===2);
 assert.ok([...cells.values()].flatMap(c=>forestTrees(c,{...opts,lod:2})).length<all.length/4);
 assert.deepEqual([200,700,2000,5000].map(s=>forestLod(s,cfg.theme)),[0,1,2,3]);
});
test('forest renderer lazily batches shared geometry and unloads on far zoom', {skip:!THREE},async()=>{
 const {WorldRenderer}=await import('../src/world-renderer.js');
 const w=new WorldRenderer(new THREE.Scene(),cfg,{frameId:'forest'});
 w.setChunk({version:1,id:'wood-chunk',frameId:'forest',features:[f]});
 const chunk=w.chunks.get('wood-chunk');assert.equal(chunk.stats.forestActiveCells,0);
 w.update({spanM:200,focus:[0,0]});assert.ok(chunk.stats.forestInstances>0);assert.ok(chunk.stats.forestActiveCells<=6);
 assert.ok(chunk.groups.forest.children.flatMap(g=>g.children).every(m=>m.isInstancedMesh&&m.userData.sharedForestGeometry));
 w.update({spanM:700,focus:[0,0]});assert.ok(chunk.groups.forest.children.flatMap(g=>g.children).every(m=>!m.castShadow));
 w.update({spanM:5000,focus:[0,0]});assert.equal(chunk.stats.forestInstances,0);assert.equal(chunk.groups.forest.children.length,0);w.dispose();
});
