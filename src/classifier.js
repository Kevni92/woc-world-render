// Data-only OSM classification. No Three.js or database dependency.
export const geometryKind = type => ({Point:'point',MultiPoint:'point',LineString:'line',MultiLineString:'line',Polygon:'polygon',MultiPolygon:'polygon'})[type];
const own = (o,k) => Object.hasOwn(o,k);
export function validateConfig(config){
 if(config?.version!==1||config.units!=='meters'||config.fallback!=='skip'||!config.profiles||!Array.isArray(config.rules)||!config.theme) throw Error('Invalid render-config v1');
 if(config.forestGeometry){for(const [k,min,max,integer] of [['spacingM',7,100,false],['maxTreesPerChunk',1,4096,true],['cellSizeM',16,256,true]]){const v=config.forestGeometry[k];if(v!==undefined&&(!Number.isFinite(v)||v<min||v>max||integer&&!Number.isInteger(v)))throw Error('Invalid forestGeometry '+k);}}
 if(config.roadGeometry){for(const [k,min,max] of [['snapM',0,2],['widthM',.06,.3],['dashM',1,8],['gapM',1,15],['clearanceM',0,5],['residentialMinWidthM',3,12],['residentialMinLengthM',10,100]]){const v=config.roadGeometry[k];if(v!==undefined&&(!Number.isFinite(v)||v<min||v>max))throw Error('Invalid roadGeometry '+k);}}
 if(config.buildingGeometry){const b=config.buildingGeometry;if(typeof b.seed!=='string'||!Number.isFinite(b.contextRadiusM)||b.contextRadiusM<20||b.contextRadiusM>200)throw Error('Invalid buildingGeometry');for(const [id,a] of Object.entries(b.archetypes??{}))if(!['outbuilding','house','villa','apartments','commercial','industrial','church','tower','fire_station','police','doctor','hospital','bank','warehouse','gym','castle','castle_ruin','school','university'].includes(id)||!Array.isArray(a.levels)||a.levels.length!==2||a.levels.some(v=>!Number.isInteger(v)||v<1||v>20)||a.levels[0]>a.levels[1]||!Number.isFinite(a.storeyM)||a.storeyM<1.8||a.storeyM>25||!Array.isArray(a.roofs)||!a.roofs.length||a.roofs.some(v=>!['flat','gabled','hipped','skillion'].includes(v)))throw Error('Invalid building archetype '+id);}
 if(config.roofDetails){for(const [k,v] of Object.entries(config.roofDetails)){const max=k.endsWith('Chance')&&['windowChance','chimneyChance','residentialPvChance','industrialPvChance'].includes(k)?1:k==='parapetHeightM'?.8:k==='parapetWidthM'?.5:null;if(max===null||!Number.isFinite(v)||v<0||v>max)throw Error('Invalid roofDetails '+k);}}
 const families=new Set(['road','building','area','tree','water','prop','transit','business']);
 for(const [id,p] of Object.entries(config.profiles)){
  if(!families.has(p.family)||!/^#[0-9a-f]{6}$/i.test(p.night)||!/^#[0-9a-f]{6}$/i.test(p.day))throw Error(`Invalid profile ${id}`);
  if(p.family==='road'&&(!(p.widthM>0)||!(p.sidewalkM>=0)||!(p.lightSpacingM>=0)))throw Error(`Invalid road ${id}`);
  if(['building','tree'].includes(p.family)&&!(p.heightM>0))throw Error(`Invalid height ${id}`);
  if(p.family==='area'&&(!(p.treeSpacingM>=0)||(p.treeProfile&&p.treeProfile!=='mixed'&&config.profiles[p.treeProfile]?.family!=='tree')))throw Error(`Invalid area ${id}`);
 }
 for(const [i,r] of config.rules.entries()){
  if(!own(config.profiles,r.profile)||!Array.isArray(r.geometry)||!r.geometry.length||r.geometry.some(x=>!['point','line','polygon'].includes(x))||!r.match||!Object.keys(r.match).length)throw Error(`Invalid rule ${i}`);
  for(const v of Object.values(r.match)) if(!(typeof v==='string'||(Array.isArray(v)&&v.length&&v.every(x=>typeof x==='string'))))throw Error(`Invalid selector ${i}`);
 }
 return config;
}
export function classify(feature,config){
 const tags=feature.tags??{},kind=geometryKind(feature.geometry?.type);
 for(const r of config.rules){if(!r.geometry.includes(kind))continue;
  if(r.profile==='area.parking'&&((tags.parking&&!['surface','street_side','lane','layby'].includes(tags.parking))||tags.location==='underground'||Number(tags.layer)<0))continue;
  if(Object.entries(r.match).every(([k,v])=>own(tags,k)&& (v==='*'?tags[k]!==''&&tags[k]!=='no':Array.isArray(v)?v.includes(tags[k]):tags[k]===v)))return {id:r.profile,...config.profiles[r.profile]};
 }return null;
}
export function metres(value){if(typeof value==='number')return Number.isFinite(value)&&value>0?value:null;if(typeof value!=='string')return null;const m=value.trim().match(/^(\d+(?:[.,]\d+)?)\s*(m|ft|')?$/i);if(!m)return null;const n=Number(m[1].replace(',','.'))*(m[2]&&m[2]!=='m'?.3048:1);return n>0?n:null;}
export function buildingStyle(tags,p){const height=metres(tags.height),levels=metres(tags['building:levels']);return {heightM:Math.min(300,Math.max(2,height??(levels?levels*3.1:p.heightM))),roof:tags['roof:shape']?(['gabled','gable'].includes(tags['roof:shape'])?'gable':'flat'):p.roof,heightSource:height?'osm-height':levels?'osm-levels':'profile'};}
export function pathSurface(tags,urban=false){
 const h=tags.highway,s=tags.surface;
 const paved=['asphalt','concrete','concrete:plates','paved'],stones=['paving_stones','sett','cobblestone','unhewn_cobblestone','bricks'];
 const natural=['unpaved','ground','dirt','earth','grass','mud','woodchips','sand','gravel','fine_gravel','compacted','pebblestone'];
 if(stones.includes(s))return 'paving_stones';
 if(paved.includes(s))return 'asphalt';
 if(natural.includes(s))return h==='track'?'track':'trail';
 if(h==='track')return tags.tracktype==='grade1'?'asphalt':'track';
 if(tags.sac_scale||tags.trail_visibility||h==='bridleway')return 'trail';
 if(tags.footway==='sidewalk'||h==='pedestrian'||urban&&h==='footway')return 'paving_stones';
 return h==='cycleway'||urban?'asphalt':'trail';
}
export function roadStyle(tags,p,urban=false){
 const highway=tags.highway??'',fast=['motorway','motorway_link','trunk','trunk_link'].includes(highway),path=p.id==='road.path';
 const sidewalkTag=tags.sidewalk??tags['sidewalk:both'];
 let sidewalk=sidewalkTag==='no'||sidewalkTag==='none'||sidewalkTag==='separate'||fast||path?0:p.sidewalkM;
 if(['both','yes','left','right'].includes(sidewalkTag)&&!path&&!fast)sidewalk=Math.max(1.2,sidewalk);
 if(highway==='service'&&!sidewalkTag&&!tags['sidewalk:left']&&!tags['sidewalk:right'])sidewalk=0;
 // Explicit one-sided sidewalk is retained; inferred widths are deliberately conservative.
 const left=sidewalkTag==='right'||tags['sidewalk:left']==='no'||tags['sidewalk:left']==='separate'?0:tags['sidewalk:left']==='yes'&&!fast?Math.max(1.2,sidewalk):sidewalk;
 const right=sidewalkTag==='left'||tags['sidewalk:right']==='no'||tags['sidewalk:right']==='separate'?0:tags['sidewalk:right']==='yes'&&!fast?Math.max(1.2,sidewalk):sidewalk;
 const lanes=metres(tags.lanes),defaultWidth=highway==='service'?({driveway:2.7,parking_aisle:['yes','1','true','-1'].includes(tags.oneway)?3.2:4.5,alley:3.0}[tags.service]??p.widthM):highway==='footway'||highway==='path'?1.4:highway==='steps'?1.2:highway==='cycleway'?2.0:highway.endsWith('_link')?Math.min(p.widthM,4.2):p.widthM,width=metres(tags.width)??metres(tags.est_width)??(lanes&&!path?lanes*3.1:defaultWidth);
 const lit=tags.lit==='yes'||(tags.lit!=='no'&&!fast&&urban&&p.lightSpacingM>0);
 return {widthM:Math.max(.7,Math.min(35,width)),leftM:urban||sidewalkTag||tags['sidewalk:left']==='yes'?left:0,rightM:urban||sidewalkTag||tags['sidewalk:right']==='yes'?right:0,lightSpacingM:lit?(p.lightSpacingM||65):0,markings:(p.markings||tags.lane_markings==='yes'||lanes>1)&&tags.lane_markings!=='no'&&!['unpaved','gravel','dirt','ground','sand'].includes(tags.surface),surface:tags.surface??p.surface,pathSurface:path||highway==='track'?pathSurface(tags,urban):null,level:Number(tags.layer)||0};
}
export function validateChunk(chunk,frameId){
 if(chunk?.version!==1||typeof chunk.id!=='string'||!chunk.id||chunk.frameId!==frameId||!Array.isArray(chunk.features))throw Error('Invalid chunk or mismatched coordinate frame');
 const ids=new Set();const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
 const line=p=>Array.isArray(p)&&p.length>=2&&p.every(point);
 const polygon=p=>Array.isArray(p)&&p.length>0&&p.every(r=>Array.isArray(r)&&r.length>=4&&r.every(point)&&r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]);
 if(chunk.context!==undefined&&!Array.isArray(chunk.context))throw Error('Invalid context');for(const f of [...chunk.features,...(chunk.context??[])]){if(typeof f.id!=='string'||!f.id||ids.has(f.id)||!f.tags||typeof f.tags!=='object'||Object.values(f.tags).some(v=>typeof v!=='string'))throw Error(`Invalid/duplicate feature: ${f.id}`);ids.add(f.id);const g=f.geometry,c=g?.coordinates;const multi=(test)=>Array.isArray(c)&&c.length>0&&c.every(test);if(!({Point:()=>point(c),MultiPoint:()=>multi(point),LineString:()=>line(c),MultiLineString:()=>multi(line),Polygon:()=>polygon(c),MultiPolygon:()=>multi(polygon)}[g?.type]?.()))throw Error(`Invalid geometry: ${f.id}`);}
 return chunk;
}
