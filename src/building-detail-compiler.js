// Independent facade/roof decoration compiler. Original source order and
// complete planning context are retained; only the selected cell emits detail.
import {classify,validateConfig,validateChunk,roadStyle} from './classifier.js';
import {createBuildingPlanner,buildingFootprints,facadeLayout} from './building-layout.js';
import {buildingMesh} from './roof-builder.js';
import {roofDetails} from './roof-details.js';
import {planShaderFacade} from './facade-windows.js';
import {layoutBusinesses} from './business-layout.js';
import {urbanBase} from './yard-layout.js';
import {grade,roadLevels} from './road-layout.js';
import {GridIndex,bounds,polygons,lines,points,inPolygon,pathSample,pathLength,Batch} from './geometry.js';
import {GROUPS,SCHEMA_VERSION,COMPILER_VERSION,revision,terrainRevision,compileInstances,unionBounds} from './compiled-chunk.js';
export const BUILDING_DETAIL_GROUPS=Object.freeze(['roofDetails','windows','buildingDetails']);
export function prepareBuildingDetailContext(chunk,config){
 const all=[...chunk.features,...(chunk.context??[])],environment=all.map(f=>({f,p:classify(f,config)})).filter(e=>e.p),urban=new GridIndex(),roads=[],roadIndex=new GridIndex(),helipads=new GridIndex();
 for(const {f,p} of environment)if(p.family==='building'||p.family==='area'&&urbanBase(p.id))for(const r of (p.family==='building'?buildingFootprints(f):polygons(f.geometry))){const b=bounds(r[0]);if(p.family==='building')urban.add([b[0]-55,b[1]-55,b[2]+55,b[3]+55],{rings:r,b,building:true});else urban.add(b,{rings:r});}
 const isUrban=q=>urban.query(q).some(o=>o.building?(q[0]>=o.b[0]-55&&q[0]<=o.b[2]+55&&q[1]>=o.b[1]-55&&q[1]<=o.b[3]+55):inPolygon(q,o.rings));
 for(const {f,p} of environment)if(p.family==='road'&&grade(f.tags)>=0&&(!f.tags.tunnel||f.tags.tunnel==='no'))for(const line of lines(f.geometry)){const q=pathSample(line,pathLength(line)/2)?.p;if(!q)continue;const s=roadStyle(f.tags,p,isUrban(q)),r={f,p,line,s,levels:roadLevels(f.tags,s)},b=bounds(line),m=s.widthM/2+Math.max(s.leftM,s.rightM)+4;roads.push(r);roadIndex.add([b[0]-m,b[1]-m,b[2]+m,b[3]+m],r);}
 const planner=createBuildingPlanner(environment,config,all),businesses=layoutBusinesses(all,environment,roads,new Set(all.map(f=>f.id)),planner.plan).filter(b=>config.profiles['business.'+b.type]),shops=new Set(businesses.filter(b=>b.sign&&!['fire_station','hospital','industrial','warehouse','church','police'].includes(b.type)).map(b=>b.buildingId));
 for(const f of all)if(f.tags.aeroway==='helipad')for(const q of [...points(f.geometry),...polygons(f.geometry).map(r=>{const b=bounds(r[0]);return [(b[0]+b[2])/2,(b[1]+b[3])/2];})])helipads.add([...q,...q],q);
 return {planner,roadIndex,helipads,shops,known:new Map(environment.map(e=>[e.f.id,e]))};
}
export function compileBuildingDetails(chunk,config,{terrain=null,cellId,context=null}={}){
 validateConfig(config);validateChunk(chunk,chunk.frameId);if(terrain&&terrain.frameId!==chunk.frameId)throw Error('Detail frame mismatch');
 const cell=chunk.detailCells?.find(c=>c.id===cellId),owned=new Set(chunk.features.map(f=>f.id));if(!cell||!Array.isArray(cell.featureIds)||new Set(cell.featureIds).size!==cell.featureIds.length||cell.featureIds.some(id=>!owned.has(id)))throw Error('Invalid building detail cell');
 const start=performance.now(),ctx=context??prepareBuildingDetailContext(chunk,config),planMs=performance.now()-start,groups=Object.fromEntries(GROUPS.map(k=>[k,[]])),batch=new Batch(),windows=[[],[]],details={door:[],trim:[],rail:[],fireDoor:[]},stats={features:0,buildings:0,buildingDetails:0,roofDetails:0,solarGroups:0,solarModules:0,planMs};
 try{
  for(const id of cell.featureIds){const e=ctx.known.get(id);if(e?.p.family!=='building'||e.f.tags.building==='roof')continue;stats.features++;for(const [part,rings] of buildingFootprints(e.f).entries()){const plan=ctx.planner.plan(e.f,part);if(!plan)continue;const mesh=buildingMesh(plan);try{
   const base=terrain?terrain.buildingBase(rings,1).max:0;stats.buildings++;
   for(const detail of roofDetails(plan,mesh,config.roofDetails,plan.kind==='hospital'?ctx.helipads.query([(plan.axes.loU+plan.axes.hiU)/2*plan.axes.dir[0]+(plan.axes.loV+plan.axes.hiV)/2*plan.axes.n[0],(plan.axes.loU+plan.axes.hiU)/2*plan.axes.dir[1]+(plan.axes.loV+plan.axes.hiV)/2*plan.axes.n[1]],Math.max(100,plan.axes.length,plan.axes.width)):[])){batch.add(detail.material,terrain?terrain.rigid(detail.geometry,base):detail.geometry);stats.roofDetails++;if(detail.solarModules){stats.solarGroups++;stats.solarModules+=detail.solarModules;}}
   const b=bounds(rings[0]),q=[(b[0]+b[2])/2,(b[1]+b[3])/2],radius=Math.hypot(b[2]-b[0],b[3]-b[1])/2+45;
   const roads=ctx.roadIndex.query(q,radius),skipGround=ctx.shops.has(id),shaderWindows=config.facadeWindows==='shader'&&planShaderFacade(mesh,roads,skipGround);if(shaderWindows)stats.shaderFacades=(stats.shaderFacades??0)+1;
   for(const d of facadeLayout(mesh.facadePlan,roads,skipGround,{shaderWindows})){d.terrainOffset=base;if(d.material==='window'||d.material==='litWindow')windows[d.material==='litWindow'?1:0].push(d);else details[d.material].push(d);stats.buildingDetails++;}
  }finally{mesh.roof?.dispose();mesh.walls?.dispose();}}}
  groups.roofDetails=batch.compile();
  const add=(g,mat,poses)=>{const entry=compileInstances('box',mat,poses,terrain,null);if(entry)groups[g].push(entry);};
  add('windows','window',windows[0]);add('windows','litWindow',windows[1]);for(const [key,poses] of Object.entries(details))add('buildingDetails','building'+key[0].toUpperCase()+key.slice(1),poses);
  const compiledBounds=unionBounds([...Object.values(groups).flat().map(e=>e.bounds),...Object.values(groups).flat().map(e=>e.bounds.map((v,i)=>i%3===1?v+.38:v))]);
  return {schemaVersion:SCHEMA_VERSION,compilerVersion:COMPILER_VERSION,chunkId:chunk.id,frameId:chunk.frameId,quality:'full',geometryConfigHash:revision(config),terrainRevision:terrainRevision(terrain,chunk),dataRevision:revision(chunk),detailCellId:cellId,groups,bounds:compiledBounds,stats,ids:chunk.features.map(f=>f.id),source:chunk,terrainDependencies:terrain?[...terrain.requiredTiles(chunk)].sort():[],businesses:[],businessTerrain:[],transitLocations:[],transitHeights:[],markers:[]};
 }finally{batch.dispose();}
}
