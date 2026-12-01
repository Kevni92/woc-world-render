import * as THREE from 'three';

// Per-feature attributes on the existing roof batches: no overlay geometry or per-building draw calls.
export function installBusinessRoofShader(material){
 material.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 wocRoofTint;\nattribute vec3 wocRoofGlow;\nvarying vec4 vWocRoofTint;\nvarying vec3 vWocRoofGlow;')
   .replace('#include <color_vertex>','#include <color_vertex>\nvWocRoofTint = wocRoofTint;\nvWocRoofGlow = wocRoofGlow;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec4 vWocRoofTint;\nvarying vec3 vWocRoofGlow;')
   .replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vWocRoofTint.rgb, vWocRoofTint.a);')
   .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\ntotalEmissiveRadiance += vWocRoofGlow;');
 };
 material.customProgramCacheKey=()=> 'woc-business-roof-v1';
}
const zeros=[0,0,0,0];
const close=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<1e-5);
const limited=(v,min,max)=>Math.max(min,Math.min(max,v));
function fillRange(attribute,start,end,values){
 const a=attribute.array,n=attribute.itemSize;
 for(let i=start*n;i<end*n;i+=n)for(let k=0;k<n;k++)a[i+k]=values[k];
 attribute.addUpdateRange(start*n,(end-start)*n);attribute.needsUpdate=true;
}
export class BusinessRoofEffects{
 constructor(){this.ranges=new Map();this.chunkIds=new Map();this.tints=new Map();this.glows=new Map();this.targets=new Map();this.lastTime=null;this.fadeIn=.22;this.fadeOut=.32;}
 attach(id,group,roofMaterials){
  const ids=new Set();
  for(const mesh of group.children){
   if(!roofMaterials.has(mesh.material))continue;
   const g=mesh.geometry,count=g.getAttribute('position').count;
   const tint=(g.getAttribute('wocRoofTint')??new THREE.BufferAttribute(new Float32Array(count*4),4)).setUsage(THREE.DynamicDrawUsage);
   const glow=(g.getAttribute('wocRoofGlow')??new THREE.BufferAttribute(new Float32Array(count*3),3)).setUsage(THREE.DynamicDrawUsage);
   g.setAttribute('wocRoofTint',tint);g.setAttribute('wocRoofGlow',glow);
   for(const range of mesh.userData.featureRanges??[]){
    if(!range.id)continue;ids.add(range.id);
    const list=this.ranges.get(range.id)??[];list.push({start:range.start,end:range.end,tint,glow});this.ranges.set(range.id,list);
   }
  }
  this.chunkIds.set(id,ids);
 }
 detach(id){
  for(const feature of this.chunkIds.get(id)??[]){this.ranges.delete(feature);this.tints.delete(feature);this.glows.delete(feature);this.targets.delete(feature);}
  this.chunkIds.delete(id);
 }
 write(id,key,values){for(const r of this.ranges.get(id)??[])fillRange(r[key],r.start,r.end,values);}
 sync(entries,theme,filter,hover,enabled,assets){
  this.fadeIn=limited((theme.businessRoofFadeInMs??220)/1000,.05,2);
  this.fadeOut=limited((theme.businessRoofFadeOutMs??320)/1000,.05,2);
  const byBuilding=new Map(),targets=new Map(),amount=limited(theme.businessRoofTint??.13,0,.4),strength=limited(theme.businessRoofGlow??.8,0,2);
  if(enabled)for(const e of entries){
   const b=e.business,id=b.buildingId,c=assets[b.type]?.outline.color;
   if(!id||!c||!this.ranges.has(id)||(filter&&b.type!==filter))continue;
   const colors=byBuilding.get(id)??new Map();colors.set(b.type,c);byBuilding.set(id,colors);
   if(b.id===hover){
    // HDR emission retains the category hue and is bright enough for the existing bloom pass.
    // Normalize luminance conservatively; the ordinary diffuse tint stays independent.
    const lum=.2126*c.r+.7152*c.g+.0722*c.b,scale=strength/Math.max(.35,lum);
    targets.set(id,[c.r*scale,c.g*scale,c.b*scale]);
   }
  }
  const next=new Map();
  for(const [id,colors] of byBuilding){
   const c=new THREE.Color(0,0,0);for(const type of [...colors.keys()].sort())c.add(colors.get(type));c.multiplyScalar(1/colors.size);
   next.set(id,[c.r,c.g,c.b,amount]);
  }
  for(const id of new Set([...this.tints.keys(),...next.keys()])){
   const a=this.tints.get(id)??zeros,b=next.get(id)??zeros;if(!close(a,b))this.write(id,'tint',b);
  }
  this.tints=next;this.targets=targets;
 }
 isAnimating(){for(const id of new Set([...this.glows.keys(),...this.targets.keys()]))if(!close(this.glows.get(id)??[0,0,0],this.targets.get(id)??[0,0,0]))return true;return false;}
 tick(seconds){
  if(!Number.isFinite(seconds))seconds=globalThis.performance.now()/1000;
  const dt=this.lastTime===null?0:Math.max(0,seconds-this.lastTime);this.lastTime=seconds;if(!dt)return;
  for(const id of new Set([...this.glows.keys(),...this.targets.keys()])){
   const a=this.glows.get(id)??[0,0,0],target=this.targets.get(id)??[0,0,0],factor=1-Math.exp(-3*dt/(this.targets.has(id)?this.fadeIn:this.fadeOut));
   let next=a.map((v,i)=>v+(target[i]-v)*factor);
   if(next.every((v,i)=>Math.abs(v-target[i])<.001))next=target;
   if(!close(a,next))this.write(id,'glow',next);
   if(next.every(v=>v===0))this.glows.delete(id);else this.glows.set(id,next);
  }
 }
}
