import * as THREE from 'three';
import {forestCells,forestTrees,forestLod} from './forest-layout.js';

// Shared immutable meshes; WorldRenderer owns their lifetime, not individual chunks.
export function forestAssets(){
 return {trunk:new THREE.CylinderGeometry(.65,1,1,5),leaf:new THREE.IcosahedronGeometry(1,1),needle:new THREE.ConeGeometry(1,2,7),simpleLeaf:new THREE.IcosahedronGeometry(1,0),simpleNeedle:new THREE.ConeGeometry(1,2,5)};
}
// Tileable mipmapped canopy texture: one texture lookup instead of a per-fragment
// 3x3 Voronoi search and dozens of trigonometric hash evaluations.
export function canopyTexture(){
 const n=128,period=12,data=new Uint8Array(n*n*4),rnd=(x,z,k)=>{let h=Math.imul(x+period*(z+1)+k*151,0x45d9f3b);h=Math.imul(h^(h>>>16),0x45d9f3b);return ((h^(h>>>16))>>>0)/4294967296;};
 const mod=v=>(v%period+period)%period;
 for(let z=0;z<n;z++)for(let x=0;x<n;x++){
  const u=x/n*period,v=z/n*period,ix=Math.floor(u),iz=Math.floor(v);let best=9,tint=0;
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
   const a=ix+dx,b=iz+dz,wx=mod(a),wz=mod(b),d=(a+rnd(wx,wz,1)-u)**2+(b+rnd(wx,wz,2)-v)**2;
   if(d<best){best=d;tint=rnd(wx,wz,3);}
  }
  const shade=.68+.24*Math.max(0,1-Math.sqrt(best))+.08*tint,k=(z*n+x)*4;
  data[k]=data[k+1]=data[k+2]=Math.round(shade*255);data[k+3]=255;
 }
 const t=new THREE.DataTexture(data,n,n);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true;return t;
}
export function installForestTexture(material,uniform,texture){
 material.onBeforeCompile=shader=>{
  shader.uniforms.wocForestMix=uniform;shader.uniforms.wocForestMap={value:texture};
  shader.vertexShader='varying vec2 wocForestXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwocForestXZ=position.xz;');
  shader.fragmentShader='varying vec2 wocForestXZ; uniform float wocForestMix; uniform sampler2D wocForestMap;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
  if(wocForestMix>0.001)diffuseColor.rgb*=mix(1.0,texture2D(wocForestMap,wocForestXZ/156.0).r*1.17,wocForestMix);
  `);
 };
 material.customProgramCacheKey=()=> 'woc-forest-texture-v2';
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
 mesh.castShadow=false;mesh.receiveShadow=false;mesh.computeBoundingSphere();group.add(mesh);
}
function release(group){for(const m of group.children)m.dispose();group.removeFromParent();group.clear();}
export class ForestRenderer{
 constructor(group,owned,config,materials,assets,terrain,allowed,stats){
  this.group=group;this.owned=owned.filter(a=>a.p.id.startsWith('area.forest.')&&a.p.treeSpacingM>0);this.cellSize=config.forestGeometry?.cellSizeM??128;
  this.cells=forestCells(this.owned,this.cellSize);this.cellSets=new Map([[0,this.cells]]);this.spacing=config.forestGeometry?.spacingM??7;
  this.profiles=config.profiles;this.materials=materials;this.assets=assets;this.terrain=terrain;this.allowed=allowed;this.stats=stats;this.active=new Map();this.lod=-1;this.viewKey=null;this.desired=[];
  stats.forestCells=this.cells.size;stats.forestActiveCells=0;stats.forestInstances=0;stats.forestBatches=0;
 }
 update(span,focus,aspect,theme,frustum,budget={remaining:3,deadline:Infinity}){
  if(!this.owned.length)return;
  const lod=forestLod(span,theme,this.lod);if(lod!==this.lod){for(const a of this.active.values())release(a.group);this.active.clear();this.lod=lod;this.viewKey=null;}
  this.group.visible=lod<3;
  if(lod===3){this.desired=[];this.stats.forestActiveCells=this.stats.forestInstances=this.stats.forestBatches=0;return;}
  if(!this.cellSets.has(lod))this.cellSets.set(lod,forestCells(this.owned,this.cellSize*(lod===1?2:4)));
  const cells=this.cellSets.get(lod),key=[lod,span,...focus,aspect,this.terrain?.scale,...(frustum?.planes.flatMap(p=>[p.normal.x,p.normal.y,p.normal.z,p.constant])??[])].join(',');
  if(key!==this.viewKey){
   this.viewKey=key;const desired=[],box=new THREE.Box3(),low=Math.min(0,this.terrain?.min??0)-5,high=Math.max(0,this.terrain?.max??0)+40;
   for(const cell of cells.values()){
    const d=Math.hypot(cell.x+cell.size/2-focus[0],cell.z+cell.size/2-focus[1]);
    // Guard band prevents churn at the view boundary while Three.js culls actual batches.
    if(frustum){box.min.set(cell.x-64,low,cell.z-64);box.max.set(cell.x+cell.size+64,high,cell.z+cell.size+64);if(!frustum.intersectsBox(box))continue;}
    else if(d>span*Math.max(1,aspect)*1.25+cell.size)continue;
    desired.push({cell,d});
   }
   const keys=new Set(desired.map(a=>a.cell.key));
   for(const [k,a] of [...this.active]){a.group.visible=keys.has(k);if(a.group.visible){this.active.delete(k);this.active.set(k,a);}} 
   // Retain a bounded set of recently used offscreen meshes, not an unlimited world cache.
   let inactive=[...this.active].filter(([k])=>!keys.has(k));while(inactive.length>8){const [k,a]=inactive.shift();release(a.group);this.active.delete(k);}
   this.desired=desired.sort((a,b)=>a.d-b.d||a.cell.key.localeCompare(b.cell.key));
  }
  for(const {cell} of this.desired){if(this.active.has(cell.key))continue;if(budget.remaining<=0||budget.started&&performance.now()>=budget.deadline)break;budget.remaining--;budget.started=true;
   const trees=forestTrees(cell,{spacing:this.spacing,profiles:this.profiles,allowed:this.allowed,lod});
   const group=new THREE.Group();group.name='forest:'+cell.key;this.group.add(group);
   if(lod===0)batch(group,this.assets.trunk,this.materials.trunk,trees,'trunk',lod,this.terrain);
   for(const id of ['tree.broadleaf','tree.conifer']){
    const needle=id==='tree.conifer',geometry=lod===0?(needle?this.assets.needle:this.assets.leaf):(needle?this.assets.simpleNeedle:this.assets.simpleLeaf);
    batch(group,geometry,this.materials[id],trees.filter(t=>t.id===id),'crown',lod,this.terrain);
   }
   this.active.set(cell.key,{group,count:trees.length});
  }
  let count=0,instances=0,batches=0;for(const a of this.active.values())if(a.group.visible){count++;instances+=a.count;batches+=a.group.children.length;}
  this.stats.forestActiveCells=count;this.stats.forestInstances=instances;this.stats.forestBatches=batches;
 }
}
