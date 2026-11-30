// Visual bridge/approach profiles. Never modifies OSM ways or navigation.
import {bounds,GridIndex,lines,polygons,inPolygon,pathLength,pathSample,distance,segmentDistance} from './geometry.js';
import {grade,projectOnRoad} from './road-layout.js';
import {railVisible,gaugeM} from './transit-layout.js';
import {corridor} from './road-network.js';
import {segmentIntersection} from './crossing-builder.js';
export const isBridge=t=>!!t.bridge&&!['no','false','0','proposed','construction'].includes(t.bridge)&&(!t.tunnel||t.tunnel==='no');
const clamp=t=>Math.max(0,Math.min(1,t));
const smooth=t=>{t=clamp(t);return t*t*(3-2*t);};
const mix=(a,b,t)=>a+(b-a)*t;
const covers=(q,rings)=>inPolygon(q,rings)||rings[0].slice(1).some((p,i)=>segmentDistance(q,rings[0][i],p)<.12);
const endpointKey=q=>q.map(v=>Math.round(v*1000)).join(':');
const key=(f,line)=>f.id+'|'+endpointKey(line[0])+'|'+endpointKey(line.at(-1));
const mode=r=>r.f.tags.railway?'rail':r.p?.id==='road.path'?'path':'road';
const pad=(b,n)=>[b[0]-n,b[1]-n,b[2]+n,b[3]+n];
const direction=(r,e)=>{const a=r.line[e?r.line.length-1:0],b=r.line[e?r.line.length-2:1],d=distance(a,b)||1;return [(b[0]-a[0])/d,(b[1]-a[1])/d];};
export function planBridges(roads,environment,features,terrain){
 const entries=[...roads];
 for(const {f,p} of environment)if(p.id==='transit.track'&&railVisible(f.tags))for(const line of lines(f.geometry))entries.push({f,p,line,s:{widthM:gaugeM(f.tags)+1.35,leftM:0,rightM:0}});
 const byKey=new Map(),index=new GridIndex(),ends=new Map(),footprints=new GridIndex();
 for(const f of features)if(f.tags.man_made==='bridge')for(const rings of polygons(f.geometry))footprints.add(bounds(rings[0]),{f,rings});
 for(const r of entries){if(r.line.length<2)continue;const length=pathLength(r.line);if(length<.15)continue;
  const item={...r,length,mode:mode(r),bridge:isBridge(r.f.tags),endLift:[0,0],caps:[true,true],ramps:[null,null],left:r.s.widthM/2+(r.s.leftM||0),right:r.s.widthM/2+(r.s.rightM||0)};
  byKey.set(key(r.f,r.line),item);index.add(pad(bounds(r.line),Math.max(item.left,item.right)),item);
  for(const e of [0,1]){const k=endpointKey(r.line[e?r.line.length-1:0]);(ends.get(k)??ends.set(k,[]).get(k)).push({item,e});}
 }
 const raw=(x,z)=>terrain?.height(x,z,1)??0;
 const bridges=[...byKey.values()].filter(r=>r.bridge).sort((a,b)=>key(a.f,a.line).localeCompare(key(b.f,b.line)));
 for(const b of bridges){
  const mid=pathSample(b.line,b.length/2).p;
  const mapped=footprints.query(mid).filter(o=>covers(mid,o.rings)&&grade(o.f.tags)===grade(b.f.tags)).sort((a,c)=>a.f.id.localeCompare(c.f.id))[0];
  b.mapped=mapped;b.structure=b.f.tags['bridge:structure']??mapped?.f.tags['bridge:structure']??'beam';
  b.wood=b.f.tags.bridge==='boardwalk'||b.f.tags['bridge:material']==='wood'||b.f.tags.surface==='wood';
  b.clearance=b.wood?.4:1.05;
  b.lower=[...new Set(b.line.flatMap((p,i)=>{if(!i)return [];const a=b.line[i-1],m=[(p[0]+a[0])/2,(p[1]+a[1])/2];return index.query(m,distance(a,p)/2+8);} ))].filter(o=>o!==b&&grade(o.f.tags)<grade(b.f.tags));
  for(const o of b.lower){let crosses=false;for(let i=1;i<b.line.length&&!crosses;i++)for(let j=1;j<o.line.length;j++){const hit=segmentIntersection(b.line[i-1],b.line[i],o.line[j-1],o.line[j]);if(hit){const n=projectOnRoad(hit,b.line);if(n.along>.1&&n.along<b.length-.1){crosses=true;break;}}}if(crosses)b.clearance=Math.max(b.clearance,o.mode==='rail'?6.3:o.mode==='road'?5.6:2.7);}
  b.blocked=(q,radius)=>b.lower.some(o=>projectOnRoad(q,o.line)?.d<Math.max(o.left,o.right)+radius);
  b.h0=raw(...b.line[0]);b.h1=raw(...b.line.at(-1));b.caps=[false,false];
 }
 // Exact shared coordinates only; require compatible continuing directions.
 // Bridge-to-bridge joins use the same height; ordinary ways get smooth ramps.
 for(const b of bridges)for(const e of [0,1]){
  const q=b.line[e?b.line.length-1:0],d=direction(b,e);
  const candidates=(ends.get(endpointKey(q))??[]).filter(({item:o,e:i})=>o!==b&&o.mode===b.mode&&(o.bridge?grade(o.f.tags)===grade(b.f.tags):grade(o.f.tags)===0)&&direction(o,i).reduce((s,v,j)=>s+v*d[j],0)<-.8);
  candidates.sort((a,c)=>key(a.item.f,a.item.line).localeCompare(key(c.item.f,c.item.line)));
  if(candidates.length!==1)continue;
  const {item:o,e:i}=candidates[0];
  if(o.bridge){o.caps[i]=false;const h=Math.max(b.clearance,o.clearance);b.endLift[e]=Math.max(b.endLift[e],h);o.endLift[i]=Math.max(o.endLift[i],h);}
  else{
   // Do not lift an entire short approach or an ambiguous junction.
   const len=Math.min(o.length*.85,Math.max(8,b.clearance*(b.mode==='rail'?35:12)));
   if(len<2)continue;
   o.caps[i]=false;
   b.endLift[e]=Math.max(b.endLift[e],b.clearance);
   if(!o.ramps[i]||o.ramps[i].lift<b.clearance)o.ramps[i]={lift:b.clearance,length:len};
  }
 }
 for(const item of byKey.values()){
  if(!item.bridge&&!item.ramps.some(Boolean))continue;
  item.sample=(x,z)=>{
   const n=projectOnRoad([x,z],item.line),s=n?.along??0,len=item.length,ground=raw(x,z);
   if(!item.bridge){let lift=0;for(const e of [0,1]){const a=item.ramps[e];if(a)lift=Math.max(lift,a.lift*(1-smooth((e?len-s:s)/a.length)));}return [lift,ground];}
   const edge=Math.max(.15,Math.min(10,len*.35)),a=smooth(s/edge),b=smooth((len-s)/edge);
   const lift=mix(item.endLift[0],Math.max(item.clearance,item.endLift[0],item.endLift[1]),a)*b+item.endLift[1]*(1-b);
   const chord=mix(item.h0,item.h1,clamp(s/len)),center=raw(...n.p);
   return [lift,mix(ground,Math.max(chord,center),a*b)];
  };
 }
 // A surveyed footprint may carry multiple parallel ways. Share a deck only
 // when the endpoints and height profiles really agree; complex footprints
 // retain their independent carrier decks rather than invent connections.
 const groups=new Map();
 for(const b of bridges){b.deck=corridor(b.line,b.left+.12,b.right+.12,[false,false]);if(b.mapped)(groups.get(b.mapped.f.id)??groups.set(b.mapped.f.id,[]).get(b.mapped.f.id)).push(b);}
 for(const members of groups.values()){
  const leader=members[0],rings=leader.mapped.rings;
  if(!members.every(b=>b.mode===leader.mode&&b.line.every(q=>covers(q,rings))))continue;
  const aligned=members.every(b=>{
   const a=projectOnRoad(b.line[0],leader.line),c=projectOnRoad(b.line.at(-1),leader.line);
   if(!a||!c||Math.abs(a.along-c.along)<leader.length-.3||Math.abs(b.length-leader.length)>.4)return false;
   return [b.line[0],b.line.at(-1)].every(q=>{const h=b.sample(...q),j=leader.sample(...q);return Math.abs(h[0]-j[0])<.025&&Math.abs(h[1]-j[1])<.025;});
  });
  if(!aligned)continue;
  leader.deck=[rings];leader.structure=leader.mapped.f.tags['bridge:structure']??leader.structure;
  // Outer railing extent from the mapped footprint, not each carriageway.
  for(const q of rings[0]){const n=projectOnRoad(q,leader.line),d=(q[0]-n.p[0])*(-n.dir[1])+(q[1]-n.p[1])*n.dir[0];leader.left=Math.max(leader.left,-d);leader.right=Math.max(leader.right,d);}
  for(const b of members.slice(1)){b.sample=leader.sample;b.sharedDeck=leader.f.id;}
  const blockers=members.map(b=>b.blocked);leader.blocked=(q,r)=>blockers.some(fn=>fn(q,r));
 }
 const approaches=[...byKey.values()].filter(r=>!r.bridge&&r.ramps.some(Boolean));
 return {bridges:bridges.filter(b=>!b.sharedDeck),approaches,get:(f,line)=>byKey.get(key(f,line)),attach:r=>{const p=byKey.get(key(r.f,r.line));if(p?.sample)r.bridgeCaps=p.caps;return p;}};
}
