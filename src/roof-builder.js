// Roof surfaces are clipped to the actual triangulated footprint, including holes.
// Piecewise planar height fields preserve ridge breaks without a straight-skeleton dependency.
import {flat,triangles,inPolygon,segmentDistance} from './geometry.js';
import {roofSegmentPlans} from './building-segments.js';
const eps=1e-7;
const dot=(q,d)=>q[0]*d[0]+q[1]*d[1];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const clip=(poly,fn)=>{const out=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length],x=fn(a),y=fn(b);if(x>=-eps)out.push(a);if((x>eps&&y< -eps)||(x< -eps&&y>eps)){const t=x/(x-y);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}}return out;};
const area=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const pushUp=(out,a,b,c,y)=>{const s=area(a,b,c);if(Math.abs(s)<eps)return;for(const q of s>0?[a,c,b]:[a,b,c])out.push(q[0],y(q),q[1]);};
const xyz=(p,y)=>[p[0],y,p[1]];
const wall=(out,a,b,y0,y1,z0,z1,flip=false)=>{const A=xyz(a,y0),B=xyz(b,z0),C=xyz(b,z1),D=xyz(a,y1);if(flip)out.push(...A,...C,...B,...A,...D,...C);else out.push(...A,...B,...C,...A,...C,...D);};
function sourceTriangles(rings){
 const g=flat(rings),n=g.index?g.toNonIndexed():g,pos=n.getAttribute('position'),result=[];
 for(let i=0;i<pos.count;i+=3)result.push([0,1,2].map(j=>[pos.getX(i+j),pos.getZ(i+j)]));
 if(n!==g)n.dispose();g.dispose();return result;
}
function surfaces(rings,plan,outerRings=rings){
 const {axes,baseM:base,roofHeightM:rise,roof}=plan,{dir,n,loU,hiU,loV,hiV,length,width}=axes;
 const u=q=>dot(q,dir),v=q=>dot(q,n),w=Math.max(width,eps),l=Math.max(length,eps);
 let planes=[()=>0];
 if(rise>0&&roof==='skillion')planes=[q=>(v(q)-loV)/w];
 else if(rise>0&&roof==='gabled')planes=[q=>2*(v(q)-loV)/w,q=>2*(hiV-v(q))/w];
 else if(rise>0&&roof==='hipped'){const span=Math.min(w,l);planes=[q=>2*(v(q)-loV)/span,q=>2*(hiV-v(q))/span,q=>2*(u(q)-loU)/span,q=>2*(hiU-u(q))/span];}
 const raw=q=>Math.max(0,Math.min(...planes.map(fn=>fn(q))));
 const cells=[];let peak=0;
 for(const tri of sourceTriangles(rings))for(let i=0;i<planes.length;i++){
  let poly=tri;for(let j=0;j<planes.length&&poly.length>=3;j++)if(j!==i)poly=clip(poly,q=>planes[j](q)-planes[i](q));
  if(poly.length<3)continue;
  for(const q of poly)peak=Math.max(peak,raw(q));cells.push(poly);
 }
 const height=q=>base+(peak>eps?rise*Math.min(1,raw(q)/peak):0),roofV=[],wallV=[];
 for(const poly of cells)for(let i=1;i<poly.length-1;i++)pushUp(roofV,poly[0],poly[i],poly[i+1],height);
 for(const ring of rings)for(let i=1;i<ring.length;i++){
  const a=ring[i-1],b=ring[i];if(dist(a,b)<eps)continue;
  const mid=[(a[0]+b[0])/2,(a[1]+b[1])/2],dx=b[0]-a[0],dz=b[1]-a[1],len=dist(a,b),left=[mid[0]-dz/len*.02,mid[1]+dx/len*.02],flip=inPolygon(left,rings);
  const ts=[0,1];for(let j=0;j<planes.length;j++)for(let k=j+1;k<planes.length;k++){const x=planes[j](a)-planes[k](a),y=planes[j](b)-planes[k](b);if(x*y<0)ts.push(x/(x-y));}
  ts.sort((a,b)=>a-b);for(let j=1;j<ts.length;j++){if(ts[j]-ts[j-1]<eps)continue;const at=t=>[a[0]+dx*t,a[1]+dz*t],p=at(ts[j-1]),q=at(ts[j]);const mid=[(p[0]+q[0])/2,(p[1]+q[1])/2],external=outerRings===rings||outerRings.some(r=>r.slice(1).some((b,i)=>segmentDistance(mid,r[i],b)<.002));wall(wallV,p,q,external?0:base,height(p),external?0:base,height(q),flip);}
 }
 return {roofV,wallV};
}
function churchTower(plan){
 const {rings,axes,heightM}=plan,edgeDistance=q=>Math.min(...rings.flatMap(r=>r.slice(1).map((b,i)=>segmentDistance(q,r[i],b))));
 // Choose a point inside the footprint with clearance for the entire tower, preferentially near one end.
 const candidates=sourceTriangles(rings).map(t=>[(t[0][0]+t[1][0]+t[2][0])/3,(t[0][1]+t[1][1]+t[2][1])/3]);
 const {dir,n,loU,hiU,loV,hiV}=axes;
 for(const f of [.15,.25,.35,.5,.65,.75,.85]){const u=loU+(hiU-loU)*f,v=(loV+hiV)/2;candidates.push([dir[0]*u+n[0]*v,dir[1]*u+n[1]*v]);}
 const fits=candidates.filter(q=>inPolygon(q,rings)).map(q=>({q,r:Math.min(3,edgeDistance(q)*.65),score:edgeDistance(q)-Math.min(dot(q,dir)-loU,hiU-dot(q,dir))*.12})).filter(x=>x.r>=1.15).sort((a,b)=>b.score-a.score);
 if(!fits.length||heightM<7)return null;
 const {q,r}=fits[0],corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[q[0]+r*(u*dir[0]+v*n[0]),q[1]+r*(u*dir[1]+v*n[1])]);
 return {q,corners,shoulder:heightM*.76};
}
export function buildingMesh(plan){
 const tower=plan.kind==='church'&&!plan.explicitRoof?churchTower(plan):null;
 const body=tower?{...plan,baseM:Math.min(plan.baseM,plan.heightM*.56),roofHeightM:Math.min(plan.roofHeightM,plan.heightM*.18)}:plan;
 const segments=roofSegmentPlans(body),roofV=[],wallV=[];
 for(const segment of segments){const mesh=surfaces(segment.rings,segment,plan.rings);for(const v of mesh.roofV)roofV.push(v);for(const v of mesh.wallV)wallV.push(v);}
 if(tower){const {q,corners,shoulder}=tower;for(let i=0;i<4;i++){const a=corners[i],b=corners[(i+1)%4];wall(wallV,a,b,0,shoulder,0,shoulder);const s=area(a,b,q);for(const p of s>0?[a,q,b]:[a,b,q])roofV.push(p[0],p===q?plan.heightM:shoulder,p[1]);}}
 return {roof:triangles(roofV),walls:triangles(wallV),facadePlan:segments.length===1?{...body,baseM:segments[0].baseM}:body,segments};
}
