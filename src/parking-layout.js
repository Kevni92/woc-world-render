import {bounds} from './geometry.js';
import {grade,projectOnRoad} from './road-layout.js';
import {isPath,subtract,intersect,polygonArea,corridor} from './road-network.js';
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const move=(p,d,n)=>[p[0]+d[0]*n,p[1]+d[1]*n];
const normal=d=>[-d[1],d[0]];
const accessible=r=>!isPath(r)&&grade(r.f.tags)===0&&!['motorway','motorway_link','trunk','trunk_link'].includes(r.f.tags.highway)&&r.f.tags.access!=='no'&&r.f.tags.motor_vehicle!=='no';
const box=(b,r)=>[b[0]-r,b[1]-r,b[2]+r,b[3]+r];
const fits=(p,mask)=>{const a=polygonArea(p);return a>0&&polygonArea(intersect(p,mask))>=a-.003;};
const overlaps=(a,b)=>polygonArea(intersect(a,b))>.004;
const singleSize=(rings)=>{let l=0;for(let i=1;i<rings[0].length;i++)l=Math.max(l,dist(rings[0][i-1],rings[0][i]));return polygonArea([rings])<=22&&l<=7.5;};
function edgeSamples(ring,spacing=2){const out=[];for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i],len=dist(a,b);for(let n=0;n<Math.max(1,Math.ceil(len/spacing));n++){const t=(n+.5)/Math.max(1,Math.ceil(len/spacing));out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}return out;}
function closestAccess(rings,roads,masks,blockers){
 const lot=[rings];let best=null;
 for(const r of roads.filter(accessible)){
  const mask=masks(r);if(overlaps(lot,mask.asphalt))return {r,connector:[],connected:true};
  for(const p of edgeSamples(rings[0])){const n=projectOnRoad(p,r.line);if(!n||n.d<.01)continue;const dir=[(n.p[0]-p[0])/n.d,(n.p[1]-p[1])/n.d],side=dir[0]*normal(n.dir)[0]+dir[1]*normal(n.dir)[1],walk=side>0?r.s.leftM:r.s.rightM,gap=n.d-r.s.widthM/2-(walk||0);
   if(gap>5||gap<-(walk||0)-.1||Math.abs(side)<.65||n.t<.01||n.t>.99)continue;
   const start=move(p,dir,-1.7),end=move(n.p,dir,-r.s.widthM/2+.5),whole=corridor([start,end],1.6,1.6);
   if(blockers.some(b=>overlaps(whole,b)))continue;
   // Other carriageways, sidewalks and paths may not be crossed by an invented driveway.
   if(roads.some(o=>o!==r&&overlaps(whole,masks(o).outer)))continue;
   if(!best||gap<best.gap)best={r,point:p,dir,gap,connector:subtract(whole,[mask.outer,lot]),connected:true};
  }
 }
 return best;
}
function rowFromSegment(a,b,half,free,used,out){
 const len=dist(a,b);if(len<2.5)return;const d=[(b[0]-a[0])/len,(b[1]-a[1])/len],n=normal(d);
 for(const side of [-1,1]){
  const depthDir=n.map(x=>x*side);let best=[];
  // A row uses one consistent orientation and spacing. Try full-size
  // perpendicular bays first, then parallel bays for narrow strips.
  for(const [step,depth] of [[2.5,5],[6,2.5]]){
   let candidateRow=[];
   for(let phase=.2;phase<Math.min(step,2.5);phase+=.5){
    const row=[];for(let t=phase;t+step<=len-.1&&row.length<150;t+=step){
     const base=move(move(a,d,t),depthDir,half+.15),end=move(base,d,step),far=move(base,depthDir,depth),farEnd=move(end,depthDir,depth),candidate=[[ [base,end,farEnd,far,base] ]];
     const p0=move(move(base,d,-.055),depthDir,-.055),p1=move(move(end,d,.055),depthDir,-.055),p2=move(move(farEnd,d,.055),depthDir,.055),p3=move(move(far,d,-.055),depthDir,.055);
     if(fits([[ [p0,p1,p2,p3,p0] ]],free)&&!used.some(p=>overlaps(p,candidate)))row.push({line:[base,far,farEnd,end],polygon:candidate});
    }
    if(row.length>candidateRow.length)candidateRow=row;
   }
   if(candidateRow.length){best=candidateRow;break;}
  }
  for(const bay of best){used.push(bay.polygon);out.push(bay);}
 }
}
function inwardAisle(rings,free,access){
 // A single straight, 6 m wide maneuvering aisle, anchored to a connected
 // road/driveway. If the lot is too small or irregular, leave it unmarked.
 const ring=rings[0],candidates=[];
 const q=access.point??null;
 for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i],len=dist(a,b);if(len<9)continue;const d=[(b[0]-a[0])/len,(b[1]-a[1])/len],n=normal(d);
  for(const side of [-1,1])for(const offset of [3.2,8.2]){
   const A=move(move(a,d,3.15),n,offset*side),B=move(move(b,d,-3.15),n,offset*side),c=corridor([A,B],3,3);
   if(!fits(c,free))continue;
   const target=q??projectOnRoad(A,access.r.line)?.p;if(!target)continue;
   const p=projectOnRoad(target,[A,B]);if(!p||p.d>15)continue;
   const link=corridor([target,p.p],1.5,1.5);
   // Only the part within the lot must be unobstructed; outside is the mapped access.
   if(polygonArea(intersect(link,[rings]))-polygonArea(intersect(link,free))>.02)continue;
   const clippedLink=intersect(link,free),row=[];rowFromSegment(A,B,3,subtract(free,[c,clippedLink]),[],row);if(row.length)candidates.push({A,B,c,link:clippedLink,score:p.d-offset*.1-row.length*20,stalls:row});
  }
 }
 candidates.sort((a,b)=>a.score-b.score);return candidates[0];
}
export function parkingLayout(rings,tags,network,masks,blockers=[],mappedSpaces=[]){
 const lot=[rings],roads=network.query(box(bounds(rings[0]),12)).filter(r=>grade(r.f.tags)===0);
 const roadMasks=roads.map(r=>masks(r).outer),free=subtract(lot,[...roadMasks,...blockers]);
 const access=closestAccess(rings,roads,masks,blockers),stalls=[],used=[];
 const single=tags.amenity==='parking_space'&&singleSize(rings);
 if(single){
  // The mapped footprint is authoritative. Do not invent a second stall.
  const pts=rings[0].slice(0,-1),c=pts.reduce((a,p)=>[a[0]+p[0]/pts.length,a[1]+p[1]/pts.length],[0,0]),p=pts.map(p=>[c[0]+(p[0]-c[0])*.94,c[1]+(p[1]-c[1])*.94]);
  const poly=[[ [...p,p[0]] ]];if(fits(poly,free))stalls.push({line:[...p,p[0]],polygon:poly});
  return {surface:free,connector:[],stalls,connected:!!access};
 }
 if(mappedSpaces.length)return {surface:subtract(free,mappedSpaces),connector:access?.connector??[],stalls,connected:!!access};
 if(!access)return {surface:free,connector:[],stalls,connected:false};
 const aisles=roads.filter(r=>accessible(r)&&r.f.tags.highway==='service'&&overlaps(lot,masks(r).asphalt));
 for(const r of aisles)for(let i=1;i<r.line.length;i++)rowFromSegment(r.line[i-1],r.line[i],r.s.widthM/2,free,used,stalls);
 if(!aisles.length){
  const aisle=inwardAisle(rings,free,access);if(aisle)stalls.push(...aisle.stalls);
 }
 // Deterministic capacity cap where OSM supplies a numeric number of bays.
 const cap=/^\d+$/.test(tags.capacity??'')?Number(tags.capacity):Infinity;
 return {surface:free,connector:access.connector,stalls:stalls.slice(0,cap),connected:true};
}
