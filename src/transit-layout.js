// Visual transport infrastructure only. No routing connections are created.
import {lines,points,polygons,pathLength,pathSample,stroke,flat,rectangle,bounds,GridIndex,inPolygon} from './geometry.js';
import {grade,projectOnRoad,motorRoad} from './road-layout.js';
import {metres} from './classifier.js';
import {projectBridgeGeometry} from './bridge-builder.js';
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const move=(q,d,s)=>[q[0]+d[0]*s,q[1]+d[1]*s];
const normal=d=>[-d[1],d[0]];
export const railVisible=t=>grade(t)>=0&&(!t.tunnel||t.tunnel==='no')&&t.disused!=='yes'&&t.abandoned!=='yes';
export function gaugeM(tags){const v=String(tags.gauge??'').split(';')[0];return /^\d+$/.test(v)&&Number(v)>=500&&Number(v)<=2000?Number(v)/1000:tags.railway==='narrow_gauge'?1:1.435;}
function anchor(g){const q=points(g)[0];if(q)return q;const r=polygons(g)[0];if(r){const b=bounds(r[0]),p=[(b[0]+b[2])/2,(b[1]+b[3])/2];return inPolygon(p,r)?p:r[0][0];}const l=lines(g)[0];return l?pathSample(l,pathLength(l)/2)?.p:null;}
const source=id=>id.split(':').slice(0,2).join(':');
const priority=f=>polygons(f.geometry).length?0:points(f.geometry).length?1:2;
function nearest(q,entries,predicate=()=>true,max=25){let best=null;for(const e of entries){if(!predicate(e))continue;const n=projectOnRoad(q,e.line);if(n&&n.d<=max&&(!best||n.d<best.d))best={...n,e};}return best;}
export function railIndex(environment){const index=new GridIndex();for(const {f,p} of environment)if(p.id==='transit.track'&&railVisible(f.tags))for(const line of lines(f.geometry)){const b=bounds(line);index.add([b[0]-3,b[1]-3,b[2]+3,b[3]+3],{f,line});}return index;}
export function transitAnchor(g){return anchor(g);}
export function renderTransit({known,environment,ownedIds,roads,batches,stats,put,blocked,rails,bridgePlan=null,terrain=null,overview=()=>{},location=()=>{}}){
 const all=environment.filter(x=>x.p.family==='transit'), own=known.filter(x=>x.p.family==='transit');
 const trackNear=(q,max=3)=>nearest(q,rails.query(q,max),e=>grade(e.f.tags)===0,max);
 const roadIndex=new GridIndex(),order=new Map();
 for(const [i,r] of roads.entries()){if(grade(r.f.tags)!==0)continue;roadIndex.add(bounds(r.line),r);order.set(r,i);}
 const roadNear=(q,max=25,foot=false)=>nearest(q,roadIndex.query(q,max).sort((a,b)=>order.get(a)-order.get(b)),e=>foot||motorRoad(e),max);
 const batch=(group,key,g)=>batches[group].add('transit.'+key,g);
 const box=(key,q,y,w,h,l,dir=[1,0])=>put(key,q,y,w,h,l,Math.atan2(-dir[1],dir[0]));
 const mark=(group,key,q,w,l,y,dir=[1,0])=>batch(group,key,rectangle(q,dir,w,l,y));
 const sameSource=(f,p)=>source(f.id)===source(p.id);
 const stops=all.filter(x=>x.p.id==='transit.bus').map(x=>({...x,q:anchor(x.f.geometry)})).filter(x=>x.q);
 const winner=x=>!stops.some(o=>o.f.id!==x.f.id&&(sameSource(x.f,o.f)||(dist(x.q,o.q)<2.5&&x.f.tags.name&&x.f.tags.name===o.f.tags.name&&String(x.f.tags.ref??'')===String(o.f.tags.ref??'')))&&(priority(o.f)<priority(x.f)||priority(o.f)===priority(x.f)&&o.f.id<x.f.id));
 for(const {f,p} of own){
  if(p.id==='transit.track'&&railVisible(f.tags)){for(const line of lines(f.geometry)){const base=grade(f.tags)*4,g=gaugeM(f.tags),len=pathLength(line);if(len<.15)continue;stats.transitTracks++;const plan=bridgePlan?.get(f,line),project=g=>projectBridgeGeometry(g,plan,terrain,base);overview(line,base+.58,plan?.sample?plan:null);
   batch('rail','ballast',project(stroke(line,g+1.35,base+.19,0,plan?.caps)));batch('rail','track',project(stroke(line,.20,base+.49,-g/2,plan?.caps)));batch('rail','track',project(stroke(line,.20,base+.49,g/2,plan?.caps)));
   for(let d=.4;d<len;d+=.65){const s=pathSample(line,d);if(!s)continue;const r=base?null:roadNear(s.p,12,true);if(r&&r.d<r.e.s.widthM/2+.5)continue;batch('railDetails','sleeper',project(rectangle(s.p,s.dir,g+1,.23,base+.42)));}
  }}
  if(p.id==='transit.platform'&&railVisible(f.tags)){const q=anchor(f.geometry);if(!q)continue;stats.railPlatforms++;const y=grade(f.tags)*4+.70;for(const r of polygons(f.geometry))batch('rail','platform',flat(r,y));for(const l of lines(f.geometry))if(!polygons(f.geometry).length&&!all.some(o=>o.p.id===p.id&&sameSource(f,o.f)&&polygons(o.f.geometry).length))batch('rail','platform',stroke(l,2.4,y));}
  if(p.id==='transit.station'||p.id==='transit.bus_station'){const q=anchor(f.geometry);if(!q||!railVisible(f.tags))continue;if(p.id==='transit.station')stats.railStations++;
   const key=p.id==='transit.station'?'station':'bus_station';location({id:f.id,kind:key,name:f.tags.name??(key==='station'?'Bahnhof':'Busbahnhof'),position:q});for(const r of polygons(f.geometry))batch('rail',key,flat(r,.185));
   mark('transitStations',key,q,5,5,.80);mark('transitStations','fixture',q,2,2,.81);box(key,q,2.1,1.8,2.6,.6);
  }
  if(p.id==='transit.bus'){const x=stops.find(o=>o.f.id===f.id);if(!x||!winner(x)||!railVisible(f.tags))continue;let q=x.q;const r=roadNear(q);if(!r)continue;const dir=r.dir,n=normal(dir),side=(q[0]-r.p[0])*n[0]+(q[1]-r.p[1])*n[1];if(Math.abs(side)<.3)continue;
   if(r.d<r.e.s.widthM/2+.45)q=move(r.p,n,Math.sign(side)*(r.e.s.widthM/2+.6));
   stats.busStops++;location({id:f.id,kind:'bus',name:f.tags.name??'Bushaltestelle',position:q});mark('transitStops','bus',q,1.7,2.8,.54,dir);box('fixture',q,1.4,.12,2.8,.12);box('bus',q,2.7,.64,.65,.16,dir);
   const clear=!blocked(q,1.5)&&r.d<20; if(clear&&f.tags.shelter==='yes'){const s=move(q,dir,1.7);box('fixture',s,2.45,3,.14,1.45,dir);for(const k of [-1,1])box('fixture',move(s,dir,k*1.35),1.25,.12,2.5,.12,dir);}
   if(clear&&f.tags.bench==='yes')box('fixture',move(q,dir,-1.3),.55,1.6,.15,.45,dir);
  }
  if(p.id==='transit.crossing'){const q=anchor(f.geometry);if(!q)continue;const tr=trackNear(q,.12),r=roadNear(q,.20,true);if(!tr||!r||Math.abs(tr.dir[0]*r.dir[0]+tr.dir[1]*r.dir[1])>.94)continue;stats.railCrossings++;
   const g=gaugeM(tr.e.f.tags),w=r.e.s.widthM;mark('rail','crossing',q,g+1,w+.4,r.e.levels.asphalt+.008,tr.dir);
   // One surface per mapped crossing node; controls only for mapped attributes.
   const peers=all.filter(o=>o.p.id===p.id&&o.f.id<f.id&&points(o.f.geometry).some(a=>dist(a,q)<14&&projectOnRoad(a,r.e.line)?.d<.2));if(peers.length)continue;location({id:f.id,kind:'crossing',name:f.tags.name??'Bahnübergang',position:q});
   for(const sign of [-1,1]){const a=move(move(q,r.dir,sign*(g/2+3)),normal(r.dir),sign*(w/2+.55));if(f.tags['crossing:light']==='yes'){box('fixture',a,1.2,.12,2.4,.12);box('warning',a,2.5,.42,.55,.24,r.dir);}if(f.tags['crossing:saltire']==='yes'){box('fixture',a,1.3,.12,2.6,.12);box('crossing',a,2.75,.85,.23,.15,r.dir);}if(['full','half','double_half','yes'].includes(f.tags['crossing:barrier'])){box('fixture',a,.55,.38,1.1,.38);box('warning',a,1.8,.12,2.7,.12);}}
  }
 }
}

/** Data-only catalog from the same owned/context features; no mesh generation. */
export function collectTransitLocations({known,environment,roads}){
 const all=environment.filter(x=>x.p.family==='transit'),own=known.filter(x=>x.p.family==='transit'),rails=railIndex(environment),result=[];
 const ri=new GridIndex(),order=new Map();for(const [i,r] of roads.entries())if(grade(r.f.tags)===0){ri.add(bounds(r.line),r);order.set(r,i);}
 const roadNear=(q,max=25,foot=false)=>nearest(q,ri.query(q,max).sort((a,b)=>order.get(a)-order.get(b)),e=>foot||motorRoad(e),max);
 const stops=all.filter(x=>x.p.id==='transit.bus').map(x=>({...x,q:anchor(x.f.geometry)})).filter(x=>x.q);
 const winner=x=>!stops.some(o=>o.f.id!==x.f.id&&(source(x.f.id)===source(o.f.id)||(dist(x.q,o.q)<2.5&&x.f.tags.name&&x.f.tags.name===o.f.tags.name&&String(x.f.tags.ref??'')===String(o.f.tags.ref??'')))&&(priority(o.f)<priority(x.f)||priority(o.f)===priority(x.f)&&o.f.id<x.f.id));
 for(const {f,p} of own){
  let q=anchor(f.geometry),kind=null;if(!q)continue;
  if(['transit.station','transit.bus_station'].includes(p.id)&&railVisible(f.tags))kind=p.id.split('.')[1];
  if(p.id==='transit.bus'){const x=stops.find(o=>o.f.id===f.id);if(!x||!winner(x)||!railVisible(f.tags))continue;const r=roadNear(q);if(!r)continue;const n=normal(r.dir),side=(q[0]-r.p[0])*n[0]+(q[1]-r.p[1])*n[1];if(Math.abs(side)<.3)continue;if(r.d<r.e.s.widthM/2+.45)q=move(r.p,n,Math.sign(side)*(r.e.s.widthM/2+.6));kind='bus';}
  if(p.id==='transit.crossing'){const tr=nearest(q,rails.query(q,.12),e=>grade(e.f.tags)===0,.12),r=roadNear(q,.20,true);if(!tr||!r||Math.abs(tr.dir[0]*r.dir[0]+tr.dir[1]*r.dir[1])>.94)continue;if(all.some(o=>o.p.id===p.id&&o.f.id<f.id&&points(o.f.geometry).some(a=>dist(a,q)<14&&projectOnRoad(a,r.e.line)?.d<.2)))continue;kind='crossing';}
  if(kind)result.push({id:f.id,kind,name:f.tags.name??({station:'Bahnhof',bus_station:'Busbahnhof',bus:'Bushaltestelle',crossing:'Bahnübergang'})[kind],position:q});
 }return result;
}
