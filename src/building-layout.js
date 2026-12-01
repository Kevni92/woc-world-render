// Deterministic building plans. All inferred properties are visual only.
import {facilityArchitecture,functionalFacility} from './facility-types.js';
import {metres} from './classifier.js';
import {projectOnRoad,grade,motorRoad} from './road-layout.js';
import {bounds,polygons,points,inPolygon,segmentDistance,GridIndex,rand,nearestSegment} from './geometry.js';

export const buildingDefaults={seed:'woc-v2',contextRadiusM:150,archetypes:{
  outbuilding:{levels:[1,1],storeyM:2.6,roofs:['flat','skillion']},
  house:{levels:[1,2],storeyM:2.9,roofs:['gabled','gabled','hipped','skillion']},
  villa:{levels:[1,3],storeyM:3.1,roofs:['hipped','gabled','hipped']},
  apartments:{levels:[2,5],storeyM:3,roofs:['gabled','flat','hipped']},
  commercial:{levels:[1,3],storeyM:3.6,roofs:['flat','flat','skillion']},
  industrial:{levels:[1,1],storeyM:5,roofs:['flat','gabled','skillion']},
  church:{levels:[1,1],storeyM:7,roofs:['gabled']},
  tower:{levels:[1,1],storeyM:12,roofs:['hipped']},
  fire_station:{"levels":[1,2],"storeyM":4.7,"roofs":["flat","gabled","flat"]},
  police:{"levels":[2,3],"storeyM":3.4,"roofs":["flat","hipped","gabled"]},
  doctor:{"levels":[1,3],"storeyM":3.2,"roofs":["flat","hipped","gabled"]},
  hospital:{"levels":[2,5],"storeyM":3.8,"roofs":["flat","flat","flat","hipped"]},
  bank:{"levels":[1,3],"storeyM":3.5,"roofs":["flat","hipped","gabled"]},
  warehouse:{"levels":[1,1],"storeyM":6.2,"roofs":["flat","flat","skillion"]},
  castle:{levels:[2,3],storeyM:4.5,roofs:['hipped','flat','gabled']},
  castle_ruin:{levels:[1,2],storeyM:3.4,roofs:['flat']},
  school:{levels:[2,3],storeyM:3.6,roofs:['flat','gabled']},
  university:{levels:[2,4],storeyM:3.8,roofs:['flat','hipped']},
  gym:{"levels":[1,2],"storeyM":4,"roofs":["flat","flat","skillion"]}
}};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const move=(a,d,s)=>[a[0]+d[0]*s,a[1]+d[1]*s];
const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
const count=v=>typeof v==='string'&&/^\d+$/.test(v)&&Number(v)>0&&Number(v)<=100?Number(v):null;
const ringArea=r=>Math.abs(r.slice(1).reduce((s,b,i)=>s+r[i][0]*b[1]-b[0]*r[i][1],0))/2;
export const footprintArea=r=>Math.max(0,ringArea(r[0])-r.slice(1).reduce((s,h)=>s+ringArea(h),0));
const center=r=>{const b=bounds(r[0]);return [(b[0]+b[2])/2,(b[1]+b[3])/2];};
const roofName=v=>({gable:'gabled',gabled:'gabled',hipped:'hipped',flat:'flat',skillion:'skillion',pyramidal:'hipped','half-hipped':'hipped'})[v];
export const specialKind=t=>t.building&&(t.building==='castle'||t.historic==='castle'||t.historic==='ruins')?(t.ruins==='yes'||t.ruins==='true'||t.historic==='ruins'?'castle_ruin':'castle'):['school','university','college'].includes(t.building)?(t.building==='school'?'school':'university'):['yes','public','civic','commercial'].includes(t.building)&&['school','university','college'].includes(t.amenity)?(t.amenity==='school'?'school':'university'):['church','chapel','cathedral'].includes(t.building)?'church':t.building==='tower'||['tower','water_tower','lighthouse'].includes(t.man_made)?'tower':null;
export function buildingFootprints(f){
 const real=polygons(f.geometry);if(real.length)return real;
 if(specialKind(f.tags)!=='tower')return [];
 const w=metres(f.tags.width)??(f.tags.man_made==='water_tower'?5:3),r=clamp(w/2,.7,12);
 return points(f.geometry).map(([x,z])=>[[[x-r,z-r],[x+r,z-r],[x+r,z+r],[x-r,z+r],[x-r,z-r]]]);
}
export function footprintAxes(rings,tags={}){
 const r=rings[0];let dir=[1,0],best=0;
 for(let i=1;i<r.length;i++){const a=r[i-1],b=r[i],l=dist(a,b);if(l>best){best=l;dir=[(b[0]-a[0])/l,(b[1]-a[1])/l];}}
 const compass={N:0,NE:45,E:90,SE:135,S:180,SW:225,W:270,NW:315};const value=tags['roof:direction'],angle=compass[value]??(typeof value==='string'&&/^\d+(\.\d+)?$/.test(value)?Number(value):NaN);
 // OSM roof:direction is downhill, measured clockwise from north.
 if(Number.isFinite(angle)){const a=angle*Math.PI/180;dir=[Math.cos(a),Math.sin(a)];}
 else if(tags['roof:orientation']==='across')dir=[-dir[1],dir[0]];
 const n=[-dir[1],dir[0]],uv=r.map(q=>[q[0]*dir[0]+q[1]*dir[1],q[0]*n[0]+q[1]*n[1]]);
 const u=uv.map(q=>q[0]),v=uv.map(q=>q[1]),loU=Math.min(...u),hiU=Math.max(...u),loV=Math.min(...v),hiV=Math.max(...v);
 return {dir,n,loU,hiU,loV,hiV,length:hiU-loU,width:hiV-loV};
}
function basicClass(f,p,area){
 const t=f.tags,b=t.building,s=specialKind(t);if(s)return s;
 if(['garage','garages','shed','greenhouse','roof','hut','carport','kiosk'].includes(b))return 'outbuilding';
 const facility=facilityArchitecture(t);if(facility)return facility;
 if(area<26)return 'outbuilding';
 if(b==='villa'||t.historic==='manor')return 'villa';
 if(['industrial','warehouse','factory','hangar','barn','stable','farm_auxiliary'].includes(b))return 'industrial';
 if(['apartments','dormitory','hotel'].includes(b))return 'apartments';
 if(p.id==='building.commercial'||p.id==='building.special')return 'commercial';
 if(['residential','yes'].includes(b)&&area>260)return 'apartments';
 return 'house';
}
const median=a=>{const s=[...a].sort((a,b)=>a-b),i=Math.floor(s.length/2);return s.length?(s[i]+s[(s.length-1)>>1])/2:null;};
export function createBuildingPlanner(environment,config={},features=environment.map(e=>e.f)){
 const settings={...buildingDefaults,...config.buildingGeometry},archetypes={...buildingDefaults.archetypes,...settings.archetypes};
 const radius=settings.contextRadiusM,buildingIndex=new GridIndex(),land=new GridIndex(),entries=new Map(),plans=new Map(),facilityPoints=new GridIndex(),sites=new GridIndex();
 for(const {f,p} of environment)if(['area.castle_site','area.school'].includes(p.id))for(const rings of polygons(f.geometry))sites.add(bounds(rings[0]),{rings,t:f.tags,id:p.id});
 for(const f of features){const t=functionalFacility(f.tags);if(!t||t.group!=='facility')continue;for(const q of points(f.geometry))facilityPoints.add([q[0],q[1],q[0],q[1]],{q,type:t.id});}
 for(const {f,p} of environment){
  if(p.family==='building')for(const [part,rings] of buildingFootprints(f).entries()){
   const q=center(rings),area=footprintArea(rings);let kind=basicClass(f,p,area);if(['yes','public','civic','commercial'].includes(f.tags.building)){const matches=sites.query(q).filter(s=>inPolygon(q,s.rings)&&rings[0].slice(0,-1).every(v=>inPolygon(v,s.rings)));if(matches.length===1){const s=matches[0];if(s.id==='area.castle_site')kind=s.t.ruins==='yes'||s.t.historic==='ruins'?'castle_ruin':'castle';else if(area>=80)kind=s.t.amenity==='school'?'school':'university';}}if(!facilityArchitecture(f.tags)&&['yes','commercial','public','civic','office','retail','service'].includes(f.tags.building)&&['house','commercial','apartments'].includes(kind)){const b=bounds(rings[0]),near=facilityPoints.query(q,Math.hypot(b[2]-b[0],b[3]-b[1])/2),inside=[...new Set(near.filter(o=>inPolygon(o.q,rings)).map(o=>o.type))];if(inside.length===1&&['hospital','police','fire_station'].includes(inside[0])&&area>=(inside[0]==='hospital'?220:90))kind=inside[0];}const entry={f,p,part,rings,q,area,kind};entries.set(f.id+':'+part,entry);buildingIndex.add(bounds(rings[0]),entry);
  }else if(p.family==='area'&&['area.residential','area.commercial','area.industrial'].includes(p.id))for(const rings of polygons(f.geometry))land.add(bounds(rings[0]),{rings,id:p.id});
 }
 const plan=(f,part=0)=>{
  const key=f.id+':'+part;if(plans.has(key))return plans.get(key);const e=entries.get(key);if(!e)return null;
  const {p,rings,q,area}=e,t=f.tags,seed=settings.seed+':'+key,random=k=>rand(seed+':'+k);
  // A mapped polygon takes precedence over a tower node on the same structure.
  if(!polygons(f.geometry).length&&buildingIndex.query(q,2).some(o=>o.f.id!==f.id&&polygons(o.f.geometry).length&&inPolygon(q,o.rings))){plans.set(key,null);return null;}
  const nearby=buildingIndex.query(q,radius).filter(o=>o.f.id!==f.id&&dist(q,o.q)<=radius);
  const residential=nearby.filter(o=>['house','villa','apartments'].includes(o.kind));
  const localArea=median(residential.map(o=>o.area)),closest=Math.min(Infinity,...residential.map(o=>dist(q,o.q)));
  let kind=e.kind;
  if(kind==='house'&&['house','detached','yes'].includes(t.building)&&area>=180&&residential.length>=4&&area>=1.65*localArea&&closest>=18&&random('villa')<.7)kind='villa';
  const a=archetypes[kind],explicitHeight=metres(t.height),explicitLevels=count(t['building:levels']),roofLevels=count(t['roof:levels']),explicitRoofHeight=metres(t['roof:height']),axes=footprintAxes(rings,t);
  const relevant=nearby.filter(o=>kind==='house'||kind==='villa'||kind==='apartments'?['house','villa','apartments'].includes(o.kind):o.kind===kind);
  const samples=relevant.map(o=>count(o.f.tags['building:levels'])??(metres(o.f.tags.height)?Math.max(1,Math.round((metres(o.f.tags.height)-(metres(o.f.tags['roof:height'])??2))/3)):null)).filter(v=>v!==null);
  const med=median(samples),urban=land.query(q).some(o=>o.id==='area.commercial'&&inPolygon(q,o.rings));
  let [lo,hi]=a.levels;
  if(kind==='apartments'&&!urban&&residential.length<12)hi=Math.min(hi,3);
  if(med!==null&&samples.length>=2&&!['church','tower','industrial','warehouse','outbuilding','hospital','fire_station'].includes(kind)){hi=Math.max(lo,Math.min(hi,Math.floor(med+1)));lo=Math.min(hi,Math.max(lo,Math.ceil(med-1)));}
  if(kind==='commercial'&&area>450&&!explicitLevels)lo=hi=1;
  let levels=explicitLevels??(lo+Math.floor(random('levels')*(hi-lo+1)));
  const storey=a.storeyM*(.95+random('storey')*.1);
  let roof=roofName(t['roof:shape']);
  if(!roof){const choices=[...a.roofs];for(const o of [...relevant].sort((a,b)=>a.f.id.localeCompare(b.f.id)||a.part-b.part)){const v=roofName(o.f.tags['roof:shape']);if(v&&a.roofs.includes(v))choices.push(v);}roof=choices[Math.floor(random('roof')*choices.length)];}
  if(t['roof:shape']&&!roofName(t['roof:shape']))roof='flat';
  if(['industrial','warehouse'].includes(kind)&&!t['roof:shape']&&!explicitRoofHeight&&!roofLevels)roof=random('industrial-flat')<.85?'flat':(random('industrial-pitched')<.5?'gabled':'skillion');
  if(kind==='castle_ruin'||Math.min(axes.length,axes.width)<1.5)roof='flat';
  let rise=roof==='flat'?0:explicitRoofHeight??(roofLevels?roofLevels*2.35:Math.min(kind==='church'?6:4,Math.min(axes.length,axes.width)*(roof==='skillion'?.16:.23+random('pitch')*.13)));
  if(explicitRoofHeight&&roof!=='flat')rise=explicitRoofHeight;
  if(explicitHeight&&!explicitLevels)levels=Math.max(1,Math.min(100,Math.round((explicitHeight-rise)/storey)));
  let height=explicitHeight??levels*storey+rise;
  if(kind==='church'&&!explicitHeight&&!explicitLevels)height=Math.max(height,Math.min(24,Math.max(12,Math.sqrt(area)*.8)));
  if(kind==='tower'&&!explicitHeight&&!explicitLevels)height=Math.max(height,t.man_made==='water_tower'?18:12);
  rise=clamp(rise,0,Math.max(0,height-1));if(roof==='flat')rise=0;
  if(kind==='tower'&&roof!=='flat'&&!explicitRoofHeight)rise=Math.min(height*.4,Math.max(1,Math.min(axes.length,axes.width)*1.25));
  const result={kind,chapel:t.building==='chapel',cathedral:t.building==='cathedral',roofTags:{'roof:direction':t['roof:direction'],'roof:orientation':t['roof:orientation']},explicitRoof:!!t['roof:shape']||!!explicitRoofHeight,levels,heightM:height,baseM:height-rise,roofHeightM:rise,roof,roofLevels:roofLevels??(rise>=2.2?Math.max(1,Math.floor(rise/2.2)):0),axes,seed,rings,source:explicitHeight?'osm-height':explicitLevels?'osm-levels':'generated',nearby};
  plans.set(key,result);return result;
 };
 return {plan};
}

export function facadeLayout(plan,roads=[],skipGround=false){
 const {kind,baseM,levels,rings,seed,nearby}=plan,random=k=>rand(seed+':'+k),r=rings[0],edges=[];
 if(baseM<1.8||kind==='castle_ruin')return [];
 for(let i=1;i<r.length;i++){
  const a=r[i-1],b=r[i],len=dist(a,b);if(len<2)continue;
  const d=[(b[0]-a[0])/len,(b[1]-a[1])/len],mid=midpoint(a,b);let n=[-d[1],d[0]];if(inPolygon(move(mid,n,.08),rings))n=n.map(v=>-v);
  const adjacent=nearby.some(o=>inPolygon(move(mid,n,.25),o.rings)||o.rings.some(rr=>rr.slice(1).some((b,j)=>segmentDistance(move(mid,n,.25),rr[j],b)<.2)));
  if(adjacent)continue;
  let score=80-len*.05;for(const road of roads){if(!motorRoad(road)||grade(road.f.tags)!==0)continue;const nearest=projectOnRoad(mid,road.line);if(nearest&&(nearest.p[0]-mid[0])*n[0]+(nearest.p[1]-mid[1])*n[1]>0)score=Math.min(score,nearest.d+5);}
  edges.push({i,a,d,n,len,score});
 }
 const front=[...edges].sort((a,b)=>a.score-b.score||b.len-a.len||a.i-b.i)[0],out=[];
 const put=(edge,material,s,y,w,h,depth,offset=depth/2)=>{if(w<=0||h<=0)return;const q=move(move(edge.a,edge.d,s),edge.n,offset);out.push({material,x:q[0],y,z:q[1],sx:w,sy:h,sz:depth,angle:Math.atan2(-edge.d[1],edge.d[0])});};
 const floors=Math.max(1,Math.min(30,levels,Math.floor(baseM/1.8))),floorH=baseM/floors;
 for(const edge of edges){
  const {i,len}=edge,isFront=edge===front,door=isFront&&!skipGround&&kind!=='tower',simple=['outbuilding','industrial','warehouse','fire_station'].includes(kind),church=kind==='church',villa=kind==='villa',garage=['fire_station','warehouse','industrial'].includes(kind);
  const slots=Math.min(36,Math.max(1,Math.floor((len-.6)/(simple?5:church?3.5:villa?2.8:3.1)))),spacing=len/(slots+1),ww=Math.min(spacing*.68,simple?1.8:villa?1.65:1.35),wh=Math.min(floorH*.52,church?3.6:villa?1.55:1.2),doorSlot=Math.floor(slots/2);
  if(kind==='outbuilding'||kind==='tower'){
   if(door)put(edge,'door',len/2,Math.min(2.1,baseM*.85)/2,Math.min(len*.6,2.4),Math.min(2.1,baseM*.85),.12);
   continue;
  }
  for(let f=0;f<floors;f++)for(let j=0;j<slots;j++){
   const s=spacing*(j+1),ground=f===0;if(ground&&skipGround)continue;
   if(ground&&isFront&&garage&&!skipGround){const h=Math.min(floorH*.78,kind==='fire_station'?3.5:3.8),w=Math.min(spacing*.82,3.8);if(w>1.3){put(edge,kind==='fire_station'?'fireDoor':'door',s,h/2,w,h,.12);for(let k=1;k<4;k++)put(edge,'trim',s,h*k/4,w,.045,.045,.10);continue;}}
   if(ground&&door&&j===doorSlot){const h=Math.min(floorH*.85,church?3.4:2.2),w=Math.min(spacing*.82,simple?3:church?1.8:1.1);put(edge,'door',s,h/2,w,h,.14);if(kind==='hospital'||kind==='police'||kind==='bank'){put(edge,'trim',s,h+.18,Math.min(len*.85,w+1.6),.20,.85);}
   if(villa){put(edge,'trim',s,h+.14,w+.45,.15,.65);put(edge,'trim',s,h/2,w+.20,h+.12,.06,.02);}continue;}
   const balcony=!ground&&isFront&&(villa||kind==='apartments'||kind==='house')&&random('balcony:'+j)<(villa?.55:kind==='apartments'?.32:.13)&&spacing>1.8;
   const h=balcony?Math.min(floorH*.75,2):wh,y=f*floorH+(balcony?h/2+.12:floorH*.6),lit=random('lit:'+i+':'+f+':'+j)<(villa?.35:.25);
   if(villa||church||kind==='bank')put(edge,'trim',s,y,ww+.16,h+.18,.07,.035);
   put(edge,lit?'litWindow':'window',s,y,ww,h,.10,.085);
   if(villa||church)put(edge,'trim',s,y-h/2-.055,ww+.25,.10,.24);
   if(balcony){const w=Math.min(spacing*.88,ww+.55),depth=1.0,base=f*floorH+.08;const clear=nearby.every(o=>[-w/2,0,w/2].every(u=>[.15,depth/2,depth+.15].every(v=>!inPolygon(move(move(edge.a,edge.d,s+u),edge.n,v),o.rings))));if(clear){put(edge,'trim',s,base,w,.16,depth);put(edge,'rail',s,base+.82,w,.07,.07,depth);put(edge,'rail',s,base+.40,w,.07,.07,depth);for(let k=0;k<4;k++)put(edge,'rail',s-w/2+.03+(w-.06)*k/3,base+.46,.055,.74,.055,depth);for(const side of [-1,1]){put(edge,'rail',s+side*(w/2-.03),base+.82,.07,.07,depth);put(edge,'rail',s+side*(w/2-.03),base+.40,.07,.07,depth);}}}
  }
  if(villa&&len>5)for(let f=1;f<floors;f++)put(edge,'trim',len/2,f*floorH,len-.15,.10,.16);
 }
 return out;
}
