import {bounds,inPolygon,segmentDistance,hash,polygons,GridIndex} from './geometry.js';

export const urbanBase=id=>['area.urban','area.residential','area.commercial','area.industrial','area.railway'].includes(id);
export const yardSurface=id=>['area.parking','area.parking_space','area.playground','area.paved','area.soccer','area.court','area.pitch','area.track','area.pool','area.cemetery','area.camp','area.sewage','area.market'].includes(id);
export const areaHeight=id=>urbanBase(id)?.075:({'area.parking':.142,'area.parking_space':.145,'area.playground':.148,'area.paved':.15,'area.sport_site':.105,'area.waterpark':.105,'area.school':.108,'area.castle_site':.108,'area.camp':.12,'area.cemetery':.12,'area.sewage':.12,'area.market':.15,'area.pitch':.154,'area.soccer':.155,'area.court':.155,'area.track':.157,'area.pool':.17}[id]);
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
