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

test('coarser forest LOD reduces instance density and hysteresis avoids boundary churn', {skip:!THREE},async()=>{
 const {forestCells,forestTrees,forestLod}=await import('../src/forest-layout.js');
 const owned=[{f,p:{id:'area.forest.mixed',...cfg.profiles['area.forest.mixed']}}],opts={profiles:cfg.profiles};
 const n=lod=>[...forestCells(owned,128*(lod===0?1:lod===1?2:4)).values()].reduce((sum,c)=>sum+forestTrees(c,{...opts,lod}).length,0);
 const near=n(0),mid=n(1),far=n(2);assert.ok(mid<near*.4);assert.ok(far<mid*.4);
 assert.equal(forestLod(410,cfg.theme,0),0);assert.equal(forestLod(390,cfg.theme,1),1);assert.equal(forestLod(440,cfg.theme,0),1);
});
test('global forest budget and marker refresh avoid work on stationary frames', {skip:!THREE},async()=>{
 const {WorldRenderer}=await import('../src/world-renderer.js');
 const w=new WorldRenderer(new THREE.Scene(),cfg,{frameId:'forest'});let refreshes=0;const original=w.refreshBusinesses.bind(w);w.refreshBusinesses=()=>{refreshes++;return original();};
 w.setChunk({version:1,id:'wood-chunk',frameId:'forest',features:[f]},{deferRefresh:true});assert.equal(refreshes,0);
 w.update({spanM:200,focus:[0,0],seconds:1});const stat=w.getStats().details[0];assert.ok(stat.forestActiveCells<=3);assert.equal(refreshes,1);
 w.update({spanM:200,focus:[0,0],seconds:2});assert.equal(refreshes,1);w.dispose();
});

test('expired time budget still guarantees progress for one forest cell', {skip:!THREE},async()=>{
 const {WorldRenderer}=await import('../src/world-renderer.js');const w=new WorldRenderer(new THREE.Scene(),cfg,{frameId:'forest'});
 w.setChunk({version:1,id:'wood-chunk',frameId:'forest',features:[f]});
 const forest=w.chunks.get('wood-chunk').forest,budget={remaining:3,deadline:-1};
 forest.update(200,[0,0],1,cfg.theme,null,budget);assert.equal(budget.remaining,2);assert.ok(forest.stats.forestInstances>0);w.dispose();
});

test('prepared forest polygon matches exact point in polygon including holes and negative coordinates', {skip:!THREE},async()=>{
 const {prepareForestPolygon}=await import('../src/forest-layout.js'),{inPolygon}=await import('../src/geometry.js');
 const circle=(r,n)=>Array.from({length:n+1},(_,i)=>[Math.cos(i/n*Math.PI*2)*r,Math.sin(i/n*Math.PI*2)*r]);
 const rings=[circle(250,160),circle(80,80)],contains=prepareForestPolygon(rings);
 for(let x=-270;x<=270;x+=9)for(let z=-270;z<=270;z+=11)assert.equal(contains([x,z]),inPolygon([x,z],rings));
});
