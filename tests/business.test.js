import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';import {readFileSync} from 'node:fs';import {businessType,layoutBusinesses} from '../src/business-layout.js';import {classify} from '../src/classifier.js';import {WorldRenderer} from '../src/world-renderer.js';
const cfg=JSON.parse(readFileSync(new URL('../render-config.json',import.meta.url)));
const point=(id,tags,q)=>({id,tags,geometry:{type:'Point',coordinates:q}});
const building={id:'way:10:area:0',tags:{building:'yes'},geometry:{type:'Polygon',coordinates:[[[0,0],[12,0],[12,10],[0,10],[0,0]]]}};
const bar=point('node:1:0',{amenity:'bar',name:'Test Bar'},[3,3]),shop=point('node:2:0',{shop:'clothes',name:'Test Shop'},[8,4]),fuel=point('node:3:0',{amenity:'fuel'},[40,40]);
test('business rules, building independence, multiple businesses and ownership',()=>{assert.equal(businessType({shop:'supermarket'}).id,'supermarket');assert.equal(businessType({amenity:'pub'}).id,'bar');assert.equal(businessType({shop:'vacant'}),null);assert.equal(businessType({shop:'car',disused:'yes'}),null);const f=[building,bar,shop,fuel],env=[{f:building,p:classify(building,cfg)}],ids=new Set([bar.id,shop.id,fuel.id]);const out=layoutBusinesses(f,env,[],ids);assert.equal(out.length,3);assert.equal(out.find(b=>b.id===bar.id).buildingId,building.id);assert.equal(out.find(b=>b.id===fuel.id).sign,null);assert.notDeepEqual(out[0].sign.position,out[1].sign.position);assert.deepEqual(layoutBusinesses(f,env,[],new Set([bar.id])),out.filter(b=>b.id===bar.id));});
test('renderer business API, LOD, picking and disposal',()=>{const scene=new THREE.Scene(),r=new WorldRenderer(scene,cfg,{frameId:'test'});r.setChunk({version:1,id:'a',frameId:'test',features:[building,bar,shop,fuel]});assert.equal(r.getBusinesses().length,3);const stats=r.getStats().details[0];assert.equal(stats.businessSigns,2);r.update({spanM:400});const cam=new THREE.OrthographicCamera(-50,50,50,-50,.1,500);cam.position.set(40,100,40);cam.up.set(0,0,-1);cam.lookAt(40,0,40);cam.updateMatrixWorld();const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(0,0),cam);assert.equal(r.pickBusiness(ray)?.type,'gas_station');r.setBusinessFilter('bar');assert.equal(r.pickBusiness(ray),null);r.setBusinessFilter(null);cam.position.set(6,100,5);cam.lookAt(6,0,5);cam.updateMatrixWorld();ray.setFromCamera(new THREE.Vector2(0,0),cam);assert.equal(r.pickMapMarker(ray)?.count,2);r.setBusinessFilter('bar');assert.equal(r.pickBusiness(ray)?.buildingId,building.id);r.update({spanM:2000});assert.ok(r.getMapMarkers().some(m=>m.members.some(x=>x.type==='bar')));r.setBusinessFilter(null);r.removeChunk('a');assert.equal(r.getBusinesses().length,0);r.dispose();assert.equal(scene.children.length,0);});

test('roof tint follows category and filter; hover fades in/out only on actual roof batches',()=>{
 const scene=new THREE.Scene(),r=new WorldRenderer(scene,cfg,{frameId:'test'});
 const normal={...building,id:'normal',geometry:{type:'Polygon',coordinates:[[[20,0],[32,0],[32,10],[20,10],[20,0]]]}};
 r.setChunk({version:1,id:'a',frameId:'test',features:[building,normal]});
 // A business in a separate chunk must update the already loaded roof.
 r.setChunk({version:1,id:'b',frameId:'test',features:[bar,shop,fuel],context:[building]});
 const g=r.chunks.get('a').groups.structures,roof=g.children.find(m=>m.geometry.getAttribute('wocRoofTint')),wall=g.children.find(m=>!m.geometry.getAttribute('wocRoofTint'));
 const range=id=>roof.userData.featureRanges.find(x=>x.id===id);
 const values=(key,id=building.id)=>{const a=roof.geometry.getAttribute(key),start=range(id).start*a.itemSize;return [...a.array.slice(start,start+a.itemSize)];};
 const same=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-5));
 const glow=()=>values('wocRoofGlow').reduce((n,v)=>n+v,0);
 assert.ok(wall);assert.equal(wall.geometry.getAttribute('wocRoofGlow'),undefined);
 const barColor=r.businessAssets.bar.outline.color,shopColor=r.businessAssets.clothing_store.outline.color;
 same(values('wocRoofTint'),[(barColor.r+shopColor.r)/2,(barColor.g+shopColor.g)/2,(barColor.b+shopColor.b)/2,cfg.theme.businessRoofTint]);
 same(values('wocRoofTint',normal.id),[0,0,0,0]);
 r.setBusinessFilter('bar');same(values('wocRoofTint'),[barColor.r,barColor.g,barColor.b,cfg.theme.businessRoofTint]);
 r.update({spanM:200,seconds:0});r.setBusinessHover(bar.id);assert.equal(glow(),0);
 r.update({spanM:200,seconds:.07});const first=glow();assert.ok(first>0);
 r.update({spanM:200,seconds:.25});const peak=glow();assert.ok(peak>first);
 r.setBusinessHover(null);assert.equal(glow(),peak);
 r.update({spanM:200,seconds:.34});assert.ok(glow()>0&&glow()<peak);
 r.update({spanM:200,seconds:2});assert.equal(glow(),0);
 r.setBusinessFilter('gas_station');same(values('wocRoofTint'),[0,0,0,0]);
 r.setBusinessFilter('bar');r.setNight(false);const day=r.businessAssets.bar.outline.color;same(values('wocRoofTint'),[day.r,day.g,day.b,cfg.theme.businessRoofTint]);
 r.setTransitFilter('bus');same(values('wocRoofTint'),[0,0,0,0]);
 r.setTransitFilter(null);r.setVisualSettings({version:1,theme:{businessRoofTint:.2}});assert.ok(Math.abs(values('wocRoofTint')[3]-.2)<1e-5);
 // Validate shader hooks against the actual Three.js standard shader chunks.
 const shader={vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};roof.material.onBeforeCompile(shader);
 assert.match(shader.vertexShader,/vWocRoofTint = wocRoofTint/);assert.match(shader.fragmentShader,/totalEmissiveRadiance \+= vWocRoofGlow/);
 r.removeChunk('b');same(values('wocRoofTint'),[0,0,0,0]);r.dispose();assert.equal(scene.children.length,0);
});

test('no business footprint outline geometry remains',async()=>{const {WorldRenderer}=await import('../src/world-renderer.js');const scene=new THREE.Scene(),r=new WorldRenderer(scene,cfg,{frameId:'test'});const chunk={version:1,id:'outline-regression',frameId:'test',features:[{id:'shop',tags:{building:'retail',shop:'supermarket'},geometry:{type:'Polygon',coordinates:[[[0,0],[20,0],[20,20],[0,20],[0,0]]]}}]};r.setChunk(chunk);const entries=r.chunks.get(chunk.id).businessEntries;assert.ok(entries.length>0);assert.ok(entries.every(e=>e.outline===null));r.dispose();});
