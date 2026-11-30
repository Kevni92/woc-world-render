import ClipperLib from 'clipper-lib';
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
// Integer polygon overlay avoids the floating-point sweep ordering stalls
// encountered with real Neustadt roads. Use a fixed micrometre grid, keeping
// the public coordinate system in metres and the same MultiPolygon contract.
const SCALE=1000000;
ClipperLib.Error=message=>{throw Error(message);};
const multi=g=>typeof g[0]?.[0]?.[0]==='number'?[g]:g;
const overlayBounds=new WeakMap();
const boxOf=g=>{if(overlayBounds.has(g))return overlayBounds.get(g);let b=[Infinity,Infinity,-Infinity,-Infinity];for(const p of multi(g))for(const r of p)for(const q of r){b[0]=Math.min(b[0],q[0]);b[1]=Math.min(b[1],q[1]);b[2]=Math.max(b[2],q[0]);b[3]=Math.max(b[3],q[1]);}overlayBounds.set(g,b);return b;};
function overlay(op,geoms){
 const origin=boxOf(geoms[0]).slice(0,2).map(Math.floor);
 const paths=g=>multi(g).flatMap(p=>p.flatMap((r,i)=>{
  const path=[];
  for(const q of r){const v={X:Math.round((q[0]-origin[0])*SCALE),Y:Math.round((q[1]-origin[1])*SCALE)};if(!Number.isSafeInteger(v.X)||!Number.isSafeInteger(v.Y))throw Error('Invalid polygon coordinate');const prev=path.at(-1);if(!prev||prev.X!==v.X||prev.Y!==v.Y)path.push(v);}
  if(path.length>1&&path[0].X===path.at(-1).X&&path[0].Y===path.at(-1).Y)path.pop();
  if(path.length<3||ClipperLib.Clipper.Area(path)===0)return [];
  if(ClipperLib.Clipper.Orientation(path)!==(i===0))path.reverse();
  return [path];
 }));
 const c=new ClipperLib.Clipper(2),tree=new ClipperLib.PolyTree(),{ptSubject,ptClip}=ClipperLib.PolyType,{pftNonZero}=ClipperLib.PolyFillType;
 const {ctUnion,ctDifference,ctIntersection}=ClipperLib.ClipType;
 const subject=paths(geoms[0]);if(op!=='union'&&!subject.length)return [];
 let added=false;
 if(op==='union'){for(const g of geoms)added=c.AddPaths(paths(g),ptSubject,true)||added;}
 else{added=c.AddPaths(subject,ptSubject,true);let clips=false;for(const g of geoms.slice(1))clips=c.AddPaths(paths(g),ptClip,true)||clips;if(op==='intersection'&&!clips)return [];}
 if(!added)return [];
 if(!c.Execute({union:ctUnion,difference:ctDifference,intersection:ctIntersection}[op],tree,pftNonZero,pftNonZero))throw Error('Integer polygon overlay failed: '+op);
 const ring=p=>{const r=p.map(q=>[q.X/SCALE+origin[0],q.Y/SCALE+origin[1]]);return [...r,r[0]];};
 const out=[];
 function visit(node){for(const child of node.Childs()){if(!child.IsHole()){const outer=child.Contour();if(outer.length>=3)out.push([ring(outer),...child.Childs().filter(h=>h.IsHole()&&h.Contour().length>=3).map(h=>ring(h.Contour()))]);}visit(child);}}
 visit(tree);return out;
}
export const union=polys=>{const p=polys.filter(x=>x?.length);return p.length?overlay('union',p):[];};
export const subtract=(a,polys)=>{if(!a.length)return [];const b=boxOf(a),p=polys.filter(x=>x?.length&&intersects(b,boxOf(x)));return p.length?overlay('difference',[a,...p]):a;};
export const intersect=(a,b)=>a.length&&b.length&&intersects(boxOf(a),boxOf(b))?overlay('intersection',[a,b]):[];
export function polygonArea(multi){return multi.reduce((s,polygon)=>s+polygon.reduce((a,ring,i)=>{const area=Math.abs(ring.slice(1).reduce((v,p,j)=>v+ring[j][0]*p[1]-p[0]*ring[j][1],0))/2;return a+(i?-area:area);},0),0);}
export function inside(p,multi){return multi.some(poly=>{const hit=ring=>{let inside=false;for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;};return hit(poly[0])&&!poly.slice(1).some(hit);});}
// Segment rectangles plus circular joins, with a limited number of vertices.
// End caps only for free ends; straight joins do not add redundant circles.
export function corridor(line,left,right,caps=[true,true]){
 if(line.length<2||left+right<=0)return [];
 const parts=[];
 for(let i=1;i<line.length;i++){const poly=rect(line[i-1],line[i],left,right);if(poly)parts.push(poly);}
 for(let i=0;i<line.length;i++){if(i===0&&!caps[0]||i===line.length-1&&!caps[1])continue;const a=i>0?unit(line[i-1],line[i]):null,b=i<line.length-1?unit(line[i],line[i+1]):null;if(a&&b&&dot(a,b)>.9999)continue;const d=a&&b?unit([0,0],[a[0]+b[0],a[1]+b[1]])??a:a??b;if(!d)continue;const center=move(line[i],normal(d),(right-left)/2),r=(left+right)/2;const ring=Array.from({length:16},(_,j)=>pt([center[0]+r*Math.cos(j*Math.PI/8),center[1]+r*Math.sin(j*Math.PI/8)]));parts.push([[...ring,ring[0]]]);}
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
  const line=original.get(r);for(const end of [0,line.length-1]){if(r.bridgeCaps&&!r.bridgeCaps[end===0?0:1])continue;const q=line[end],adj=line[end===0?1:end-1],dir=unit(adj,q);if(!dir)continue;let best=null;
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
  const caps=r.bridgeCaps,asphalt=corridor(r.line,h,h,caps),curb=l||rr?corridor(r.line,h+(l?.19:0),h+(rr?.19:0),caps):asphalt,outer=l||rr?corridor(r.line,h+l,h+rr,caps):asphalt;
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
