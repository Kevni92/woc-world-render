import clipping from 'polygon-clipping';
import {grade,roadRank,minorRoad,projectOnRoad} from './road-layout.js';

const EPS=.001,round=n=>Math.round(n*1000)/1000;
const pt=p=>p.map(round);
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const unit=(a,b)=>{const d=distance(a,b);return d>EPS?[(b[0]-a[0])/d,(b[1]-a[1])/d]:null;};
const move=(p,d,n)=>[p[0]+d[0]*n,p[1]+d[1]*n];
const normal=d=>[-d[1],d[0]];
const rect=(a,b,l,r)=>{const d=unit(a,b);if(!d)return null;const n=normal(d),q=[move(a,n,-l),move(b,n,-l),move(b,n,r),move(a,n,r)].map(pt);return [[...q,q[0]]];};
export const isPath=r=>r.p.id==='road.path';
const parkingAccess=r=>r.f.tags.highway==='service'&&['driveway','parking_aisle'].includes(r.f.tags.service);
const key=r=>r.f.id+'|'+JSON.stringify(r.line[0])+'|'+JSON.stringify(r.line.at(-1));
const level=r=>grade(r.f.tags);
const same=(a,b)=>level(a)===level(b);
const rank=r=>roadRank(r.f.tags);
const before=(a,b)=>rank(a)>rank(b)||rank(a)===rank(b)&&key(a)<key(b);
const bounds=line=>line.reduce((b,p)=>[Math.min(b[0],p[0]),Math.min(b[1],p[1]),Math.max(b[2],p[0]),Math.max(b[3],p[1])],[Infinity,Infinity,-Infinity,-Infinity]);
const expand=(b,n)=>[b[0]-n,b[1]-n,b[2]+n,b[3]+n];
const intersects=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
// Robustness guard for near-coincident boundaries from sequential overlay operations.
// Retry with a deterministic finer-to-coarser metric precision grid; never discard a failed mask.
function snapMulti(g,scale){
 const multi=typeof g[0]?.[0]?.[0]==='number'?[g]:g;
 const ring=r=>{const p=[];for(const q of r){const a=q.map(v=>Math.round(v*scale)/scale);if(!p.length||a[0]!==p.at(-1)[0]||a[1]!==p.at(-1)[1])p.push(a);}if(p.length&& (p[0][0]!==p.at(-1)[0]||p[0][1]!==p.at(-1)[1]))p.push(p[0]);return p.length>=4&&Math.abs(p.slice(1).reduce((s,q,i)=>s+p[i][0]*q[1]-q[0]*p[i][1],0))>1/(scale*scale)?p:null;};
 const out=[];for(const p of multi){const outer=ring(p[0]);if(outer)out.push([outer,...p.slice(1).map(ring).filter(Boolean)]);}return out;
}
function overlay(op,geoms){
 try{return clipping[op](...geoms);}catch(first){for(const scale of [100000,10000,1000,100]){try{const p=geoms.map(g=>snapMulti(g,scale));if(op==='intersection'&&p.some(g=>!g.length)||op==='difference'&&!p[0].length)return [];const nonempty=p.filter(g=>g.length);if(!nonempty.length)return [];return clipping[op](...nonempty);}catch{ /* retry at a slightly coarser grid */ }}throw first;}
}
export const union=polys=>{const p=polys.filter(x=>x?.length);return p.length?overlay('union',p):[];};
export const subtract=(a,polys)=>{const p=polys.filter(x=>x?.length);return !a.length?[]:p.length?overlay('difference',[a,...p]):a;};
export const intersect=(a,b)=>a.length&&b.length?overlay('intersection',[a,b]):[];
export function polygonArea(multi){return multi.reduce((s,polygon)=>s+polygon.reduce((a,ring,i)=>{const area=Math.abs(ring.slice(1).reduce((v,p,j)=>v+ring[j][0]*p[1]-p[0]*ring[j][1],0))/2;return a+(i?-area:area);},0),0);}
export function inside(p,multi){return multi.some(poly=>{const hit=ring=>{let inside=false;for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;};return hit(poly[0])&&!poly.slice(1).some(hit);});}
// Segment rectangles plus circular joins, with a limited number of vertices.
// End caps only for free ends; straight joins do not add redundant circles.
export function corridor(line,left,right){
 if(line.length<2||left+right<=0)return [];
 const parts=[];
 for(let i=1;i<line.length;i++){const poly=rect(line[i-1],line[i],left,right);if(poly)parts.push(poly);}
 for(let i=0;i<line.length;i++){const a=i>0?unit(line[i-1],line[i]):null,b=i<line.length-1?unit(line[i],line[i+1]):null;if(a&&b&&dot(a,b)>.9999)continue;const d=a&&b?unit([0,0],[a[0]+b[0],a[1]+b[1]])??a:a??b;if(!d)continue;const center=move(line[i],normal(d),(right-left)/2),r=(left+right)/2;const ring=Array.from({length:16},(_,j)=>pt([center[0]+r*Math.cos(j*Math.PI/8),center[1]+r*Math.sin(j*Math.PI/8)]));parts.push([[...ring,ring[0]]]);}
 return union(parts);
}
// Spatial candidate index uses original road bounds, not chunk load order.
function index(roads){const cells=new Map(),size=64;const keys=b=>{const out=[];for(let x=Math.floor(b[0]/size);x<=Math.floor(b[2]/size);x++)for(let z=Math.floor(b[1]/size);z<=Math.floor(b[3]/size);z++)out.push(x+':'+z);return out;};for(const r of roads){r.box=expand(bounds(r.line),r.s.widthM/2+Math.max(r.s.leftM||0,r.s.rightM||0)+4);for(const k of keys(r.box)){if(!cells.has(k))cells.set(k,[]);cells.get(k).push(r);}}return b=>[...new Set(keys(b).flatMap(k=>cells.get(k)||[]))].filter(r=>intersects(r.box,b));}
// Small visual-only gap closure. Do not move OSM nodes or create routes.
// Snap a near path endpoint to a compatible path segment, only if it approaches
// that segment and the connector stays outside motor carriageways.
export function prepareRoadNetwork(input,{snapM=.9}={}){
 const roads=input.map(r=>({...r,source:r,line:r.line.map(p=>[...p])})),query=index(roads);
 const original=new Map(roads.map(r=>[r,r.line]));
 for(let i=0;i<roads.length;i++){const r=roads[i];if(!isPath(r)||r.f.tags.footway==='crossing'||r.f.tags.cycleway==='crossing')continue;
  const line=original.get(r);for(const end of [0,line.length-1]){const q=line[end],adj=line[end===0?1:end-1],dir=unit(adj,q);if(!dir)continue;let best=null;
   for(const o of query(expand([q[0],q[1],q[0],q[1]],snapM))){if(o===r||!same(o,r)||!isPath(o)||o.f.tags.footway==='crossing'||o.f.tags.cycleway==='crossing')continue;const n=projectOnRoad(q,original.get(o));if(!n||n.d<EPS||n.d>snapM)continue;const toward=unit(q,n.p);if(!toward||dot(dir,toward)<.4)continue;
    if(query(expand([q[0],q[1],q[0],q[1]],snapM)).some(m=>!isPath(m)&&same(m,r)&&[q,move(q,toward,n.d/2),n.p].some(p=>projectOnRoad(p,m.line)?.d<m.s.widthM/2)))continue;
    if(!best||n.d<best.d-EPS||Math.abs(n.d-best.d)<EPS&&key(o)<best.key)best={...n,key:key(o)};
   }
   // Connect a short gap to the outside edge of an existing sidewalk, never through the carriageway.
   for(const o of query(expand([q[0],q[1],q[0],q[1]],snapM+2))){if(isPath(o)||!same(o,r))continue;const n=projectOnRoad(q,original.get(o));if(!n||n.t<EPS||n.t>1-EPS)continue;const normalDir=normal(n.dir),side=dot([q[0]-n.p[0],q[1]-n.p[1]],normalDir)>0?1:-1,walk=side===1?o.s.rightM:o.s.leftM;if(!(walk>0))continue;const edge=move(n.p,normalDir,side*(o.s.widthM/2+walk-.03)),gap=distance(q,edge),toward=unit(q,edge);if(!toward||gap>snapM||n.d<o.s.widthM/2+walk||dot(dir,toward)<.45)continue;if(!best||gap<best.d-EPS||Math.abs(gap-best.d)<EPS&&key(o)<best.key)best={p:edge,d:gap,key:key(o)};
   }
   if(best){const next=r.line.map(p=>[...p]);next[end]=best.p;r.line=next;}
  }
 }
 const lookup=index(roads);return {roads,query:lookup};
}
export function buildRoadSurfaces(network,owned){
 const {roads,query}=network;const cache=new Map();
 function masks(r){if(cache.has(r))return cache.get(r);const h=r.s.widthM/2,l=r.s.leftM||0,rr=r.s.rightM||0;
  const asphalt=corridor(r.line,h,h),curb=l||rr?corridor(r.line,h+(l?.19:0),h+(rr?.19:0)):asphalt,outer=l||rr?corridor(r.line,h+l,h+rr):asphalt;
  const m={asphalt,curb,outer};cache.set(r,m);return m;
 }
 const results=[];
 for(const r of roads){if(!owned(r))continue;const m=masks(r),others=query(r.box).filter(o=>o!==r&&same(r,o));const motors=others.filter(o=>!isPath(o)),paths=others.filter(isPath);
  if(isPath(r)){
   const visible=subtract(m.asphalt,[...motors.map(o=>masks(o).outer),...paths.filter(o=>before(o,r)).map(o=>masks(o).asphalt)]);
   results.push({r,asphalt:visible,curb:[],sidewalk:[]});continue;
  }
  const allAsphalt=[m.asphalt,...motors.map(o=>masks(o).asphalt)];
  const protectedWalk=parkingAccess(r)?motors.filter(o=>!parkingAccess(o)).map(o=>subtract(masks(o).outer,[masks(o).curb])):[];
  const asphalt=subtract(m.asphalt,[...motors.filter(o=>before(o,r)).map(o=>masks(o).asphalt),...protectedWalk]);
  const curb=m.curb===m.asphalt?[]:subtract(m.curb,[...allAsphalt,...motors.filter(o=>before(o,r)).map(o=>masks(o).curb)]);
  const sidewalk=m.outer===m.asphalt?[]:subtract(m.outer,[m.asphalt,...motors.filter(o=>parkingAccess(r)||!parkingAccess(o)).map(o=>masks(o).asphalt),m.curb,...motors.filter(o=>parkingAccess(r)||!parkingAccess(o)).map(o=>masks(o).curb),...motors.filter(o=>before(o,r)&&(parkingAccess(r)||!parkingAccess(o))).map(o=>masks(o).outer)]);
  results.push({r,asphalt,curb,sidewalk});
 }
 return {results,masks};
}
