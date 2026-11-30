import {bounds,inPolygon,segmentDistance,hash,polygons,GridIndex} from './geometry.js';

export const urbanBase=id=>['area.urban','area.residential','area.commercial','area.industrial','area.railway'].includes(id);
export const yardSurface=id=>['area.parking','area.parking_space','area.playground','area.paved'].includes(id);
export const areaHeight=id=>urbanBase(id)?.075:({'area.parking':.142,'area.parking_space':.145,'area.playground':.148,'area.paved':.15}[id]);
const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const move=(p,d,n)=>[p[0]+d[0]*n,p[1]+d[1]*n];
function random(seed){let x=hash(seed);x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);return ((x^(x>>>16))>>>0)/4294967296;}
export function nearPolygon(p,rings,radius=0){return inPolygon(p,rings)||rings.some(r=>r.slice(1).some((b,i)=>segmentDistance(p,r[i],b)<radius));}
export function fitsPolygon(p,rings,radius=0){return inPolygon(p,rings)&&!rings.some(r=>r.slice(1).some((b,i)=>segmentDistance(p,r[i],b)<radius));}
export function gardenIndex(environment){
 const mapped=new GridIndex(),residential=new GridIndex();
 for(const {f,p} of environment)if(p.family==='area'||p.family==='water'){
  for(const rings of polygons(f.geometry)){
   const entry={id:f.id,rings,profile:p.id};
   if(p.id==='area.residential')residential.add(bounds(rings[0]),entry);
   else mapped.add(bounds(rings[0]),entry);
  }
 }
 return {mapped,residential};
}
export function gardenPlants(id,rings,spacing,index,blocked){
 const out=[],b=bounds(rings[0]),step=Math.max(9,spacing||19);
 let attempts=0;
 // World-aligned cells give the same candidate on either side of chunk boundaries.
 for(let x=Math.floor(b[0]/step);x*step<b[2]&&attempts<24000;x++)for(let z=Math.floor(b[1]/step);z*step<b[3]&&attempts++<24000;z++){
  const seed='garden:'+x+':'+z,center=[(x+.2+random(seed+':x')*.6)*step,(z+.2+random(seed+':z')*.6)*step];
  if(random(seed+':density')>.78)continue;
  const shrub=random(seed+':kind')<.57,radius=shrub?1.15:3.4;
  const available=q=>fitsPolygon(q,rings,radius)&&!blocked(q,radius+.45)&&!index.mapped.query(q,radius).some(o=>nearPolygon(q,o.rings,radius))&&!index.residential.query(q,radius).some(o=>o.id<id&&nearPolygon(q,o.rings,radius));
  if(!available(center))continue;
  out.push({p:center,id:shrub?'tree.shrub':'tree.broadleaf',scale:shrub?1:.65,seed});
  if(shrub){const angle=random(seed+':angle')*Math.PI*2,q=[center[0]+Math.cos(angle)*2.4,center[1]+Math.sin(angle)*2.4];if(available(q))out.push({p:q,id:'tree.shrub',scale:.8,seed:seed+':pair'});}
 }
 return out;
}
function orientation(ring){let best=0,d=[1,0];for(let i=1;i<ring.length;i++){const a=ring[i-1],b=ring[i],l=length(a,b);if(l>best){best=l;d=[(b[0]-a[0])/l,(b[1]-a[1])/l];}}return d;}
function orientedBounds(ring,d){const n=[-d[1],d[0]],project=p=>[p[0]*d[0]+p[1]*d[1],p[0]*n[0]+p[1]*n[1]],b=bounds(ring.map(project));return {b,d,n,world:(u,v)=>[u*d[0]+v*n[0],u*d[1]+v*n[1]]};}
// An individual mapped space is shown as an inset outline, not a guessed row.
export function parkingPaint(rings,single,blocked,hasMappedSpaces=false){
 const ring=rings[0],out=[];
 if(single){
  if(ring.length<4||ring.length>24)return out;
  const pts=ring.slice(0,-1),c=pts.reduce((a,p)=>[a[0]+p[0]/pts.length,a[1]+p[1]/pts.length],[0,0]),inset=pts.map(p=>[c[0]+(p[0]-c[0])*.90,c[1]+(p[1]-c[1])*.90]);
  if(inset.every(p=>fitsPolygon(p,rings,.04)&&!blocked(p,.08))&&inset.every((p,i)=>fitsPolygon([(p[0]+inset[(i+1)%inset.length][0])/2,(p[1]+inset[(i+1)%inset.length][1])/2],rings,.03)))out.push([...inset,inset[0]]);
  return out;
 }
 if(hasMappedSpaces)return out;
 // Only a conservative edge row is inferred, leaving circulation space.
 const {b,world}=orientedBounds(ring,orientation(ring));const [u,v,U,V]=b;if(U-u<7||V-v<10)return out;
 for(let x=u+1;x+2.6<U-1&&out.length<70;x+=2.65){
  const z=v+1.0,a=world(x,z),bb=world(x+2.6,z),c=world(x+2.6,z+4.8),d=world(x,z+4.8);
  const checks=[a,bb,c,d,world(x+1.3,z+2.4),world(x+1.3,z+5.4)];
  if(checks.every(p=>fitsPolygon(p,rings,.2)&&!blocked(p,.25)))out.push([d,a,bb,c]);
 }
 return out;
}
export function playgroundLayout(id,rings,blocked){
 const b=bounds(rings[0]),out=[],d=orientation(rings[0]),n=[-d[1],d[0]],candidates=[];
 for(let x=b[0]+2;x<b[2]-1;x+=1.8)for(let z=b[1]+2;z<b[3]-1;z+=1.8){if(candidates.length>=1200)break;candidates.push({p:[x,z],score:random(id+':'+x+':'+z)});}
 candidates.sort((a,b)=>a.score-b.score);
 for(const [kind,radius] of [['sandbox',1.65],['swing',2.2],['slide',2.1]]){
  const q=candidates.find(({p})=>fitsPolygon(p,rings,radius)&&!blocked(p,radius)&&out.every(o=>length(p,o.p)>radius+o.radius+.5));
  if(q)out.push({kind,p:q.p,dir:d,normal:n,radius});
 }
 return out;
}
