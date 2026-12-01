import * as THREE from 'three';
import {planBridges} from './bridge-layout.js';
import {buildBridge,buildApproach,projectBridgeGeometry} from './bridge-builder.js';
import {roadRank,grade,minorRoad,roadLevels,projectOnRoad,motorRoad,crossingType,lanePlan,turnArrows,signalApproaches} from './road-layout.js';
import {prepareRoadNetwork,buildRoadSurfaces,isPath,inside,corridor,intersect,subtract} from './road-network.js';
import {buildCrossings,crossingPaint} from './crossing-builder.js';
import {trafficControls,lineMarkings,arrowPositions} from './lane-markings.js';
import {urbanBase,yardSurface,areaHeight,gardenIndex,gardenPlants,playgroundLayout,nearPolygon} from './yard-layout.js';
import {renderTransit,railIndex,railVisible} from './transit-layout.js';
import {compileTransitOverview} from './transit-visuals.js';
import {layoutBusinesses} from './business-layout.js';
import {parkingLayout} from './parking-layout.js';
import {landmarkArea,landmarkTrack,landmarkProp} from './landmark-layout.js';
import {fieldUV} from './landscape-patterns.js';
import {forestSurfaceUV} from './forest-texture.js';
import {classify,validateConfig,validateChunk,roadStyle,buildingStyle} from './classifier.js';
import {createBuildingPlanner,buildingFootprints,facadeLayout} from './building-layout.js';
import {buildingMesh} from './roof-builder.js';
import {roofDetails} from './roof-details.js';
import {polygons,lines,points,inPolygon,bounds,rand,hash,flat,volume,stroke,rectangle,Batch,GridIndex,nearestSegment,pathSample,pathLength,segmentDistance} from './geometry.js';
import {SCHEMA_VERSION,COMPILER_VERSION,GROUPS,revision,terrainRevision,compileInstances,unionBounds,validateCompiledChunk,transferList} from './compiled-chunk.js';
import {QUALITIES} from './geometry-lod.js';
import {visibleWater} from './water-layout.js';
import {forestPositions,emitForest} from './forest-visuals.js';
export {validateCompiledChunk,transferList,SCHEMA_VERSION,COMPILER_VERSION};
const pose=(x,y,z,sx,sy,sz,angle=0)=>({x,y,z,sx,sy,sz,angle});
function closeRing(r){return r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]?r:[...r,r[0]];}
// All layout and batching here runs with no Scene, Mesh, Material, texture or DOM.
export function compileChunk(chunk,config,{terrain=null,quality='full',signal,checkpoint,separateBuildingDetails=false,reuseBuildingBodies=false}={}){
 return compile(chunk,config,{terrain,quality,signal,checkpoint,separateBuildingDetails,reuseBuildingBodies});
}
export function compileMarkings(chunk,config,terrain){return compile(chunk,config,{terrain,markingsOnly:true});}
function compile(chunk,config,{terrain=null,quality='full',signal,checkpoint,markingsOnly=false,separateBuildingDetails=false,reuseBuildingBodies=false}={}){
 validateConfig(config);validateChunk(chunk,chunk.frameId);if(!chunk.frameId||terrain&&terrain.frameId!==chunk.frameId)throw Error('Compiler frame mismatch');if(!QUALITIES.includes(quality))throw Error('Unsupported compile quality');if(reuseBuildingBodies&&(!separateBuildingDetails||quality!=='full'||markingsOnly))throw Error('Invalid building upgrade');const detailed=quality==='full',coarse=quality==='coarse',medium=quality==='medium';
 const check=stage=>{if(signal?.aborted)throw signal.reason??Error('Compile cancelled');checkpoint?.(stage);if(signal?.aborted)throw signal.reason??Error('Compile cancelled');};check('start');
 const dependencies=terrain?[...terrain.requiredTiles(chunk)].sort():[];
 const groups=Object.fromEntries(GROUPS.map(k=>[k,[]]));
 const batches=Object.fromEntries(['bridges','bridgeDetails','terrain','street','minorStreet','structures','buildingOverview','roofDetails','markings','crossings','yardDetails','pools','rail','railDetails','transitStops','transitStations'].map(k=>[k,markingsOnly&&k!=='markings'?{add(key,g){g?.dispose();},dispose(){}}:new Batch(terrain&&!['structures','roofDetails','bridges','bridgeDetails'].includes(k)?g=>g.getAttribute('terrainElevation')?g:terrain.drape(g):null)]));
 const heightAt=(x,z)=>terrain?.height(x,z)??0;
 const rawGroups=new Set(['trees','forestBillboards','forestNear','lamps','pools','signals','yardDetails','transitProps']);
 const instances=(group,primitive,material,poses,shadow=false)=>{const entry=compileInstances(primitive,material,poses,terrain,rawGroups.has(GROUPS.find(k=>groups[k]===group))&&terrain?(x,z)=>terrain.height(x,z,1):null,shadow,group===groups.pools?20:0);if(entry)group.push(entry);};
 try{
  const fts=chunk.features.map(f=>({f,p:classify(f,config)}));const known=fts.filter(x=>x.p);const ownedIds=new Set(chunk.features.map(f=>f.id));const context=(chunk.context??[]).filter(f=>!ownedIds.has(f.id)).map(f=>({f,p:classify(f,config)})).filter(x=>x.p);const environment=[...known,...context];const stats={features:fts.length,classified:known.length,skipped:fts.length-known.length,profiles:{},trees:0,lamps:0,buildings:0,gardenPlants:0,parkingMarkings:0,playgrounds:0,parkingConnected:0,parkingUnconnected:0,transitTracks:0,busStops:0,railStations:0,railPlatforms:0,railCrossings:0,businesses:0,businessSigns:0,businessTypes:{}};for(const {p} of known)stats.profiles[p.id]=(stats.profiles[p.id]??0)+1;
  const obstacle=new GridIndex(),urban=new GridIndex(),roadIndex=new GridIndex(),mappedLamps=new GridIndex(),placedTrees=new GridIndex(),explicitTrees=new GridIndex();const allRoads=[];const forestPos=new Map();const treePos={},playParts={frame:[],equipment:[],ramp:[]};const land=detailed?gardenIndex(environment):null;const windows=[[],[]],details={door:[],trim:[],rail:[],fireDoor:[]},poles=[],heads=[],arms=[],signalPoles=[],signalHeads=[],signalLamps=[],signalInactive=[];
  for(const {f,p} of environment){if(p.family==='building'||(p.family==='area'&&urbanBase(p.id))||(p.family==='water'&&polygons(f.geometry).length)){for(const r of (p.family==='building'?buildingFootprints(f):polygons(f.geometry))){const b=bounds(r[0]);if(p.family==='building'||p.family==='water')obstacle.add(b,{rings:r});if(p.family==='building')urban.add([b[0]-55,b[1]-55,b[2]+55,b[3]+55],{rings:r,b,building:true});else if(urbanBase(p.id))urban.add(b,{rings:r});}}
   if(detailed&&p.id==='prop.lamp')for(const q of points(f.geometry))mappedLamps.add([q[0]-24,q[1]-24,q[0]+24,q[1]+24],q);if(!coarse&&p.family==='tree'){const pts=[...points(f.geometry)];for(const line of lines(f.geometry))for(let d=4;d<pathLength(line);d+=8){const q=pathSample(line,d);if(q)pts.push(q.p);}for(const q of pts)explicitTrees.add([q[0]-5,q[1]-5,q[0]+5,q[1]+5],q);}}
  const isUrban=q=>urban.query(q).some(o=>o.building?(q[0]>=o.b[0]-55&&q[0]<=o.b[2]+55&&q[1]>=o.b[1]-55&&q[1]<=o.b[3]+55):inPolygon(q,o.rings));
  for(const {f,p} of environment)if(p.family==='road'){if(f.tags.tunnel&&f.tags.tunnel!=='no'||grade(f.tags)<0)continue;for(const line of lines(f.geometry)){const q=pathSample(line,pathLength(line)/2)?.p;if(!q)continue;const s=roadStyle(f.tags,p,isUrban(q));const r={f,p,line,s,levels:roadLevels(f.tags,s)};allRoads.push(r);const b=bounds(line),margin=s.widthM/2+Math.max(s.leftM,s.rightM)+4;roadIndex.add([b[0]-margin,b[1]-margin,b[2]+margin,b[3]+margin],r);}}
  const rails=railIndex(environment);
  const bridgePlan=planBridges(allRoads,environment,[...chunk.features,...(chunk.context??[])],terrain);for(const r of allRoads)bridgePlan.attach(r);
  const profile=r=>bridgePlan.get(r.f,r.source?.line??r.line),project=(g,r)=>projectBridgeGeometry(g,profile(r),terrain,r.levels.base);
  stats.bridges=0;for(const b of bridgePlan.bridges)if(ownedIds.has(b.f.id)){buildBridge(b,terrain,batches.bridges,batches.bridgeDetails,{details:detailed,simplified:!detailed});stats.bridges++;}
  for(const a of bridgePlan.approaches)if(ownedIds.has(a.f.id))buildApproach(a,terrain,batches.bridges);
  check('bridges');
  const allFeatures=[...chunk.features,...(chunk.context??[])],planner=coarse?null:createBuildingPlanner(environment,config,allFeatures),helipads=new GridIndex();
  for(const f of detailed?allFeatures:[])if(f.tags.aeroway==='helipad'){const locations=[...points(f.geometry),...polygons(f.geometry).map(r=>{const b=bounds(r[0]);return [(b[0]+b[2])/2,(b[1]+b[3])/2];})];for(const q of locations)helipads.add([q[0],q[1],q[0],q[1]],q);}
  const allBusinesses=coarse?[]:layoutBusinesses(allFeatures,environment,allRoads,new Set(allFeatures.map(f=>f.id)),planner.plan).filter(b=>config.profiles['business.'+b.type]);
  const businesses=allBusinesses.filter(b=>ownedIds.has(b.id)).map(b=>medium?{...b,sign:null}:b),shopBuildings=new Set(allBusinesses.filter(b=>b.sign&&!['fire_station','hospital','industrial','warehouse','church','police'].includes(b.type)).map(b=>b.buildingId));
  stats.buildingArchetypes={};stats.buildingRoofs={};stats.buildingDetails=0;stats.roofSegments=0;stats.roofDetails=0;stats.solarGroups=0;stats.solarModules=0;
  function blocked(q,radius=0){return rails.query(q,radius+3).some(r=>grade(r.f.tags)===0&&nearestSegment(q,r.line).d<radius+2)|| obstacle.query(q,radius).some(o=>inPolygon(q,o.rings)||o.rings.some(r=>r.slice(1).some((b,i)=>segmentDistance(q,r[i],b)<radius)))||roadIndex.query(q,radius).some(r=>nearestSegment(q,r.line).d<r.s.widthM/2+Math.max(r.s.leftM,r.s.rightM)+radius);}
  function addTree(q,id,seed,explicit=false,scale=1){
   const p=config.profiles[id];if(!p)return false;
   const shrub=p.shape==='shrub',height=p.heightM*(.75+rand(seed+'h')*.5)*scale,radius=height*(shrub?.63:p.shape==='conifer'||p.shape==='palm'?.20:.29),gap=shrub?1.7:4;
   if(!explicit&&(blocked(q,Math.max(radius+.5,shrub?1:2.5))||explicitTrees.query(q).some(a=>Math.hypot(a[0]-q[0],a[1]-q[1])<5)||land.mapped.query(q,radius).some(o=>yardSurface(o.profile)&&nearPolygon(q,o.rings,radius))))return false;
   if(placedTrees.query(q,4).some(a=>Math.hypot(a[0]-q[0],a[1]-q[1])<gap))return false;
   const a=treePos[id]??(treePos[id]={trunks:[],crowns:[],extra:[]});
   if(!shrub)a.trunks.push(pose(q[0],height*.28,q[1],.24*scale,height*.56,.24*scale));
   a.crowns.push(pose(q[0],height*(shrub?.48:.70),q[1],radius,height*(shrub?.50:.30),radius,rand(seed+'yaw')*6.28));
   if(p.shape==='palm')for(let i=0;i<5;i++)a.extra.push(pose(q[0]+Math.cos(i*1.256)*radius*.7,height*.78,q[1]+Math.sin(i*1.256)*radius*.7,radius,.16,radius*.26,i*1.256));
   placedTrees.add([q[0],q[1],q[0],q[1]],q);stats.trees++;return true;
  }
  const tree=addTree;
  const gardenBlocked=(q,r)=>blocked(q,r)||explicitTrees.query(q,r+3).some(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<r+3)||waterLines.query(q,r+6).some(o=>nearestSegment(q,o.line).d<o.width+r);
  const waterLines=new GridIndex();for(const {f,p} of environment)if(p.family==='water'&&visibleWater(f.tags))for(const line of lines(f.geometry)){const b=bounds(line),width=f.tags.waterway==='river'?6:f.tags.waterway==='canal'?4:1.25;waterLines.add([b[0]-width,b[1]-width,b[2]+width,b[3]+width],{line,width});}
  // Explicit trees and tree rows remain separate from textured woodland.
  for(const {f,p} of known)if(!coarse&&p.family==='tree'){points(f.geometry).forEach((q,i)=>{if(detailed||rand(f.id+i)<.35)tree(q,p.id,f.id+i,true);});for(const line of lines(f.geometry))for(let d=4;d<pathLength(line);d+=detailed?8:24){const q=pathSample(line,d);if(q)tree(q.p,p.id,f.id+d,true);}}
  const placeOnRoad=(p,r,anchor=null,oldBase=0)=>{const plan=r&&profile(r);if(plan?.sample){const [lift,raw]=plan.sample(...(anchor??[p.x,p.z]));p.y+=lift-oldBase;p.terrainOffset=raw;}return p;};
  const lamp=(q,dir=[1,0],side=1,r=null)=>{const put=(...args)=>placeOnRoad(pose(...args),r,q);const h=5.7,n=[-dir[1]*side,dir[0]*side],a=Math.atan2(-n[1],n[0]);poles.push(put(q[0],h/2,q[1],.12,h,.12));arms.push(put(q[0]+n[0]*.55,h-.14,q[1]+n[1]*.55,1.1,.10,.11,a));heads.push(put(q[0]+n[0]*1.1,h-.22,q[1]+n[1]*1.1,.46,.14,.28,a));addLightPool(q,dir,n,r);stats.lamps++;};
  function addLightPool(q,dir,n,r){
   const center=r?projectOnRoad(q,r.line)?.p:[q[0]+n[0]*2.5,q[1]+n[1]*2.5];if(!center)return;
   const width=r?Math.min(12,Math.max(1.2,r.s.widthM-.12)):12,length=17,y=r?r.levels.asphalt+.045:.47;
   const g=new THREE.PlaneGeometry(length,width,Math.ceil(length/2),Math.ceil(width/2)).rotateX(-Math.PI/2).rotateY(Math.atan2(-dir[1],dir[0])).translate(center[0],y,center[1]);
   let mesh=r?project(g,r):g;if(mesh&&terrain&&!mesh.getAttribute('terrainElevation'))mesh=terrain.drape(mesh);if(!mesh)return;
   const p=mesh.getAttribute('position'),uv=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){const x=p.getX(i)-center[0],z=p.getZ(i)-center[1];uv[i*2]=.5+(x*dir[0]+z*dir[1])/length;uv[i*2+1]=.5+(-x*dir[1]+z*dir[0])/width;}
   mesh.setAttribute('uv',new THREE.BufferAttribute(uv,2));batches.pools.add('lightPool',mesh);
  }
  function findRoad(q,max=20,tags={}){let best=null;for(const r of roadIndex.query(q,max)){if(!motorRoad(r)||grade(r.f.tags)!==grade(tags))continue;const n=projectOnRoad(q,r.line);if(n&&n.d<max&&(!best||n.d<best.d-.01||Math.abs(n.d-best.d)<.01&&roadRank(r.f.tags)>roadRank(best.r.f.tags)))best={...n,r};}return best;}
  const offsetPoint=(q,dir,n)=>[q[0]-dir[1]*n,q[1]+dir[0]*n];
  const advance=(q,dir,d)=>[q[0]+dir[0]*d,q[1]+dir[1]*d];
  const sameGrade=(a,b)=>grade(a.f.tags)===grade(b.f.tags);
  check('layout');
  const network=coarse?null:prepareRoadNetwork(allRoads,config.roadGeometry),surface=coarse?{results:[]}:buildRoadSurfaces(network,r=>ownedIds.has(r.f.id));
  const trafficFeatures=environment.map(x=>x.f);
  const crossings=coarse?[]:buildCrossings(network,trafficFeatures,surface.masks);
  const traffic=coarse?{controls:[],reserved:new Map()}:trafficControls(network,trafficFeatures,crossings,pathSample);
  const paint=(batch,key,polys,y,r=null)=>{for(const polygon of polys){const g=flat(polygon,y);batch.add(key,r?project(g,r):g);}};
  const waterRoadMasks=new Map(),waterRailMasks=new Map();
  function waterMask(polys){
   if(!polys.length)return polys;
   const b=bounds(polys.flatMap(p=>p[0])),q=[(b[0]+b[2])/2,(b[1]+b[3])/2],radius=Math.hypot(b[2]-b[0],b[3]-b[1])/2+10,masks=[];
   for(const r of roadIndex.query(q,radius)){if(grade(r.f.tags)!==0||r.f.tags.bridge&&r.f.tags.bridge!=='no'||coarse&&minorRoad(r.f.tags))continue;
    const rb=bounds(r.line),pad=r.s.widthM/2+Math.max(r.s.leftM,r.s.rightM);if(rb[0]-pad>b[2]||rb[2]+pad<b[0]||rb[1]-pad>b[3]||rb[3]+pad<b[1])continue;
    if(!waterRoadMasks.has(r))waterRoadMasks.set(r,corridor(r.line,r.s.widthM/2+r.s.leftM,r.s.widthM/2+r.s.rightM));masks.push(waterRoadMasks.get(r));}
   if(detailed)for(const r of rails.query(q,radius)){if(grade(r.f.tags)!==0||r.f.tags.bridge&&r.f.tags.bridge!=='no')continue;const rb=bounds(r.line);if(rb[0]-2>b[2]||rb[2]+2<b[0]||rb[1]-2>b[3]||rb[3]+2<b[1])continue;if(!waterRailMasks.has(r))waterRailMasks.set(r,corridor(r.line,1.6,1.6));masks.push(waterRailMasks.get(r));}
   return subtract(polys,masks);
  }
  const geometryOptions=config.roadGeometry??{},visibleSurfaces=new Map(surface.results.map(x=>[x.r,x.asphalt]));
  // Only owned features emit triangles; context is used for clipping and matching.
  if(coarse)for(const r of allRoads){if(!ownedIds.has(r.f.id)||minorRoad(r.f.tags))continue;const g=stroke(r.line,r.s.widthM,r.levels.asphalt);batches.street.add(r.p.id,project(g,r));}
  for(const item of surface.results){
   const {r,asphalt,curb,sidewalk}=item,levels=r.levels,street=minorRoad(r.f.tags)?batches.minorStreet:batches.street;
   const unpaved=['unpaved','gravel','ground','dirt','sand','fine_gravel','compacted'].includes(r.s.surface);
   const pathMaterial={asphalt:'road.local',paving_stones:'road.walk_paved',trail:'road.walk_trail',track:'road.walk_track'}[r.s.pathSurface];
   paint(street,pathMaterial??(unpaved?'sandRoad':r.p.id),asphalt,levels.asphalt,r);
   if(detailed){paint(street,'curb',curb,levels.curb,r);paint(street,'sidewalk',sidewalk,levels.sidewalk,r);}
  }
  for(const c of detailed?crossings:[])if(ownedIds.has(c.id)){for(const p of crossingPaint(c))paint(batches.crossings,'prop.crossing',p,c.road.levels.base+.52,c.road);}
  for(const ctrl of detailed?traffic.controls:[])if(ownedIds.has(ctrl.id)){
   const {r,dir,pos,center,width}=ctrl,yaw=Math.atan2(-dir[0],-dir[1]),base=r.levels.base;
   if(obstacle.query(pos).some(o=>inPolygon(pos,o.rings)))continue;
   const atSignal=(...args)=>placeOnRoad(pose(...args),r,pos,base);
   signalPoles.push(atSignal(pos[0],base+1.5,pos[1],.10,3,.10));
   signalHeads.push(atSignal(pos[0],base+3.2,pos[1],.32,.85,.32,yaw));
   const face=advance(pos,dir,-.18);
   signalLamps.push(atSignal(face[0],base+3.44,face[1],.12,.12,.12));
   signalInactive.push(atSignal(face[0],base+3.2,face[1],.12,.12,.12),atSignal(face[0],base+2.96,face[1],.12,.12,.12));
   const edge=offsetPoint(center,dir,-Math.max(.1,width-.15)/2),other=offsetPoint(center,dir,Math.max(.1,width-.15)/2);paint(batches.crossings,'prop.crossing',intersect(corridor([edge,other],.115,.115),surface.masks(r).asphalt),base+.53,r);
  }
  stats.crossings=crossings.filter(c=>ownedIds.has(c.id)).length;stats.signals=traffic.controls.filter(c=>ownedIds.has(c.id)).length;
  function drawArrow(batch,q,dir,turns,width,y,r){const len=Math.min(2.6,width*.9),half=Math.min(.65,width*.24),stem=advance(q,dir,-len*.48),head=advance(q,dir,len*.45);
   for(const turn of turns){const sign=turn.includes('left')?-1:turn.includes('right')?1:0;let tip=head,arm=dir,shaft=[stem,head];if(turn==='reverse')continue;
    if(sign){const bend=advance(q,dir,len*.12),side=[-dir[1]*sign,dir[0]*sign];tip=offsetPoint(advance(q,dir,turn.startsWith('slight')?len*.48:len*.18),dir,half*sign*1.35);arm=turn.startsWith('slight')?[dir[0]*.707+side[0]*.707,dir[1]*.707+side[1]*.707]:side;shaft=[stem,bend,tip];}
    batch.add('mark',project(stroke(shaft,.15,y),r));const back=advance(tip,arm,-.47);batch.add('mark',project(stroke([offsetPoint(back,arm,-.25),tip,offsetPoint(back,arm,.25)],.15,y),r));}
  }
  const ownedRoads=network?network.roads.filter(r=>ownedIds.has(r.f.id)):[];
  function generateMarkings(batch,theme){
   const options={...geometryOptions,widthM:theme.markWidthM??geometryOptions.widthM??.12,dashM:theme.markDashM??geometryOptions.dashM??3,gapM:theme.markGapM??geometryOptions.gapM??6};
   for(const r of ownedRoads){
    const {line,levels}=r,length=pathLength(line),reserved=[...(traffic.reserved.get(r)??[])],visible=visibleSurfaces.get(r);
    if(!visible?.length||isPath(r))continue;
    const clear=q=>inside(q,visible)&&!roadIndex.query(q,20).some(o=>o!==r.source&&!isPath(o)&&sameGrade(o,r)&&nearestSegment(q,o.line).d<o.s.widthM/2+(options.clearanceM??1.2));
    const arrows=arrowPositions(r,length,pathSample,clear,reserved);
    for(const mark of lineMarkings(r,length,pathSample,clear,reserved,options))batch.add('mark',project(stroke(mark.line,mark.width,levels.mark+.015),r));
    for(const arrow of arrows)drawArrow(batch,arrow.p,arrow.dir,arrow.turns,arrow.width,levels.base+.51,r);
   }
  }
  generateMarkings(batches.markings,config.theme);
  if(markingsOnly)return batches.markings.compile();
  check('markings');
  for(const r of detailed?ownedRoads:[]){
   const {f,p,line,s,levels}=r,raised=levels.base,l=s.leftM,rr=s.rightM;
   if((!raised||profile(r)?.bridge)&&s.lightSpacingM>0){const length=pathLength(line),step=s.lightSpacingM,start=Math.min(length*.5,step*(.35+rand(f.id+'lamp')*.3));for(let d=start,i=0;d<length-7;d+=step,i++){const q=pathSample(line,d);if(!q||(!isUrban(q.p)&&f.tags.lit!=='yes'))continue;const side=i%2?1:-1,offset=s.widthM/2+(side===1?l:rr)*.65+.25,n=[-q.dir[1]*side,q.dir[0]*side],pos=[q.p[0]+n[0]*offset,q.p[1]+n[1]*offset];if(mappedLamps.query(pos,20).some(q=>Math.hypot(q[0]-pos[0],q[1]-pos[1])<20)||obstacle.query(pos).some(o=>inPolygon(pos,o.rings))||roadIndex.query(pos).some(o=>o.f.id!==r.f.id&&nearestSegment(pos,o.line).d<o.s.widthM/2+1))continue;lamp(pos,q.dir,-side,r);mappedLamps.add([pos[0]-24,pos[1]-24,pos[0]+24,pos[1]+24],pos);}}
  }
  check('buildings');
  for(const {f,p} of known){
   if(p.family==='building'){
    if(reuseBuildingBodies)continue;
    let rendered=false;
    for(const [part,rings] of buildingFootprints(f).entries()){
     if(coarse){batches.buildingOverview.add(p.id,flat(rings,.40),f.id);rendered=true;continue;}
     const plan=planner.plan(f,part);if(!plan)continue;rendered=true;
     stats.buildingArchetypes[plan.kind]=(stats.buildingArchetypes[plan.kind]??0)+1;
     stats.buildingRoofs[plan.roof]=(stats.buildingRoofs[plan.roof]??0)+1;
     const mesh=buildingMesh(plan);stats.roofSegments+=mesh.segments.length;const base=terrain?terrain.buildingBase(rings,1):{min:0,max:0},rigid=g=>g&&terrain?terrain.rigid(g,base.max):g;if(terrain){batches.buildingOverview.add(p.id,flat(rings,.40),f.id);const depth=base.max-base.min;if(depth>.08&&f.tags.building!=='roof')batches.structures.add(p.id+'.wall',terrain.foundation(volume(rings,depth),base.min),f.id);}
     if(detailed&&!separateBuildingDetails&&f.tags.building!=='roof')for(const detail of roofDetails(plan,mesh,config.roofDetails,plan.kind==='hospital'?helipads.query([(plan.axes.loU+plan.axes.hiU)/2*plan.axes.dir[0]+(plan.axes.loV+plan.axes.hiV)/2*plan.axes.n[0],(plan.axes.loU+plan.axes.hiU)/2*plan.axes.dir[1]+(plan.axes.loV+plan.axes.hiV)/2*plan.axes.n[1]],Math.max(100,plan.axes.length,plan.axes.width)):[])){batches.roofDetails.add(detail.material,rigid(detail.geometry));stats.roofDetails++;if(detail.solarModules){stats.solarGroups++;stats.solarModules+=detail.solarModules;}}
     batches.structures.add(p.id,rigid(mesh.roof),f.id);batches.structures.add(p.id+'.wall',rigid(mesh.walls),f.id);
     const b=bounds(rings[0]),q=[(b[0]+b[2])/2,(b[1]+b[3])/2],radius=Math.hypot(b[2]-b[0],b[3]-b[1])/2+45;
     if(detailed&&!separateBuildingDetails&&f.tags.building!=='roof')for(const detail of facadeLayout(mesh.facadePlan,roadIndex.query(q,radius),shopBuildings.has(f.id))){
      detail.terrainOffset=base.max;if(detail.material==='window'||detail.material==='litWindow')windows[detail.material==='litWindow'?1:0].push(detail);else details[detail.material].push(detail);
      stats.buildingDetails++;
     }
    }
    if(rendered)stats.buildings++;
   }else if(p.family==='area'||p.family==='water'){
    if(p.family==='water'&&!visibleWater(f.tags))continue;
    const y=p.family==='water'?(p.id==='water.sea'?.025:p.id==='water.pool'?.17:.165):areaHeight(p.id)??(p.id==='area.beach'?.13:.09+Object.keys(config.profiles).indexOf(p.id)*.0008);
    if(p.id==='area.track')landmarkTrack(f,batches,detailed);
    for(const rings of polygons(f.geometry)){if(!detailed||!['area.parking','area.parking_space'].includes(p.id)){
      if(p.family==='water'&&p.id!=='water.sea'&&p.id!=='water.pool')paint(batches.terrain,p.id,waterMask([rings]),y);else batches.terrain.add(p.id,flat(rings,y));}if(!coarse&&!markingsOnly&&p.id.startsWith('area.forest.'))forestPositions(f,p,rings,forestPos,gardenBlocked,config);
     if(p.family==='water'&&!['water.sea','water.pool'].includes(p.id)){for(const r of rings)batches.terrain.add('coastOuter',stroke(r,2.7,y+.012));}
     landmarkArea(f,p.id,rings,y,batches,blocked,detailed);
     if(detailed&&p.id==='area.residential'&&p.gardenSpacingM>0){
      for(const plant of gardenPlants(f.id,rings,p.gardenSpacingM,land,gardenBlocked))if(tree(plant.p,plant.id,plant.seed,false,plant.scale))stats.gardenPlants++;
     }
     if(detailed&&(p.id==='area.parking'||p.id==='area.parking_space')){
      const b=bounds(rings[0]),center=[(b[0]+b[2])/2,(b[1]+b[3])/2],radius=Math.hypot(b[2]-b[0],b[3]-b[1])/2+12;
      const spaces=p.id==='area.parking'?land.mapped.query(center,radius).filter(o=>o.profile==='area.parking_space').map(o=>[o.rings]).filter(o=>intersect([rings],o).length):[];
      const blockedAreas=[...obstacle.query(center,radius).map(o=>[o.rings]),...land.mapped.query(center,radius).filter(o=>o.id!==f.id&&['area.playground','area.paved','area.forest.mixed','area.forest.conifer','area.forest.broadleaf','area.park'].includes(o.profile)).map(o=>[o.rings])];
      const layout=parkingLayout(rings,f.tags,network,surface.masks,blockedAreas,spaces);
      paint(batches.terrain,p.id,layout.surface,y);
      paint(batches.terrain,'road.local',layout.connector,.151);
      for(const stall of layout.stalls){batches.yardDetails.add('mark',stroke(stall.line,.10,.19));stats.parkingMarkings++;}
      if(layout.connected)stats.parkingConnected++;else stats.parkingUnconnected++;
     }
     if(detailed&&p.id==='area.playground'){
      const layout=playgroundLayout(f.id,rings,(q,r)=>gardenBlocked(q,r)||land.mapped.query(q,r).some(o=>o.id!==f.id&&['area.parking','area.parking_space','area.paved'].includes(o.profile)&&nearPolygon(q,o.rings,r)));
      if(layout.length)stats.playgrounds++;
      for(const item of layout){
       const {p:q,dir:d,normal:n,kind}=item,yaw=Math.atan2(-d[1],d[0]);
       const put=(type,u,v,h,w,hh,l)=>{const x=q[0]+d[0]*u+n[0]*v,z=q[1]+d[1]*u+n[1]*v;playParts[type].push(pose(x,h+.15,z,w,hh,l,yaw));};
       if(kind==='sandbox'){for(const k of [-1,1]){put('equipment',k*1.05,0,.17,.18,.34,2.2);put('equipment',0,k*1.05,.17,2.2,.34,.18);}}
       if(kind==='swing'){for(const k of [-1,1])for(const v of [-1,1])put('frame',k*1.35,v*.6,1.1,.12,2.2,.12);put('frame',0,0,2.2,2.9,.13,.13);for(const u of [-.55,.55]){put('equipment',u,0,.62,.62,.10,.38);for(const k of [-1,1])put('frame',u+k*.23,0,1.42,.04,1.5,.04);}}
       if(kind==='slide'){put('equipment',-.75,0,1.22,.8,.12,.9);for(const k of [-1,1])put('frame',-.75,k*.32,.62,.10,1.24,.10);for(let i=0;i<4;i++)put('frame',-1.25-i*.16,0,.25+i*.24,.16,.10,.65);put('ramp',.46,0,.72,1.9,.12,.65);}
      }
     }
     if(detailed&&p.family==='area'&&p.treeSpacingM>0&&!p.id.startsWith('area.forest.')){const b=bounds(rings[0]),step=p.treeSpacingM;let attempts=0;for(let x=Math.floor(b[0]/step)*step;x<b[2]&&attempts<24000;x+=step)for(let z=Math.floor(b[1]/step)*step;z<b[3]&&attempts++<24000;z+=step){const seed=f.id+':'+x+':'+z,q=[x+rand(seed+'x')*step*.8,z+rand(seed+'z')*step*.8];if(inPolygon(q,rings))tree(q,p.treeProfile==='mixed'?(rand(seed)>.45?'tree.broadleaf':'tree.conifer'):p.treeProfile,seed);}}
    }
    if(p.family==='water')for(const line of lines(f.geometry)){const half=f.tags.waterway==='river'?6:f.tags.waterway==='canal'?4:1.25;paint(batches.terrain,p.id,waterMask(corridor(line,half,half)),.167);}
   }else if(p.family==='prop'){
    landmarkProp(f,p.id,batches,detailed);
    if(p.shape==='coast'){for(const l of lines(f.geometry)){batches.terrain.add('coastOuter',stroke(l,8,.068));batches.terrain.add('coastInner',stroke(l,2.4,.072));}}
    if(p.shape==='pier'){for(const r of polygons(f.geometry))batches.street.add(p.id,flat(r,.33));for(const l of lines(f.geometry))batches.street.add(p.id,stroke(l,3,.33));}
    if(detailed&&p.shape==='lamp')for(const q of points(f.geometry)){const n=findRoad(q,40,f.tags);lamp(q,n?.dir??[1,0],1,n?.r);}

   }
  }
  check('transit');
  const transitParts={},overviewLines=[],transitLocations=[];if(detailed)renderTransit({known,environment,ownedIds,roads:allRoads,batches,stats,blocked,rails,bridgePlan,terrain,overview:(line,y,plan)=>overviewLines.push({line,y,plan}),location:l=>transitLocations.push(l),put:(key,q,y,w,h,l,yaw)=>{(transitParts[key]??=[]).push(pose(q[0],y,q[1],w,h,l,yaw));}});
  if(!detailed)for(const {f,p} of known)if(p.id==='transit.track'&&railVisible(f.tags))for(const line of lines(f.geometry)){const plan=bridgePlan.get(f,line);overviewLines.push({line,y:grade(f.tags)*4+.58,plan:plan?.sample?plan:null});stats.transitTracks++;}
  const rail=compileTransitOverview(overviewLines,terrain);if(rail)groups.railOverview.push(rail);stats.transitMarkers=transitLocations.length;
  for(const [key,poses] of Object.entries(transitParts))instances(groups.transitProps,'box','transit.'+key,poses);
  check('batch');
  for(const [key,b] of Object.entries(batches))groups[key].push(...b.compile({shadows:key==='structures'||key==='bridges',decorate:(geometry,material)=>{if(key==='terrain'&&material.startsWith('area.forest.'))forestSurfaceUV(geometry);if(key==='terrain'&&['area.vineyard','area.farm'].includes(material))fieldUV(geometry,material);if(key==='structures'&&config.profiles[material]?.family==='building'){const n=geometry.getAttribute('position').count;geometry.setAttribute('wocRoofTint',new THREE.BufferAttribute(new Float32Array(n*4),4));geometry.setAttribute('wocRoofGlow',new THREE.BufferAttribute(new Float32Array(n*3),3));}}}));
  for(const [key,poses] of Object.entries(details))instances(groups.buildingDetails,'box','building'+key[0].toUpperCase()+key.slice(1),poses);
  instances(groups.windows,'box','window',windows[0]);instances(groups.windows,'box','litWindow',windows[1]);
  for(const [id,a] of Object.entries(treePos)){const shape=config.profiles[id].shape;instances(groups.trees,'trunk','trunk',a.trunks,true);instances(groups.trees,shape==='conifer'?'cone':'ico1',id,a.crowns,true);instances(groups.trees,'ico0',id,a.extra,true);}
  if(config.profiles['prop.play_frame'])instances(groups.yardDetails,'box','prop.play_frame',playParts.frame,true);
  if(config.profiles['prop.play_equipment']){instances(groups.yardDetails,'box','prop.play_equipment',playParts.equipment,true);const ramp='ramp';instances(groups.yardDetails,ramp,'prop.play_equipment',playParts.ramp,true);}
  instances(groups.lamps,'cylinder','prop.lamp',poles);instances(groups.lamps,'box','prop.lamp',arms);instances(groups.lamps,'box','lampHead',heads);for(const e of groups.pools)e.renderOrder=20;
   emitForest(forestPos,groups,instances,detailed||medium&&(config.theme.forestNearSpanM??100)>(config.geometryLod?.fullSpanM??300));stats.forestTrees=forestPos.size;
  instances(groups.signals,'cylinder','prop.signal',signalPoles);instances(groups.signals,'box','prop.signal',signalHeads);instances(groups.signals,'sphere','signalRed',signalLamps);instances(groups.signals,'sphere','window',signalInactive);
  const businessTerrain=businesses.map(b=>terrain?(b.roofRings?terrain.buildingBase(b.roofRings,1).max:terrain.height(...b.roofPosition,1)):0);
  const transitHeights=transitLocations.map(l=>heightAt(...l.position));
  stats.businesses=businesses.length;stats.businessSigns=businesses.filter(b=>b.sign).length;for(const b of businesses)stats.businessTypes[b.type]=(stats.businessTypes[b.type]??0)+1;
  const markers=[...businesses.map((b,i)=>({kind:'business',id:b.id,material:'business:'+b.type,position:[b.roofPosition[0],businessTerrain[i]*(terrain?.scale??0)+b.buildingHeight+1.6,b.roofPosition[1]]})),...transitLocations.map((l,i)=>({kind:'transit',id:l.id,material:'transit:'+l.kind,position:[l.position[0],transitHeights[i]+(l.kind==='station'?8:4),l.position[1]]}))];
  const compiledBounds=unionBounds([...Object.values(groups).flat().map(e=>e.bounds),...['structures','windows','buildingDetails','roofDetails'].flatMap(k=>groups[k].map(e=>e.bounds.map((x,i)=>i%3===1?x+.38:x))),...markers.map(m=>[...m.position,...m.position])]);
  check('complete');
  return {schemaVersion:SCHEMA_VERSION,compilerVersion:COMPILER_VERSION,chunkId:chunk.id,frameId:chunk.frameId,geometryConfigHash:revision(config),terrainRevision:terrainRevision(terrain,chunk),dataRevision:revision(chunk),quality,...(separateBuildingDetails?{separateBuildingDetails:true}:{}),...(reuseBuildingBodies?{reuseBuildingBodies:true}:{}),groups,bounds:compiledBounds,stats,ids:chunk.features.map(f=>f.id),source:chunk,terrainDependencies:dependencies,businesses,businessTerrain,transitLocations,transitHeights,markers};
 }finally{for(const b of Object.values(batches))b.dispose();}
}
