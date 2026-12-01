import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {WorldRenderer} from '../src/world-renderer.js';
import {normalizeVisualSettings} from '../src/visual-settings.js';
const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url),'utf8'));
const ring=(x,z,X,Z)=>[[x,z],[X,z],[X,Z],[x,Z],[x,z]];
const f={id:'wood',tags:{natural:'wood',leaf_type:'mixed'},geometry:{type:'Polygon',coordinates:[ring(-256,-256,256,256),ring(-25,-25,25,25)]}};
test('woodland retains shared ground texture and switches bounded instanced LODs',()=>{
 const w=new WorldRenderer(new THREE.Scene(),cfg,{frameId:'forest'}),st=w.setChunk({version:1,id:'wood-chunk',frameId:'forest',features:[f]});
 const chunk=w.chunks.get('wood-chunk'),mat=w.materials['area.forest.mixed'],mesh=chunk.groups.terrain.children.find(m=>m.material===mat);
 assert.ok(mesh);assert.ok(mat.map.isDataTexture);assert.equal(mat.map,w.materials['area.forest.conifer'].map);assert.ok(mat.map.generateMipmaps);
 const pos=mesh.geometry.getAttribute('position'),uv=mesh.geometry.getAttribute('uv');assert.equal(pos.count,uv.count);
 for(let i=0;i<pos.count;i++)assert.ok(Math.abs(uv.getX(i)-pos.getX(i)/156)<1e-5);
 assert.equal(st.trees,0);assert.equal(chunk.groups.trees.children.length,0);assert.equal(chunk.groups.forest,undefined);
 assert.ok(chunk.groups.forestBillboards.children.length>0);assert.ok(chunk.groups.forestNear.children.length>0);
 for(const [spanM,billboards,near] of [[65,false,true],[200,true,false],[700,true,false],[4000,false,false],[10000,false,false]]){w.update({spanM});assert.equal(chunk.groups.forestBillboards.visible,billboards);assert.equal(chunk.groups.forestNear.visible,near);assert.equal(chunk.groups.trees.children.length,0);assert.ok(mesh.visible);assert.equal(mesh.geometry.getAttribute('uv'),uv);}
 w.setNight(false);assert.equal(mat.color.getHexString(),cfg.profiles['area.forest.mixed'].day.slice(1));w.dispose();
});
test('legacy saved forest LOD values migrate without losing other visual settings',()=>{
 const s=normalizeVisualSettings(cfg,{version:1,theme:{forestDetailSpanM:400,forestCrownSpanM:1500,forestClusterSpanM:4000,exposureNight:.8}});
 assert.equal(s.theme.exposureNight,.8);assert.equal(s.theme.forestDetailSpanM,undefined);
});
test('marker clusters retain visibility and screen size across zoom frames',()=>{
 const w=new WorldRenderer(new THREE.Scene(),cfg,{frameId:'forest'});
 const point=(id,x)=>({id,tags:{railway:'station',name:id},geometry:{type:'Point',coordinates:[x,0]}});
 w.setChunk({version:1,id:'stops',frameId:'forest',features:[point('a',0),point('b',1)]});
 const sprites=w.chunks.get('stops').groups.transitMarkers.children;
 w.update({spanM:200,seconds:1});assert.equal(sprites.filter(s=>s.visible).length,1);
 for(let i=1;i<=5;i++){w.update({spanM:200+i,seconds:1+i*.01});assert.equal(sprites.filter(s=>s.visible).length,1);const c=w.markerClusters[0];assert.equal(c.members.length,2);assert.ok(c.rep.sprite.scale.x>0);}
 w.setTransitFilter('off');w.update({spanM:210,seconds:1.06});assert.equal(sprites.filter(s=>s.visible).length,0);w.dispose();
});
