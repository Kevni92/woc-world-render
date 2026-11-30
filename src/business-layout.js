// POI classification is independent of the building/land render profile.
import {businessTypes,businessType,functionalFacility} from './facility-types.js';
import {bounds,polygons,points,inPolygon,segmentDistance,GridIndex} from './geometry.js';
import {projectOnRoad,grade} from './road-layout.js';
import {buildingStyle} from './classifier.js';
export {businessTypes,businessType};
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const move=(q,d,s)=>[q[0]+d[0]*s,q[1]+d[1]*s];
const source=id=>id.split(':').slice(0,2).join(':');
const center=r=>{const b=bounds(r[0]);const q=[(b[0]+b[2])/2,(b[1]+b[3])/2];if(inPolygon(q,r))return q;for(let i=1;i<r[0].length;i++){const a=r[0][i-1],c=r[0][i],m=[(a[0]+c[0])/2,(a[1]+c[1])/2],d=dist(a,c);if(d<.01)continue;for(const sign of [-1,1]){const p=move(m,[-(c[1]-a[1])/d,(c[0]-a[0])/d],sign*.05);if(inPolygon(p,r))return p;}}return r[0][0];};
const area=r=>Math.abs(r[0].slice(1).reduce((s,b,i)=>s+r[0][i][0]*b[1]-b[0]*r[0][i][1],0))/2;
const edgeDist=(q,r)=>Math.min(...r[0].slice(1).map((b,i)=>segmentDistance(q,r[0][i],b)));
const nameKey=t=>(t.name??t.brand??'').trim().toLowerCase();
function facade(b,q,roads){
 const r=b.rings[0];let best=null;
 for(let i=1;i<r.length;i++){const a=r[i-1],c=r[i],len=dist(a,c);if(len<2)continue;const d=[(c[0]-a[0])/len,(c[1]-a[1])/len],mid=move(a,d,len/2);let n=[-d[1],d[0]];if(inPolygon(move(mid,n,.15),b.rings))n=n.map(v=>-v);
  let nearest=Infinity;for(const road of roads.query(mid,40)){if(grade(road.f.tags)!==0)continue;const p=projectOnRoad(mid,road.line);if(p&&((p.p[0]-mid[0])*n[0]+(p.p[1]-mid[1])*n[1])>0)nearest=Math.min(nearest,p.d);}
  const score=dist(mid,q)*.45+Math.min(60,nearest)+(len<3?10:0);
  if(!best||score<best.score)best={a,d,n,len,mid,index:i,score};
 }return best;
}
export function layoutBusinesses(features,environment,roadEntries,ownedIds,buildingPlan=null){
 const buildings=new GridIndex(),roads=new GridIndex();
 for(const {f,p} of environment)if(p.family==='building')for(const [i,rings] of polygons(f.geometry).entries()){if(['roof','shed','garage','garages'].includes(f.tags.building))continue;const b={f,p,rings,part:i,q:center(rings),area:area(rings)};buildings.add(bounds(rings[0]),b);}
 for(const r of roadEntries){const b=bounds(r.line);roads.add(b,r);}
 const candidates=[];
 for(const f of features){const type=businessType(f.tags);if(!type||Number(f.tags.layer)<0||f.tags.location==='underground')continue;const rings=polygons(f.geometry)[0],q=points(f.geometry)[0]??(rings&&center(rings));if(!q)continue;
  const nearby=buildings.query(q,3);let matches=nearby.filter(b=>b.f.id===f.id||inPolygon(q,b.rings)||edgeDist(q,b.rings)<.08);
  if(!matches.length&&rings){const bb=bounds(rings[0]),c=[(bb[0]+bb[2])/2,(bb[1]+bb[3])/2];matches=buildings.query(c,Math.hypot(bb[2]-bb[0],bb[3]-bb[1])/2).filter(b=>inPolygon(b.q,rings));}
  matches.sort((a,b)=>Number(b.f.id===f.id)-Number(a.f.id===f.id)||(type.id==='hospital'&&rings?b.area-a.area:a.area-b.area)||dist(q,a.q)-dist(q,b.q)||a.f.id.localeCompare(b.f.id));
  const b=matches[0]??null,edge=b&&facade(b,q,roads);candidates.push({f,type,q,b,edge,rings,functional:!!functionalFacility(f.tags)});
 }
 // Deduplicate only near, named copies of the same kind or multipart representations of the same source.
 const ordered=candidates.sort((a,b)=>Number(b.functional)-Number(a.functional)||Number(!a.rings)-Number(!b.rings)||a.f.id.localeCompare(b.f.id)),unique=[];
 for(const x of ordered){if(unique.some(o=>o.type.id===x.type.id&&(source(o.f.id)===source(x.f.id)||(!x.functional&&o.functional&&((o.b&&x.b&&o.b.f.id===x.b.f.id)||(o.rings&&inPolygon(x.q,o.rings))))||(nameKey(o.f.tags)&&nameKey(o.f.tags)===nameKey(x.f.tags)&&dist(o.q,x.q)<12&&(!o.b||!x.b||o.b.f.id===x.b.f.id)))))continue;unique.push(x);}
 const slots=new Map();for(const x of unique){if(!x.edge)continue;const k=x.b.f.id+':'+x.b.part+':'+x.edge.index;(slots.get(k)??slots.set(k,[]).get(k)).push(x);}
 const result=[];
 for(const x of unique){if(!ownedIds.has(x.f.id))continue;const {f,type,q,b,edge}=x;let sign=null,position=q,buildingHeight=0;
  if(b){buildingHeight=buildingPlan?.(b.f,b.part)?.heightM??buildingStyle(b.f.tags,b.p).heightM;}
  if(edge){const group=slots.get(b.f.id+':'+b.part+':'+edge.index).sort((a,b)=>a.f.id.localeCompare(b.f.id)),n=group.length,i=group.indexOf(x),slot=edge.len/n,w=Math.min(type.sign.length*.34+.65,6,slot-.30),h=Math.min(.76,buildingHeight*.22);
   if(w>=1.15&&h>=.32){const p=move(edge.a,edge.d,slot*(i+.5));position=move(p,edge.n,.12);sign={position,direction:edge.d,normal:edge.n,width:w,height:h,y:['fire','warehouse','industrial','hospital'].includes(type.facade)?Math.min(buildingHeight*.80,type.facade==='hospital'?3.6:4.2):Math.min(buildingHeight*.68,2.9),facade:type.facade};}}
  result.push({id:f.id,type:type.id,label:type.label,signText:type.sign,name:f.tags.name??f.tags.brand??type.label,brand:f.tags.brand??null,tags:{...f.tags},position:[...q],displayPosition:[...position],buildingId:b?.f.id??null,roofPosition:b?[...b.q]:[...q],roofRings:b?b.rings.map(r=>r.map(p=>[...p])):null,buildingHeight,sign,overview:type.overview,source:'osm',classificationBasis:x.functional?'function':'building'});
 }
 return result;
}
