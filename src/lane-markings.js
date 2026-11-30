import {grade,projectOnRoad,lanePlan,signalApproaches,turnArrows,motorRoad} from './road-layout.js';
import {crossingClearance} from './crossing-builder.js';
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1],move=(p,d,n)=>[p[0]+d[0]*n,p[1]+d[1]*n],normal=d=>[-d[1],d[0]];
const offset=(p,d,n)=>move(p,normal(d),n);
export const DEFAULT_MARKINGS={widthM:.12,dashM:3,gapM:6,clearanceM:1.2,residentialMinWidthM:5.6,residentialMinLengthM:35};
export function markingPolicy(r,length,options={}){
 const t=r.f.tags,s=r.s,c={...DEFAULT_MARKINGS,...options};
 if(!motorRoad(r)||t.lane_markings==='no'||['unpaved','gravel','ground','dirt','sand','fine_gravel','compacted'].includes(s.surface))return false;
 if(t.lane_markings==='yes')return true;
 if(['living_street','service','track'].includes(t.highway))return false;
 if(t.highway==='residential')return Number(t.lanes)>1||s.widthM>=c.residentialMinWidthM&&length>=c.residentialMinLengthM;
 return s.markings||Number(t.lanes)>1||['unclassified','tertiary','secondary','primary','trunk','motorway'].includes(t.highway);
}
export const overlaps=(a,b,intervals)=>intervals.some(r=>Math.min(a,b)<r.to&&Math.max(a,b)>r.from);
export function reservations(crossings){const map=new Map();for(const c of crossings){const range=crossingClearance(c);if(range)(map.get(c.road)??map.set(c.road,[]).get(c.road)).push(range);}return map;}
export function trafficControls(network,features,crossings,pathSample){
 const reserved=reservations(crossings),result=[],seen=new Set();
 for(const f of features.filter(f=>f.tags.highway==='traffic_signals').sort((a,b)=>a.id.localeCompare(b.id))){
  const pts=f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.type==='MultiPoint'?f.geometry.coordinates:[];
  for(const q of pts){const candidates=network.query([q[0]-18,q[1]-18,q[0]+18,q[1]+18]);for(const a of signalApproaches(q,f.tags,candidates)){
   const r=a.r,n=projectOnRoad(a.p,r.line);if(!n)continue;
   const sign=dot(n.dir,a.dir)>=0?1:-1;
   const others=candidates.filter(o=>o!==r&&motorRoad(o)&&grade(o.f.tags)===grade(r.f.tags)).map(o=>({o,n:projectOnRoad(a.p,o.line)})).filter(x=>x.n&&x.n.d<.15&&Math.abs(dot(x.n.dir,a.dir))<.8);
   const setback=others.length?Math.max(...others.map(x=>x.o.s.widthM/2))+1.8:0;
   let at=n.along-sign*setback;
   // Stop before the near edge of the pedestrian crossing, not inside the crossing.
   for(const c of reserved.get(r)??[]){if(c.to<n.along-12||c.from>n.along+12)continue;if(sign===1&&c.to>=at-1&&c.from<=n.along+2)at=Math.min(at,c.from-.7);if(sign===-1&&c.from<=at+1&&c.to>=n.along-2)at=Math.max(at,c.to+.7);}
   if(at<.1||at>n.length-.1)continue;const sample=pathSample(r.line,at);if(!sample)continue;
   const dir=sample.dir.map(v=>v*sign),p=sample.p,lanes=lanePlan(r.f.tags,r.s),count=sign===1?lanes.forward:lanes.backward,width=lanes.one?r.s.widthM:count>0?count*lanes.width:r.s.widthM/2;
   const center=offset(p,dir,r.s.widthM/2-width/2),pos=offset(p,dir,r.s.widthM/2+.55);
   const id=r.f.id+'|'+Math.round(p[0]*2)+'|'+Math.round(p[1]*2)+'|'+sign;if(seen.has(id))continue;seen.add(id);
   (reserved.get(r)??reserved.set(r,[]).get(r)).push({from:at-1.1,to:at+1.1});
   result.push({id:f.id,r,p,dir,width,center,pos,at,sign});
  }}
 }
 return {reserved,controls:result};
}
export function lineMarkings(r,length,pathSample,clear,reserved,options={}){
 const c={...DEFAULT_MARKINGS,...options},lanes=lanePlan(r.f.tags,r.s),result=[];
 if(!markingPolicy(r,length,c)||lanes.n<2||lanes.width<1.5)return result;
 for(let i=1;i<lanes.n;i++){const off=-r.s.widthM/2+i*lanes.width;for(let d=2;d+c.dashM<length-1;d+=c.dashM+c.gapM){const end=d+c.dashM;if(overlaps(d-.15,end+.15,reserved))continue;const samples=[];for(let j=0;j<=Math.ceil(c.dashM/.75);j++){const q=pathSample(r.line,d+(end-d)*j/Math.ceil(c.dashM/.75));if(!q)break;samples.push({p:offset(q.p,q.dir,off),center:q.p});}if(samples.length<2||samples.some(q=>!clear(q.p,r)||!clear(q.center,r)))continue;result.push({line:samples.map(q=>q.p),width:c.widthM});}}
 return result;
}
export function arrowPositions(r,length,pathSample,clear,reserved){
 if(!motorRoad(r)||r.f.tags.lane_markings==='no'||length<8)return [];
 const out=[];for(const arrow of turnArrows(r.f.tags,r.s)){const sign=arrow.sign;for(let distance=Math.min(8,length*.38);distance<=Math.min(36,length-2.5);distance+=2){const at=sign===1?length-distance:distance;if(at<2||at>length-2||overlaps(at-2,at+2,reserved.filter(x=>x.laneOffset===undefined||Math.abs(x.laneOffset-arrow.offset)<.2)))continue;const q=pathSample(r.line,at);if(!q)continue;const p=offset(q.p,q.dir,arrow.offset),dir=q.dir.map(v=>v*sign);if([p,move(p,dir,1.6),move(p,dir,-1.6)].some(p=>!clear(p,r)))continue;out.push({...arrow,p,dir,at});reserved.push({from:at-2,to:at+2,laneOffset:arrow.offset});break;}}
 return out;
}
