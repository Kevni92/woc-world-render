// Compact, reusable PV arrays. These are visual approximations, not measured installations.
import * as THREE from 'three';
import {intersect,polygonArea,inside} from './road-network.js';
import {segmentDistance,triangles} from './geometry.js';

const GAP=.065, ROW_GAP=.72, EDGE=.5, TILT=12*Math.PI/180;
const templates=new Map();
const vec=(x,y,z)=>new THREE.Vector3(x,y,z);
const at=(q,x,z,u,v)=>[q[0]+x.x*u+z.x*v,q[1]+x.z*u+z.z*v];
const ringFor=(q,x,z,w,l,margin=0)=>{
 const a=w/2+margin,b=l/2+margin;
 const ring=[[-a,-b],[a,-b],[a,b],[-a,b]].map(([u,v])=>at(q,x,z,u,v));return [...ring,ring[0]];
};
const distanceToRing=(q,ring)=>Math.min(...ring.slice(1).map((b,i)=>segmentDistance(q,ring[i],b)));
export function overlapsSolarArray(q,radius,ring){
 return inside(q,[[ring]])||distanceToRing(q,ring)<radius;
}
function groupOverlap(ring,occupied){
 for(const o of occupied){
  if(o.ring){if(polygonArea(intersect([ring],[o.ring]))>1e-5)return true;}
  else if(overlapsSolarArray(o.q,o.radius,ring))return true;
 }
 return false;
}
function basis(dir,normal){
 const x=vec(dir[0],-(normal.x*dir[0]+normal.z*dir[1])/normal.y,dir[1]).normalize();
 return {x,y:normal.clone(),z:x.clone().cross(normal).normalize()};
}
function shape(cols,rows,landscape,tilted){
 const w=landscape?1.75:1.10,l=landscape?1.10:1.75,step=l+(tilted?ROW_GAP:GAP);
 return {cols,rows,landscape,tilted,w,l,step,width:cols*w+(cols-1)*GAP,length:rows*l+(rows-1)*(tilted?ROW_GAP:GAP),count:cols*rows};
}
// A cached local-space template has two triangles per visible module, plus
// two low-poly end supports per tilted row. No individual box meshes or mounting draw call.
function template(s){
 const key=[s.cols,s.rows,s.landscape,s.tilted].join(':');
 if(templates.has(key))return templates.get(key);
 const v=[],quad=(a,b,c,d)=>v.push(...a,...b,...c,...a,...c,...d);
 for(let row=0;row<s.rows;row++){
  const center=-s.length/2+s.l/2+row*s.step,half=s.l/2*(s.tilted?Math.cos(TILT):1),z0=center-half,z1=center+half;
  const y0=s.tilted?.105:.065,y1=y0+(s.tilted?s.l*Math.sin(TILT):0);
  for(let col=0;col<s.cols;col++){
   const x0=-s.width/2+col*(s.w+GAP),x1=x0+s.w;
   quad([x0,y0,z0],[x0,y1,z1],[x1,y1,z1],[x1,y0,z0]);
  }
  if(s.tilted){
   // A narrow support at each end of the row, on the same material/batch.
   for(const side of [-1,1]){
    const x=side*s.width/2, a=[x,.015,z0],b=[x,.015,z1],c=[x,y1,z1],d=[x,y0,z0];
    if(side<0)quad(a,b,c,d);else quad(d,c,b,a);
   }
  }
 }
 const g=triangles(v);
 // Cache CPU buffers only; no shared GPU resource or disposal dependency.
 const data={position:g.getAttribute('position').array,normal:g.getAttribute('normal').array};
 g.dispose();templates.set(key,data);return data;
}
export function solarArrayGeometry(group){
 const s=group.shape,t=template(s),g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.BufferAttribute(t.position.slice(),3));
 g.setAttribute('normal',new THREE.BufferAttribute(t.normal.slice(),3));
 const m=new THREE.Matrix4().makeBasis(group.x,group.y,group.z);
 m.setPosition(group.q[0],group.height,group.q[1]);return g.applyMatrix4(m);
}
export function solarTemplateCount(){return templates.size;}
function shapes(limit,industrial,preferLandscape,tilted){
 const out=[];
 for(const landscape of [preferLandscape,!preferLandscape])for(let rows=1;rows<=(industrial?4:3);rows++)for(let cols=2;cols<=(industrial?8:6);cols++){
  const s=shape(cols,rows,landscape,tilted);if(s.count<=limit)out.push(s);
 }
 // More modules, then compact rectangular groups, then seeded orientation.
 const score=s=>s.count*10-Math.abs(s.cols-s.rows)*.4+(s.landscape===preferLandscape?.2:0);
 return out.sort((a,b)=>score(b)-score(a));
}
// Bound the search independently of roof size. All final groups must fit an
// entire single roof plane, not merely a set of independently valid modules.
export function planSolarArray(segment,sample,occupied,{limit=12,industrial=false,preferLandscape=false}={}){
 if(limit<2)return null;
 const {dir,n,loU,hiU,loV,hiV}=segment.axes,tilted=segment.roof==='flat';
 const candidates=[];
 for(const u of [.15,.3,.5,.7,.85])for(const v of [.15,.3,.5,.7,.85]){
  const U=loU+(hiU-loU)*u,V=loV+(hiV-loV)*v,q=[dir[0]*U+n[0]*V,dir[1]*U+n[1]*V],center=sample(q);
  if(!center||center.normal.y<.35||(!tilted&&center.normal.z<-.15)||!inside(q,[segment.rings]))continue;
  if(tilted&&center.normal.y<.999)continue;
  const axes=basis(dir,center.normal),score=center.normal.z*.8-Math.abs(u-.5)*.24-Math.abs(v-.5)*.20;
  candidates.push({q,center,...axes,score});
 }
 candidates.sort((a,b)=>b.score-a.score);
 for(const s of shapes(limit,industrial,preferLandscape,tilted))for(const c of candidates){
  const {q,center,x,y,z}=c;
  // Project a conservative padded rectangle onto XZ. Validate its corners,
  // edge midpoints and actual area against the footprint including holes.
  const ring=ringFor(q,x,z,s.width,s.length,EDGE);
  let valid=true;
  for(let i=0;i<4;i++){
   const a=ring[i],b=ring[i+1];
   for(const p of [a,[(a[0]+b[0])/2,(a[1]+b[1])/2]]){
    const t=sample(p);
    if(!t||!inside(p,[segment.rings])||t.normal.dot(center.normal)<.999||
       Math.abs(t.y-(center.y-(center.normal.x*(p[0]-q[0])+center.normal.z*(p[1]-q[1]))/center.normal.y))>.025){valid=false;break;}
   }
   if(!valid)break;
  }
  if(!valid)continue;
  const reservation=ringFor(q,x,z,s.width,s.length,tilted?.42:.14);
  if(groupOverlap(reservation,occupied))continue;
  const area=polygonArea([[ring]]);
  if(area-polygonArea(intersect([ring],segment.rings))>Math.max(.002,area*1e-5))continue;
  return {shape:s,q,x,y,z,height:center.y,ring:reservation};
 }
 return null;
}
