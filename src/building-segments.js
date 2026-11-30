// Conservative wing decomposition. Cuts occur at concave corners, not on a regular grid.
// The original footprint/feature ID remains authoritative.
import clipping from 'polygon-clipping';
import {footprintAxes,footprintArea} from './building-layout.js';
const eps=1e-5;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
const signed=r=>r.slice(1).reduce((s,b,i)=>s+r[i][0]*b[1]-b[0]*r[i][1],0)/2;
const bbox=r=>[Math.min(...r.map(p=>p[0])),Math.min(...r.map(p=>p[1])),Math.max(...r.map(p=>p[0])),Math.max(...r.map(p=>p[1]))];
const rect=(x,z,X,Z)=>[[[x,z],[X,z],[X,Z],[x,Z],[x,z]]];
const compact=r=>{const [x,z,X,Z]=bbox(r[0]);return footprintArea(r)/Math.max(eps,(X-x)*(Z-z));};
const valid=r=>{const [x,z,X,Z]=bbox(r[0]);return footprintArea(r)>=18&&Math.min(X-x,Z-z)>=2.8;};
const order=(a,b)=>{const A=bbox(a[0]),B=bbox(b[0]);return A[0]-B[0]||A[1]-B[1]||A[2]-B[2]||A[3]-B[3];};
function bestSplit(rings){
 const outer=rings[0],sign=Math.sign(signed(outer)),[x,z,X,Z]=bbox(outer),total=footprintArea(rings),base=compact(rings);
 if(total<75||base>.91)return null;
 const cuts=[];
 for(let i=0;i<outer.length-1;i++){
  const a=outer[(i+outer.length-2)%(outer.length-1)],b=outer[i],c=outer[(i+1)%(outer.length-1)];
  if(cross(a,b,c)*sign<-.03){cuts.push([0,b[0]],[1,b[1]]);}
 }
 let best=null;
 for(const [axis,k] of cuts.sort((a,b)=>a[0]-b[0]||a[1]-b[1])){
  if(axis===0&&(k-x<2.8||X-k<2.8)||axis===1&&(k-z<2.8||Z-k<2.8))continue;
  const boxes=axis===0?[rect(x-1,z-1,k,Z+1),rect(k,z-1,X+1,Z+1)]:[rect(x-1,z-1,X+1,k),rect(x-1,k,X+1,Z+1)];
  let pieces;try{pieces=boxes.flatMap(b=>clipping.intersection(rings,b));}catch{continue;}
  if(pieces.length<2||pieces.length>4||pieces.some(p=>!valid(p)))continue;
  const sum=pieces.reduce((s,p)=>s+footprintArea(p),0);
  if(Math.abs(sum-total)>Math.max(.01,total*1e-6))continue;
  const gain=pieces.reduce((s,p)=>s+footprintArea(p)*compact(p),0)/total-base-.012*(pieces.length-1);
  if(gain>.025&&(!best||gain>best.gain+eps))best={gain,pieces:pieces.sort(order)};
 }
 return best;
}
export function splitBuildingWings(rings,{maxSegments=10}={}){
 if(rings[0].length>160||footprintArea(rings)<75)return [rings];
 const {dir,n}=footprintAxes(rings),origin=rings[0][0];
 const local=rings.map(r=>r.map(q=>{const p=[q[0]-origin[0],q[1]-origin[1]];return [dot(p,dir),dot(p,n)];}));
 const global=r=>r.map(ring=>ring.map(([u,v])=>[origin[0]+dir[0]*u+n[0]*v,origin[1]+dir[1]*u+n[1]*v]));
 let pieces=[local];
 while(pieces.length<maxSegments){
  let best=null,index=-1;
  for(let i=0;i<pieces.length;i++){const split=bestSplit(pieces[i]);if(split&&pieces.length+split.pieces.length-1<=maxSegments&&(!best||split.gain>best.gain+eps)){best=split;index=i;}}
  if(!best)break;pieces.splice(index,1,...best.pieces);
 }
 return pieces.length===1?[rings]:pieces.sort(order).map(global);
}
export function roofSegmentPlans(plan){
 if(['church','tower','outbuilding'].includes(plan.kind)||plan.roof==='flat')return [plan];
 const pieces=splitBuildingWings(plan.rings);
 if(pieces.length===1){
  const area=footprintArea(plan.rings),boxArea=plan.axes.length*plan.axes.width;
  if(!plan.explicitRoof&&area>160&&area/Math.max(1,boxArea)<.65)return [{...plan,roof:'flat',baseM:plan.heightM,roofHeightM:0}];
  return [plan];
 }
 const axes=pieces.map(r=>footprintAxes(r,plan.roofTags??{})),widths=axes.map(a=>Math.min(a.width,a.length)),max=Math.max(...widths);
 return pieces.map((rings,i)=>{const rise=plan.roofHeightM*Math.max(.35,widths[i]/Math.max(1,max));return {...plan,rings,axes:axes[i],roofHeightM:rise,heightM:plan.baseM+rise,seed:plan.seed+':wing:'+i};});
}
