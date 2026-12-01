// Regular facade windows use the existing wall triangles. Complex cases
// retain geometry; no windows are projected onto roofs, foundations or shared walls.
import * as THREE from 'three';
import {facadeEdges} from './building-layout.js';
import {rand} from './geometry.js';
const allowed=new Set(['house','apartments','commercial','industrial','warehouse','fire_station','police','doctor','hospital','gym']);
export const FACADE_ATTRIBUTES=['wocFacadeCoord','wocFacadeShape','wocFacadeExtra'];
// Returns descriptors only when every eligible exterior edge can be mapped to
// existing single-segment wall geometry. The compiler and detail compiler use
// exactly the same predicate, so fallback never loses or duplicates windows.
export function planShaderFacade(mesh,roads=[],skipGround=false,{annotate=false}={}){
 const plan=mesh.facadePlan,g=mesh.walls;
 if(!g||!allowed.has(plan.kind)||mesh.segments.length!==1||plan.rings.length!==1||plan.rings[0].length>33||plan.baseM<1.8)return false;
 const edges=facadeEdges(plan,roads),front=[...edges].sort((a,b)=>a.score-b.score||b.len-a.len||a.i-b.i)[0];
 if(!edges.length)return false;
 const floors=Math.max(1,Math.min(30,plan.levels,Math.floor(plan.baseM/1.8))),floorH=plan.baseM/floors,random=k=>rand(plan.seed+':'+k),simple=['industrial','warehouse','fire_station'].includes(plan.kind);
 const descriptors=edges.map(edge=>{
  const slots=Math.min(36,Math.max(1,Math.floor((edge.len-.6)/(simple?5:3.1)))),spacing=edge.len/(slots+1),ww=Math.min(spacing*.68,simple?1.8:1.35),wh=Math.min(floorH*.52,1.2),isFront=edge===front;
  const groundMode=skipGround?1:isFront&&simple&&Math.min(spacing*.82,3.8)>1.3?1:isFront?2:0;
  let lo=0,hi=0;
  if(isFront&&['house','apartments'].includes(plan.kind)&&spacing>1.8)for(let j=0;j<slots;j++)if(random('balcony:'+j)<(plan.kind==='apartments'?.32:.13)){if(j<18)lo+=2**j;else hi+=2**(j-18);}
  return {...edge,slots,spacing,coord:[slots,floorH],shape:[ww/(2*spacing),wh/2,floors,groundMode],extra:[lo,hi,Math.floor(random('shader-edge:'+edge.i)*65521),.25]};
 });
 const pos=g.getAttribute('position');
 if(g.index||pos.count%3)return false;
 const matched=new Set(),mapped=[];
 const onEdge=(e,i)=>{const x=pos.getX(i)-e.a[0],z=pos.getZ(i)-e.a[1],u=x*e.d[0]+z*e.d[1];return Math.abs(x*e.d[1]-z*e.d[0])<.015&&u>=-.015&&u<=e.len+.015;};
 for(let i=0;i<pos.count;i+=3){const edge=descriptors.find(e=>onEdge(e,i)&&onEdge(e,i+1)&&onEdge(e,i+2));if(edge){matched.add(edge.i);if(annotate)mapped.push([i,edge]);}}
 if(matched.size!==descriptors.length)return false;
 if(annotate){
  const coord=new Float32Array(pos.count*4),shape=new Float32Array(pos.count*4),extra=new Float32Array(pos.count*4);
  for(const [i,e] of mapped)for(let j=i;j<i+3;j++){const x=pos.getX(j)-e.a[0],z=pos.getZ(j)-e.a[1];coord.set([(x*e.d[0]+z*e.d[1])/e.spacing,pos.getY(j),...e.coord],j*4);shape.set(e.shape,j*4);extra.set(e.extra,j*4);}
  for(const [name,array] of [[FACADE_ATTRIBUTES[0],coord],[FACADE_ATTRIBUTES[1],shape],[FACADE_ATTRIBUTES[2],extra]])g.setAttribute(name,new THREE.BufferAttribute(array,4));
 }
 return true;
}
export function facadeWindowUniforms(){
 return {wocWindowsEnabled:{value:0},wocWindowColor:{value:new THREE.Color()},wocLitWindowColor:{value:new THREE.Color()},wocWindowGlow:{value:new THREE.Color()},wocWindowEmission:{value:0}};
}
// Uses the same slot sizes/ground exclusions and balcony heights as facadeLayout.
// A deterministic per-slot shader hash replaces the CPU lit-window draw list.
export function installFacadeWindowShader(material,uniforms){
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute vec4 wocFacadeCoord;\nattribute vec4 wocFacadeShape;\nattribute vec4 wocFacadeExtra;\nvarying vec4 vWocFacadeCoord;\nvarying vec4 vWocFacadeShape;\nvarying vec4 vWocFacadeExtra;')
   .replace('#include <begin_vertex>','#include <begin_vertex>\nvWocFacadeCoord=wocFacadeCoord;\nvWocFacadeShape=wocFacadeShape;\nvWocFacadeExtra=wocFacadeExtra;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
uniform float wocWindowsEnabled;
uniform vec3 wocWindowColor;
uniform vec3 wocLitWindowColor;
uniform vec3 wocWindowGlow;
uniform float wocWindowEmission;
varying vec4 vWocFacadeCoord;
varying vec4 vWocFacadeShape;
varying vec4 vWocFacadeExtra;
float wocFacadeHash(float slot,float floorNo,float seed){
 float n=mod(slot*157.0+floorNo*313.0+seed,65521.0);n=mod(n*173.0+71.0,65521.0);return mod(n*199.0+113.0,65521.0)/65521.0;
}
vec3 wocFacadeMask(){
 vec4 c=vWocFacadeCoord,s=vWocFacadeShape,e=vWocFacadeExtra;
 float floorH=max(c.w,0.001),slot=floor(c.x+0.5),floorNo=floor(c.y/floorH);
 // Derivatives before the nonuniform window mask; keep subpixel edges stable.
 vec2 aa=max(fwidth(c.xy),vec2(0.0001));
 if(wocWindowsEnabled<0.5||c.z<0.5||slot<1.0||slot>c.z||floorNo<0.0||floorNo>=s.z)return vec3(0.0);
 if(floorNo<0.5&&(s.w>0.5&&s.w<1.5||s.w>1.5&&abs(slot-(floor(c.z*0.5)+1.0))<0.5))return vec3(0.0);
 float j=slot-1.0,bits=j<18.0?e.x:e.y;
 float balcony=mod(floor(bits/exp2(mod(j,18.0))),2.0);
 float h=s.y,center=floorH*0.6;
 if(floorNo>0.5&&balcony>0.5){h=min(floorH*0.75,2.0)*0.5;center=h+0.12;}
 vec2 d=abs(vec2(c.x-slot,c.y-floorNo*floorH-center));
 vec2 size=vec2(s.x,h);
 vec2 outer=1.0-smoothstep(size-aa*0.5,size+aa*0.5,d);
 vec2 inset=max(size*0.84,vec2(0.0));
 vec2 inner=1.0-smoothstep(inset-aa*0.5,inset+aa*0.5,d);
 float lit=1.0-step(e.w,wocFacadeHash(slot,floorNo,e.z));
 return vec3(outer.x*outer.y,inner.x*inner.y,lit);
}
`).replace('#include <color_fragment>',`#include <color_fragment>
vec3 wocWindowMask=wocFacadeMask();
vec3 wocGlass=mix(wocWindowColor,wocLitWindowColor,wocWindowMask.z);
#ifdef USE_COLOR
wocGlass*=vColor.rgb;
#endif
diffuseColor.rgb=mix(diffuseColor.rgb,wocGlass*0.55,wocWindowMask.x);
diffuseColor.rgb=mix(diffuseColor.rgb,wocGlass,wocWindowMask.y);
`).replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
totalEmissiveRadiance+=wocWindowGlow*wocWindowEmission*wocWindowMask.y*wocWindowMask.z;
`);
 };
 material.customProgramCacheKey=()=> 'woc-facade-window-v1';
}
