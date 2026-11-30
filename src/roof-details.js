import * as THREE from 'three';
import {intersect,union} from './road-network.js';
import {inPolygon,segmentDistance,rand,volume} from './geometry.js';
import {footprintArea} from './building-layout.js';
import {planSolarArray,solarArrayGeometry,overlapsSolarArray} from './solar-arrays.js';

export const roofDetailDefaults={windowChance:.25,chimneyChance:.65,residentialPvChance:.15,industrialPvChance:.20,parapetHeightM:.32,parapetWidthM:.18};
const move=(q,d,s)=>[q[0]+d[0]*s,q[1]+d[1]*s];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const vec=(x,y,z)=>new THREE.Vector3(x,y,z);
const triangleSample=(p,a,b,c)=>{
 const d=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);if(Math.abs(d)<1e-8)return null;
 const u=((b.z-c.z)*(p[0]-c.x)+(c.x-b.x)*(p[1]-c.z))/d,v=((c.z-a.z)*(p[0]-c.x)+(a.x-c.x)*(p[1]-c.z))/d,w=1-u-v;
 return Math.min(u,v,w)<-1e-5?null:u*a.y+v*b.y+w*c.y;
};
export function roofSampler(geometry){
 const pos=geometry.getAttribute('position'),index=geometry.index,triangles=[];
 for(let i=0;i<(index?.count??pos.count);i+=3){
  const [a,b,c]=[0,1,2].map(j=>{const k=index?index.getX(i+j):i+j;return vec(pos.getX(k),pos.getY(k),pos.getZ(k));});
  const normal=b.clone().sub(a).cross(c.clone().sub(a)).normalize();if(normal.y<0)normal.negate();if(normal.y<.2)continue;
  triangles.push({a,b,c,normal,x:Math.min(a.x,b.x,c.x),X:Math.max(a.x,b.x,c.x),z:Math.min(a.z,b.z,c.z),Z:Math.max(a.z,b.z,c.z)});
 }
 return p=>{let best=null;for(const t of triangles){if(p[0]<t.x-1e-5||p[0]>t.X+1e-5||p[1]<t.z-1e-5||p[1]>t.Z+1e-5)continue;const y=triangleSample(p,t.a,t.b,t.c);if(y!==null&&(!best||y>best.y))best={y,normal:t.normal};}return best;};
}
function box(w,h,l,center,x,y,z){
 const g=new THREE.BoxGeometry(w,h,l);const m=new THREE.Matrix4().makeBasis(x,y,z);m.setPosition(center);return g.applyMatrix4(m);
}
const clearance=(q,rings)=>Math.min(...rings.flatMap(r=>r.slice(1).map((b,i)=>segmentDistance(q,r[i],b))));
function basis(dir,normal){
 const x=vec(dir[0],-(normal.x*dir[0]+normal.z*dir[1])/normal.y,dir[1]).normalize(),y=normal.clone(),z=x.clone().cross(y).normalize();return {x,y,z};
}
function parapet(segment,settings){
 if(segment.roof!=='flat'||footprintArea(segment.rings)<40)return [];
 const strips=[],width=settings.parapetWidthM;
 for(const ring of segment.rings)for(let i=1;i<ring.length;i++){
  const a=ring[i-1],b=ring[i],len=dist(a,b);if(len<.1)continue;const n=[-(b[1]-a[1])/len,(b[0]-a[0])/len];
  const p=move(a,n,width),q=move(b,n,width),s=move(b,n,-width),t=move(a,n,-width);strips.push([[p,q,s,t,p]]);
 }
 if(!strips.length||width<=0||settings.parapetHeightM<=0)return [];
 try{const merged=intersect(segment.rings,union(strips));return merged.map(rings=>({material:'roofTrim',geometry:volume(rings,settings.parapetHeightM).translate(0,segment.heightM,0)}));}catch{return [];}
}
// All generated details stay on one plane of the actual roof, clear of ridges, holes and previous objects.
export function roofDetails(plan,mesh,config={},helipads=[]){
 if(['church','tower','outbuilding'].includes(plan.kind))return [];
 const settings={...roofDetailDefaults,...config},residential=['house','villa','apartments'].includes(plan.kind),industrial=['industrial','warehouse'].includes(plan.kind),sample=roofSampler(mesh.roof),result=[],occupied=[];
 if(!residential&&!industrial&&!['commercial','hospital','fire_station','police','bank','doctor','gym'].includes(plan.kind))return [];
 const choose=k=>rand(plan.seed+':roof-detail:'+k);
 const pv=choose('pv')<(industrial?settings.industrialPvChance:residential?settings.residentialPvChance:0),windows=residential&&choose('windows')<settings.windowChance,chimney=residential&&choose('chimney')<settings.chimneyChance;
 let pvCount=0,pvGroups=0,windowCount=0,chimneyCount=0,padPlaced=false;
 const pvLimit=industrial?48:plan.kind==='apartments'||plan.kind==='villa'?20:12,groupLimit=industrial?4:plan.kind==='apartments'||plan.kind==='villa'?2:1;
 for(const segment of mesh.segments){
  if(segment.roof==='flat')result.push(...parapet(segment,settings));
  const {dir,n,loU,hiU,loV,hiV}=segment.axes,rings=segment.rings;
  const at=(u,v)=>[dir[0]*u+n[0]*v,dir[1]*u+n[1]*v];
  const candidates=[];for(let u=loU+1.5;u<hiU-1.3&&candidates.length<240;u+=2.1)for(let v=loV+1.5;v<hiV-1.3&&candidates.length<240;v+=2.4)candidates.push(at(u,v));
  const fit=(q,w,l)=>{
   const center=sample(q);if(!center||!inPolygon(q,rings)||clearance(q,rings)<.5)return null;
   const corners=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([a,b])=>move(move(q,dir,a*w/2),n,b*l/2));
   for(const p of corners){const s=sample(p);if(!s||!inPolygon(p,rings)||clearance(p,rings)<.35||s.normal.dot(center.normal)<.999)return null;const predicted=center.y-(center.normal.x*(p[0]-q[0])+center.normal.z*(p[1]-q[1]))/center.normal.y;if(Math.abs(predicted-s.y)>.025)return null;}
   const radius=Math.hypot(w,l)/2+.12;if(occupied.some(o=>o.ring?overlapsSolarArray(q,radius,o.ring):dist(o.q,q)<o.radius+radius))return null;
   return {center,radius};
  };
  const emit=(q,w,l,material,height,{tilted=false,vertical=false}={})=>{
   const f=fit(q,w,l);if(!f)return false;occupied.push({q,radius:f.radius});
   const normal=vertical?vec(0,1,0):f.center.normal,{x,y,z}=basis(dir,normal);
   if(tilted){const angle=12*Math.PI/180;y.applyAxisAngle(x,angle);z.applyAxisAngle(x,angle);}
   const lift=vertical?height/2-.05:tilted?height/2+l*.13+.10:height/2+.025;
   const pos=vec(q[0],f.center.y,q[1]).addScaledVector(vertical||tilted?vec(0,1,0):normal,lift);
   result.push({material,geometry:box(w,height,l,pos,x,y,z)});
   if(tilted)for(const d of [-.35,.35]){const support=move(q,dir,w*d),h=lift;result.push({material:'roofTrim',geometry:box(.10,h,.10,vec(support[0],f.center.y+h/2,support[1]),vec(1,0,0),vec(0,1,0),vec(0,0,1))});}
   return true;
  };
  if(plan.kind==='hospital'&&segment.roof==='flat'&&!padPlaced){const mapped=helipads.filter(p=>inPolygon(p,segment.rings));const mid=at((loU+hiU)/2,(loV+hiV)/2),ownArea=footprintArea(plan.rings),otherHospital=plan.nearby?.some(o=>o.kind==='hospital'&&dist(o.q,mid)<100&&(o.area>ownArea+.01||(Math.abs(o.area-ownArea)<=.01&&(o.q[0]<mid[0]||o.q[0]===mid[0]&&o.q[1]<mid[1])))),choices=mapped.length?mapped:helipads.length||otherHospital?[]:[mid,...candidates];for(const q of choices){const size=mapped.length?12:16;if(clearance(q,rings)<size*.72+.5)continue;const f=fit(q,size,size);if(!f||f.center.normal.y<.999)continue;const y=f.center.y;occupied.push({q,radius:f.radius});const {x,z}=basis(dir,vec(0,1,0));const piece=(w,l,dx,dz,material,lift)=>{const p=move(move(q,dir,dx),n,dz);result.push({material,geometry:box(w,.045,l,vec(p[0],y+lift,p[1]),x,vec(0,1,0),z)});};piece(size,size,0,0,'roofHelipad',.035);for(const d of [-1,1]){piece(.42,size*.86,d*size*.43,0,'roofHelipadMark',.085);piece(size*.86,.42,0,d*size*.43,'roofHelipadMark',.085);piece(.68,size*.42,d*size*.13,0,'roofHelipadMark',.085);}piece(size*.26,.68,0,0,'roofHelipadMark',.085);padPlaced=true;break;}}
  if(segment.roof==='flat'&&['hospital','industrial','warehouse'].includes(plan.kind)){let count=0;for(const q of candidates){if(count>=2)break;if(emit(q,2.2,1.3,'roofTrim',.65))count++;}}
  // Chimneys remain vertical, static and smoke-free. Start near the ridge where possible.
  if(chimney&&segment.roof!=='flat'&&chimneyCount<2){
   const ranked=[...candidates].sort((a,b)=>(sample(b)?.y??0)-(sample(a)?.y??0)||dot(a,dir)-dot(b,dir));
   for(const q of ranked)if(emit(q,.55,.55,'roofChimney',1.25,{vertical:true})){chimneyCount++;break;}
  }
  if(pv)while(pvGroups<groupLimit&&pvCount<pvLimit){
   const group=planSolarArray(segment,sample,occupied,{limit:Math.min(industrial?24:12,pvLimit-pvCount),industrial,preferLandscape:choose('pv-orientation')<(industrial?.75:.35)});
   if(!group)break;
   occupied.push({ring:group.ring});pvGroups++;pvCount+=group.shape.count;
   result.push({material:'roofSolar',geometry:solarArrayGeometry(group),solarModules:group.shape.count,solarGroup:group});
  }
  if(windows&&segment.roof!=='flat')for(const q of candidates){if(windowCount>=4)break;if(choose('window:'+windowCount+':'+q.map(v=>v.toFixed(2)).join(','))>.35)continue;if(emit(q,.72,1.08,'roofWindow',.07))windowCount++;}
 }
 return result;
}
