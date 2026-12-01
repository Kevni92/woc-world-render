// Terrain-aware static meshes; base and unscaled height are retained per vertex.
import * as THREE from 'three';
import {TerrainField} from './terrain.js';
import {corridor} from './road-network.js';
import {flat,triangles,pathSample,distance} from './geometry.js';
const flatField={step:3,scale:0,height:()=>0};
export function projectBridgeGeometry(g,plan,terrain,oldBase=0){
 if(!g||!plan?.sample)return g;
 const out=TerrainField.prototype.drape.call(terrain??flatField,g,(x,z)=>{const [lift,raw]=plan.sample(x,z);return [lift-oldBase,raw];});
 if(out&&!terrain)out.deleteAttribute('terrainElevation');return out;
}
const offset=(q,d,n)=>[q[0]-d[1]*n,q[1]+d[0]*n];
function mesh(vertices,terrain){
 const coords=[],elevations=[];for(const [q,base,raw] of vertices){coords.push(q[0],base+raw*(terrain?.scale??0),q[1]);elevations.push(base,raw);}
 if(!coords.length)return null;const g=triangles(coords);if(terrain)g.setAttribute('terrainElevation',new THREE.Float32BufferAttribute(elevations,2));return g;
}
export function buildBridge(b,terrain,batch,detailBatch,{details:withDetails=true,simplified=false}={}){
 const deckTop=b.mode==='rail'?.13:.18,thickness=Math.max(.28,Math.min(1.25,b.length*.035)),material=b.wood?'bridgeWood':'bridgeConcrete';
 const surface=(q,y)=>{const [lift,raw]=b.sample(...q);return [q,lift+y,raw];};
 const ground=q=>[q,-.18,terrain?.height(...q,1)??0];
 const body=[],details=[];
 const quad=(target,a,c,d,e)=>target.push(a,c,d,a,d,e);
 const edge=(q,p,top,bottom,target)=>quad(target,surface(q,top),surface(p,top),surface(p,bottom(p)),surface(q,bottom(q)));
 const depth=q=>{if(b.structure!=='arch')return thickness;const s=b.line.length?Math.min(1,Math.max(0,projectDistance(q,b)/b.length)):0;return thickness+Math.min(4,b.length*.15)*(2*s-1)**2;};
 // Closed slab, including the underside, using the same profile as the road.
 for(const polygon of b.deck){
  batch.add(material,projectBridgeGeometry(flat(polygon,deckTop),b,terrain));if(simplified)continue;
  batch.add(material,projectBridgeGeometry(flat(polygon,deckTop),{sample:(x,z)=>{const [lift,raw]=b.sample(x,z);return [lift-depth([x,z]),raw];}},terrain));
  for(const ring of polygon)for(let i=1;i<ring.length;i++){const a=ring[i-1],c=ring[i],n=Math.max(1,Math.ceil(distance(a,c)/2));for(let j=0;j<n;j++){const point=k=>[a[0]+(c[0]-a[0])*k/n,a[1]+(c[1]-a[1])*k/n];const q=point(j),p=point(j+1);edge(q,p,deckTop,v=>deckTop-depth(v),body);}}
 }
 if(simplified)return;
 // Abutments and piers. Keep the lower road/track clearance free.
 const support=(s,end=false)=>{const p=pathSample(b.line,s);if(!p)return;const w=end?Math.min((b.left+b.right)*.85,8):Math.max(.45,Math.min(2.4,(b.left+b.right)*.22)),l=end?Math.min(1.2,b.length*.16):Math.min(2,b.length*.08);if(b.blocked(p.p,Math.hypot(w,l)/2+.35))return;
  const corners=[[-l/2,-w/2],[l/2,-w/2],[l/2,w/2],[-l/2,w/2]].map(([u,v])=>offset([p.p[0]+p.dir[0]*u,p.p[1]+p.dir[1]*u],p.dir,v));
  for(let i=0;i<4;i++){const a=corners[i],c=corners[(i+1)%4];quad(body,surface(a,deckTop-thickness+.04),surface(c,deckTop-thickness+.04),ground(c),ground(a));}
 };
 support(Math.min(.55,b.length*.12),true);support(b.length-Math.min(.55,b.length*.12),true);
 if(b.structure!=='arch'){const n=Math.min(30,Math.floor(b.length/(b.mode==='rail'?18:22)));for(let i=1;i<=n;i++)support(b.length*i/(n+1));}
 // Guardrails on both sides, never across the approach. Batched thin parapets.
 const n=Math.max(1,Math.ceil(b.length/2));
 if(withDetails)for(const side of [-1,1])for(let i=0;i<n;i++){const a=pathSample(b.line,b.length*i/n),c=pathSample(b.line,b.length*(i+1)/n);if(!a||!c)continue;const w=side<0?b.left:b.right,q=offset(a.p,a.dir,side*(w+.07)),p=offset(c.p,c.dir,side*(w+.07));edge(q,p,deckTop+1.05,()=>deckTop+.86,details);edge(q,offset(a.p,a.dir,side*(w+.16)),deckTop+1.05,()=>deckTop,details);}
 batch.add(material,mesh(body,terrain));detailBatch.add('bridgeRail',mesh(details,terrain));
}
function projectDistance(q,b){let best=Infinity,along=0,walk=0;for(let i=1;i<b.line.length;i++){const a=b.line[i-1],c=b.line[i],l=distance(a,c);if(l<.001)continue;const t=Math.max(0,Math.min(1,((q[0]-a[0])*(c[0]-a[0])+(q[1]-a[1])*(c[1]-a[1]))/(l*l))),d=distance(q,[a[0]+(c[0]-a[0])*t,a[1]+(c[1]-a[1])*t]);if(d<best){best=d;along=walk+l*t;}walk+=l;}return along;}

 // Retaining sides under lifted approach ramps; their upper edges follow the
 // same elevation as the road/rail and taper into existing terrain.
export function buildApproach(plan,terrain,batch){
 const surface=(q)=>{const [lift,raw]=plan.sample(...q);return [q,lift+.10,raw];};
 const ground=q=>[q,-.12,terrain?.height(...q,1)??0];
 const vertices=[];
 for(const e of [0,1]){const ramp=plan.ramps[e];if(!ramp)continue;
  const start=e?plan.length-ramp.length:0,end=e?plan.length:ramp.length,part=[];
  const samples=new Set([start,end]);let walked=0;
  for(let i=1;i<plan.line.length;i++){walked+=distance(plan.line[i-1],plan.line[i]);if(walked>start&&walked<end)samples.add(walked);}
  for(const d of [...samples].sort((a,b)=>a-b)){const p=pathSample(plan.line,d);if(p)part.push(p.p);}
  for(const polygon of corridor(part,plan.left,plan.right,[false,false])){
   batch.add('bridgeConcrete',projectBridgeGeometry(flat(polygon,.10),plan,terrain));
   for(const ring of polygon)for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i],n=Math.max(1,Math.ceil(distance(a,b)/2));for(let j=0;j<n;j++){const point=k=>[a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n],p=point(j),q=point(j+1),u=surface(p),v=surface(q),x=ground(p),y=ground(q);vertices.push(u,v,y,u,y,x);}}
  }
 }
 batch.add('bridgeConcrete',mesh(vertices,terrain));
}
