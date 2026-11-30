import * as THREE from 'three';
import {forestCells,forestTrees,forestLod} from './forest-layout.js';

// Shared immutable meshes; WorldRenderer owns their lifetime, not individual chunks.
export function forestAssets(){
 return {trunk:new THREE.CylinderGeometry(.65,1,1,5),leaf:new THREE.IcosahedronGeometry(1,1),needle:new THREE.ConeGeometry(1,2,7),simpleLeaf:new THREE.IcosahedronGeometry(1,0),simpleNeedle:new THREE.ConeGeometry(1,2,5)};
}
export function installForestTexture(material,uniform){
 material.onBeforeCompile=shader=>{
  shader.uniforms.wocForestMix=uniform;
  shader.vertexShader='varying vec2 wocForestXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwocForestXZ=position.xz;');
  shader.fragmentShader='varying vec2 wocForestXZ; uniform float wocForestMix;\nfloat wocForestHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
  if(wocForestMix>0.001){
  vec2 fc=wocForestXZ/13.0; vec2 fi=floor(fc); vec2 ff=fract(fc);
  float fd=2.0; float ft=0.0;
  for(int x=-1;x<=1;x++){for(int y=-1;y<=1;y++){vec2 g=vec2(float(x),float(y));vec2 j=vec2(wocForestHash(fi+g),wocForestHash(fi+g+19.3));float d=length(g+j-ff);if(d<fd){fd=d;ft=wocForestHash(fi+g+37.1);}}}
  float detail=1.0-smoothstep(0.35,1.1,max(length(dFdx(fc)),length(dFdy(fc))));
  float shade=mix(.78,1.14,(1.0-smoothstep(.15,.83,fd))*.68+ft*.32);
  diffuseColor.rgb*=mix(1.0,shade,wocForestMix*detail);
  }
  `);
 };
 material.customProgramCacheKey=()=> 'woc-forest-texture-v1';
}
function batch(group,geometry,material,trees,part,lod,terrain){
 if(!trees.length||!material)return;
 const mesh=new THREE.InstancedMesh(geometry,material,trees.length),dummy=new THREE.Object3D(),color=new THREE.Color(),elev=terrain?new Float32Array(trees.length*2):null;
 trees.forEach((t,i)=>{
  const trunk=part==='trunk',needle=t.id==='tree.conifer',h=t.height;
  const y=trunk?h*.29:lod===2?h*.65:h*.72;
  const raw=terrain?.height(...t.q,1)??0;
  dummy.position.set(t.q[0],y+raw*(terrain?.scale??0),t.q[1]);
  if(trunk)dummy.scale.set(h*.022,h*.58,h*.022);
  else dummy.scale.set(t.radius,lod===2?h*.27:h*(needle?.39:.35),t.radius*t.aspect);
  dummy.rotation.set(0,t.angle,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
  if(!trunk){color.setRGB(t.tint,t.tint,t.tint*.97);mesh.setColorAt(i,color);}
  if(elev){elev[i*2]=y;elev[i*2+1]=raw;}
 });
 mesh.userData.sharedForestGeometry=true;if(elev)mesh.userData.terrainElevation=elev;
 mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
 mesh.castShadow=lod===0;mesh.receiveShadow=lod===0;mesh.computeBoundingSphere();group.add(mesh);
}
function release(group){for(const m of group.children)m.dispose();group.removeFromParent();group.clear();}
export class ForestRenderer{
 constructor(group,owned,config,materials,assets,terrain,allowed,stats){
  this.group=group;this.cells=forestCells(owned,config.forestGeometry?.cellSizeM??128);this.spacing=config.forestGeometry?.spacingM??7;
  this.profiles=config.profiles;this.materials=materials;this.assets=assets;this.terrain=terrain;this.allowed=allowed;this.stats=stats;this.active=new Map();this.lod=-1;
  stats.forestCells=this.cells.size;stats.forestActiveCells=0;stats.forestInstances=0;stats.forestBatches=0;
 }
 update(span,focus,aspect,theme,frustum){
  const lod=forestLod(span,theme);if(lod!==this.lod){for(const a of this.active.values())release(a.group);this.active.clear();this.lod=lod;}
  this.group.visible=lod<3;
  const desired=[];const box=new THREE.Box3(),low=Math.min(0,this.terrain?.min??0)-5,high=Math.max(0,this.terrain?.max??0)+40;
  if(lod<3)for(const cell of this.cells.values()){
   const d=Math.hypot(cell.x+cell.size/2-focus[0],cell.z+cell.size/2-focus[1]);
   if(frustum){box.min.set(cell.x-24,low,cell.z-24);box.max.set(cell.x+cell.size+24,high,cell.z+cell.size+24);if(!frustum.intersectsBox(box))continue;}
   else if(d>span*Math.max(1,aspect)*1.25+cell.size)continue;
   desired.push({cell,d});
  }
  const keys=new Set(desired.map(a=>a.cell.key));
  for(const [key,a] of this.active)if(!keys.has(key)){release(a.group);this.active.delete(key);}
  desired.sort((a,b)=>a.d-b.d||a.cell.key.localeCompare(b.cell.key));
  // Bound work per update. Empty cells are cached until they leave the view.
  let budget=6;
  for(const {cell} of desired){if(this.active.has(cell.key))continue;if(budget--<=0)break;
   const trees=forestTrees(cell,{spacing:this.spacing,profiles:this.profiles,allowed:this.allowed,lod});
   const group=new THREE.Group();group.name='forest:'+cell.key;this.group.add(group);
   if(lod===0)batch(group,this.assets.trunk,this.materials.trunk,trees,'trunk',lod,this.terrain);
   for(const id of ['tree.broadleaf','tree.conifer']){
    const needle=id==='tree.conifer',geometry=lod===0?(needle?this.assets.needle:this.assets.leaf):(needle?this.assets.simpleNeedle:this.assets.simpleLeaf);
    batch(group,geometry,this.materials[id],trees.filter(t=>t.id===id),'crown',lod,this.terrain);
   }
   this.active.set(cell.key,{group,count:trees.length});
  }
  this.stats.forestActiveCells=this.active.size;
  this.stats.forestInstances=[...this.active.values()].reduce((n,a)=>n+a.count,0);
  this.stats.forestBatches=[...this.active.values()].reduce((n,a)=>n+a.group.children.length,0);
 }
}
