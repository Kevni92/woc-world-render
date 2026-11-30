import * as THREE from 'three';
import {chunkBounds,cameraFrustum,visibilityForBounds} from './chunk-culling.js';
import {estimateGeometryBytes,estimateCpuBufferBytes} from './performance-metrics.js';
export {ChunkStreamingController,TerrainTilePool,projectedBounds,rankChunks} from './chunk-streaming.js';
export {TerrainField,loadTerrain} from './terrain.js';
import {rescaleTerrainGeometry} from './terrain.js';
import {planBridges} from './bridge-layout.js';
import {buildBridge,buildApproach,projectBridgeGeometry} from './bridge-builder.js';
import {roadRank,grade,minorRoad,roadLevels,projectOnRoad,motorRoad,crossingType,lanePlan,turnArrows,signalApproaches} from './road-layout.js';
import {prepareRoadNetwork,buildRoadSurfaces,isPath,inside,corridor,intersect} from './road-network.js';
import {buildCrossings,crossingPaint} from './crossing-builder.js';
import {trafficControls,lineMarkings,arrowPositions} from './lane-markings.js';
import {urbanBase,yardSurface,areaHeight,gardenIndex,gardenPlants,playgroundLayout,nearPolygon} from './yard-layout.js';
import {renderTransit,railIndex} from './transit-layout.js';
import {createTransitAssets,updateTransitAssets,disposeTransitAssets,transitOverview,createTransitMarkers,applyTransitLod,rescaleTransitOverview} from './transit-visuals.js';
import {createMarkerCache,disposeMarkerCache,layoutMapMarkers,markerInfo,pickMapMarker} from './map-markers.js';
import {layoutBusinesses} from './business-layout.js';
import {createBusinessAssets,updateBusinessAssets,disposeBusinessAssets,addBusinessVisual,applyBusinessLod,pickBusiness,visibleBusinesses,buildingHit,shadeBuildings} from './business-render.js';
import {parkingLayout} from './parking-layout.js';
import {BusinessRoofEffects,installBusinessRoofShader} from './business-roof-effects.js';
import {canopyTexture,forestSurfaceUV} from './forest-texture.js';
import {applyVisualSettings} from './visual-settings.js';
import {classify,validateConfig,validateChunk,roadStyle} from './classifier.js';
import {createBuildingPlanner,buildingFootprints,facadeLayout} from './building-layout.js';
import {buildingMesh} from './roof-builder.js';
import {roofDetails} from './roof-details.js';
import {polygons,lines,points,inPolygon,bounds,rand,hash,flat,volume,stroke,rectangle,Batch,GridIndex,nearestSegment,pathSample,pathLength,segmentDistance,triangles} from './geometry.js';

const smooth=THREE.MathUtils.smoothstep, clamp=THREE.MathUtils.clamp;
const material=(color,basic=false)=>basic?new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}):new THREE.MeshStandardMaterial({color,roughness:.94,side:THREE.DoubleSide});
const pose=(x,y,z,sx,sy,sz,angle=0)=>({x,y,z,sx,sy,sz,angle});
function instances(group,geometry,mat,poses,shadow=false){if(!poses.length){geometry.dispose();return;}const mesh=new THREE.InstancedMesh(geometry,mat,poses.length),dummy=new THREE.Object3D(),scale=group.userData.terrainScale,elevations=scale===undefined?null:new Float32Array(poses.length*2);poses.forEach((p,i)=>{const raw=p.terrainOffset??group.userData.rawHeightAt?.(p.x,p.z)??0;if(elevations){elevations[i*2]=p.y;elevations[i*2+1]=raw;}dummy.position.set(p.x,p.y+raw*(scale??0),p.z);dummy.scale.set(p.sx,p.sy,p.sz);dummy.rotation.set(0,p.angle,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});if(elevations)mesh.userData.terrainElevation=elevations;mesh.instanceMatrix.needsUpdate=true;mesh.castShadow=shadow;mesh.receiveShadow=shadow;mesh.computeBoundingSphere();group.add(mesh);}
function radialTexture(cloud=false){const n=64,bytes=new Uint8Array(n*n*4);for(let z=0;z<n;z++)for(let x=0;x<n;x++){const a=(x+.5)/n*2-1,b=(z+.5)/n*2-1;let d=Math.hypot(a,b);if(cloud)d=Math.min(d,Math.hypot(a*.9+.32,b*1.3),Math.hypot(a*.9-.36,b*1.2+.09));const alpha=Math.max(0,1-d);const i=(z*n+x)*4;bytes[i]=bytes[i+1]=bytes[i+2]=255;bytes[i+3]=Math.round(255*alpha**(cloud?1.8:2.3));}const tex=new THREE.DataTexture(bytes,n,n);tex.magFilter=tex.minFilter=THREE.LinearFilter;tex.needsUpdate=true;return tex;}
function closeRing(r){return r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]?r:[...r,r[0]];}


// Sprites use Three.js shared geometry. Materials/textures are renderer-owned;
// unique chunk geometries are reference-counted across mounted groups.
function geometries(group){const found=new Set();group.traverse(o=>{if(!o.isSprite&&o.geometry)found.add(o.geometry);});return found;}
function disposeGroup(group,refs=null,owned=null){for(const g of owned??geometries(group)){if(refs&&refs.has(g)){const n=refs.get(g)-1;if(n>0){refs.set(g,n);continue;}refs.delete(g);}g.dispose();}group.traverse(o=>{if(o.isInstancedMesh)o.dispose();});group.removeFromParent();group.clear();}

/** Independent of the DOM, simulation and database. Scene, camera and render loop are owned by the caller. */
export class WorldRenderer {
 constructor(scene,config,{frameId,groundBounds=[-1000,-1000,1000,1000],terrain=null}={}){
  if(!frameId)throw Error('A shared metric frameId is required');this.scene=scene;this.config=validateConfig(config);this.frameId=frameId;if(terrain&&terrain.frameId!==frameId)throw Error('Terrain frame mismatch');this.terrain=terrain;this.groundBounds=groundBounds;this.terrainMeshes=new Map();this.chunks=new Map();this.owners=new Map();this.geometryRefs=new Map();this.visibilityRevision=0;this.evictions=0;this.disposed=false;this.night=true;this.span=700;this.root=new THREE.Group();this.root.name='WOC WorldRenderer';scene.add(this.root);this.materials={};this.colors={};this.textures=[];
  const m=(id,n,d,basic=false)=>{this.materials[id]=material(n,basic);this.colors[id]=[n,d];};const t=config.theme;
  for(const [id,p] of Object.entries(config.profiles)){m(id,p.night,p.day,['road','water'].includes(p.family)||['area.parking','area.parking_space','prop.coast'].includes(id));if(p.family==='building'){const dark=c=>'#'+new THREE.Color(c).multiplyScalar(.62).getHexString();m(id+'.wall',dark(p.night),dark(p.day));}}
  m('ground',t.groundNight,t.groundDay);m('sidewalk',t.sidewalkNight,t.sidewalkDay,true);m('curb',t.curbNight,t.curbDay,true);m('mark',t.markNight??'#b8b8ab',t.markDay??'#e5e5d8',true);m('window',t.windowNight,t.windowDay);m('litWindow','#e5af69','#597383');m('buildingDoor','#393f40','#626664');m('buildingTrim','#646c6a','#b0b3ac');m('buildingRail','#3f494a','#666e6b');m('buildingFireDoor','#8b4744','#a85a52');m('roofHelipad','#485456','#677376');m('roofHelipadMark','#dfdfd1','#f0efdc',true);m('roofTrim','#606a70','#a5aba8');m('roofChimney','#5b5754','#8d8279');m('roofSolar','#283b4b','#344e61');m('roofWindow','#354b58','#69828d');this.materials.litWindow.emissive.set('#ffc77e');m('trunk','#463f38','#716047');m('pole','#43505a','#67747b');m('signalRed','#8b151c','#73191c');this.materials.signalRed.emissive.set('#e32b36');m('signalGreen','#235b37','#235b37');m('sandRoad','#524b42','#a99e85',true);
  m('bridgeConcrete','#69716f','#a8aba5');m('bridgeWood','#655a49','#aa9577');m('bridgeRail','#8e9b9b','#b5bdbb');
  m('coastOuter',t.coastOuterNight??'#165068',t.coastOuterDay??'#5399ad',true);m('coastInner',t.coastInnerNight??'#23778a',t.coastInnerDay??'#78bcca',true);
  const lightTexture=radialTexture();this.textures.push(lightTexture);this.materials.lightPool=new THREE.MeshBasicMaterial({color:'#e7d3b0',map:lightTexture,transparent:true,opacity:t.lightPoolOpacity??.31,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
  this.materials.lampHead=new THREE.MeshStandardMaterial({color:'#dac9a8',emissive:t.lampColor,emissiveIntensity:1.8});
  const cloudTex=radialTexture(true);this.textures.push(cloudTex);this.cloudGroup=new THREE.Group();this.root.add(this.cloudGroup);this.cloudMat=new THREE.SpriteMaterial({map:cloudTex,color:'#b8cbd8',transparent:true,opacity:0,depthWrite:false});this.clouds=[];
  for(let i=0;i<13;i++){const s=new THREE.Sprite(this.cloudMat);s.renderOrder=90;this.cloudGroup.add(s);this.clouds.push(s);}
  const [x,z,X,Z]=groundBounds;const g=new THREE.Mesh(new THREE.PlaneGeometry(X-x,Z-z).rotateX(-Math.PI/2),this.materials.ground);g.position.set((x+X)/2,-.12,(z+Z)/2);g.receiveShadow=true;this.root.add(g);this.flatGround=g;if(terrain){g.visible=false;for(const t of terrain.tiles.values())this.addTerrainMesh(t);}
  this.transitAssets=createTransitAssets(config);
  this.businessAssets=createBusinessAssets(config);this.businessRoofEffects=new BusinessRoofEffects();this.businessRoofMaterials=new Set();this.businessRoofKey=null;this.businessFilter=null;this.businessHover=null;this.viewportHeight=600;this.businessDirty=true;this.businessVisibilityKey='';this.transitFilter=null;this.markerCache=createMarkerCache();this.markerClusters=[];this.markerCamera=null;this.viewportWidth=800;for(const [id,p] of Object.entries(config.profiles))if(p.family==='building'){this.materials[id].vertexColors=true;this.materials[id+'.wall'].vertexColors=true;installBusinessRoofShader(this.materials[id]);this.businessRoofMaterials.add(this.materials[id]);}
  const canopy=canopyTexture();this.textures.push(canopy);for(const id of Object.keys(this.materials))if(id.startsWith('area.forest.'))this.materials[id].map=canopy;this.markerViewKey=null;this.lodSpan=null;
  this.roadColors=this.makeRoadColors(config);
  this.setNight(true);
 }
 heightAt(x,z){return this.terrain?.height(x,z)??0;}
 addTerrainMesh(tile){const old=this.terrainMeshes.get(tile.id);if(old){old.geometry.dispose();old.removeFromParent();}const mesh=new THREE.Mesh(this.terrain.mesh(tile),this.materials.ground);mesh.receiveShadow=true;this.root.add(mesh);this.terrainMeshes.set(tile.id,mesh);if(this.overviewTerrainMaterial)this.updateFineTerrainMaterial(mesh);this.cullKey=null;mesh.userData.bounds=chunkBounds(mesh,{terrain:this.terrain}).current;mesh.userData.bufferBytes=estimateGeometryBytes(mesh);}
 setTerrainTile(tile){if(!this.terrain)throw Error('Terrain field not configured');const current=this.terrain.tiles.get(tile.id);if(current){if(current.samplesDm.length!==tile.samplesDm?.length||current.samplesDm.some((v,i)=>v!==tile.samplesDm[i]))throw Error('Terrain tiles are immutable while loaded');return;}this.terrain.setTile(tile);this.addTerrainMesh(this.terrain.tiles.get(tile.id));}
 removeTerrainTile(id){if(!this.terrain)return false;for(const c of this.chunks.values())if(c.terrainDependencies?.has(id))throw Error('Terrain tile is still in use: '+id);const mesh=this.terrainMeshes.get(id);if(mesh){mesh.geometry.dispose();mesh.removeFromParent();this.terrainMeshes.delete(id);this.cullKey=null;}return this.terrain.removeTile(id);}
 applyTerrainScale(scale){
  if(!this.terrain||scale===this.terrain.scale)return;this.terrain.setScale(scale);
  for(const mesh of this.terrainMeshes.values()){rescaleTerrainGeometry(mesh.geometry,scale);mesh.userData.bounds=chunkBounds(mesh,{terrain:this.terrain}).current;}
  for(const c of this.chunks.values()){
   c.group.traverse(o=>{if(o.isInstancedMesh&&o.userData.terrainElevation){const a=o.userData.terrainElevation,m=o.instanceMatrix.array;for(let i=0;i<o.count;i++)m[i*16+13]=a[i*2]+a[i*2+1]*scale;o.instanceMatrix.needsUpdate=true;o.computeBoundingBox();o.computeBoundingSphere();}else if(o.geometry)rescaleTerrainGeometry(o.geometry,scale);});
   rescaleTransitOverview(c.groups.railOverview,this.terrain);
   for(const e of c.businessEntries){e.terrainBase=e.terrainRaw*scale;if(e.signGroup)e.signGroup.position.y=e.terrainBase;}
   for(const e of c.transitEntries)e.sprite.position.y=(e.location.kind==='station'?8:4)+this.heightAt(...e.location.position);
   this.refreshChunkBounds(c);this.applyLod(c);
  }
  this.cullKey=null;this.root.updateMatrixWorld(true);this.refreshBusinesses();
 }
 setVisualSettings(settings){
  const prev=this.config.theme,next=applyVisualSettings(this.config,settings),t=next.theme;this.config=next;this.applyTerrainScale(t.terrainScale);
  if(['markWidthM','markDashM','markGapM'].some(k=>prev[k]!==t[k]))for(const c of this.chunks.values()){const old=c.geometries;c.rebuildMarkings(t);const next=geometries(c.group);for(const g of old)if(!next.has(g))this.geometryRefs.delete(g);for(const g of next)if(!old.has(g))this.geometryRefs.set(g,(this.geometryRefs.get(g)??0)+1);c.geometries=next;this.refreshChunkBounds(c);this.measureChunk(c);}this.cullKey=null;
  for(const [id,p] of Object.entries(next.profiles)){this.colors[id]=[p.night,p.day];if(p.family==='building'){const dark=c=>'#'+new THREE.Color(c).multiplyScalar(.62).getHexString();this.colors[id+'.wall']=[dark(p.night),dark(p.day)];}}
  for(const key of ['ground','sidewalk','curb','window','coastOuter','coastInner','mark'])if(t[key+'Night']&&t[key+'Day'])this.colors[key]=[t[key+'Night'],t[key+'Day']];
  this.roadColors=this.makeRoadColors(next);
  this.materials.lampHead.emissive.set(t.lampColor);this.materials.lightPool.opacity=t.lightPoolOpacity??.31;this.setNight(this.night);
 }
 setNight(night){this.night=Boolean(night);for(const [id,c] of Object.entries(this.colors))this.materials[id].color.set(c[this.night?0:1]);this.materials.litWindow.emissiveIntensity=this.night?(this.config.theme.windowEmission??1.2):0;this.materials.lampHead.emissiveIntensity=this.night?(this.config.theme.lampEmission??1.5):0;this.materials.signalRed.emissiveIntensity=this.night?.65:.15;this.updateRoadPalette();this.updateBuildingPalette();updateBusinessAssets(this.businessAssets,this.config,this.night);this.businessDirty=true;updateTransitAssets(this.transitAssets,this.config,this.night);for(const c of this.chunks.values())this.applyLod(c);this.refreshBusinesses();}
 makeRoadColors(config){const asphalt=config.profiles['road.local'];return Object.entries(config.profiles).filter(([id,p])=>p.family==='road'||['area.parking','area.parking_space'].includes(id)).map(([id,p])=>{const near=id==='road.path'?p:asphalt??p;return {id,near:[new THREE.Color(near.night),new THREE.Color(near.day)],far:[new THREE.Color(p.overviewNight??p.night),new THREE.Color(p.overviewDay??p.day)]};});}
 updateBuildingPalette(){const t=this.config.theme,k=this.night?0:1,blend=smooth(this.span,t.buildingOverviewStartM??500,t.buildingOverviewFullM??2200),target=new THREE.Color(t[this.night?'buildingOverviewNight':'buildingOverviewDay']??(this.night?'#a1aaa8':'#b8b9b1'));for(const [id,p] of Object.entries(this.config.profiles))if(p.family==='building'){const m=this.materials[id];m.color.set(this.colors[id][k]).lerp(target,blend*.8);m.emissive.set(target);m.emissiveIntensity=blend*(this.night?.18:.08);}}
 updateRoadPalette(){const t=this.config.theme,k=this.night?0:1,blend=smooth(this.span,t.roadOverviewStartM??450,t.roadOverviewFullM??2300);for(const r of this.roadColors)this.materials[r.id].color.copy(r.near[k]).lerp(r.far[k],blend);}
 setChunk(chunk,{deferRefresh=false}={}){validateChunk(chunk,this.frameId);for(const f of chunk.features){const owner=this.owners.get(f.id);if(owner!==undefined&&owner!==chunk.id)throw Error(`Feature ${f.id} belongs to ${owner}, not ${chunk.id}`);}
  const terrainDependencies=this.terrain?.requiredTiles(chunk);const group=new THREE.Group();group.name=chunk.id;let built;try{const started=performance.now();built=this.compile(chunk,group);built.stats.compileMs=performance.now()-started;built.terrainDependencies=terrainDependencies;}catch(e){disposeGroup(group);throw e;}this.removeChunk(chunk.id,{deferRefresh:true});this.root.add(group);this.chunks.set(chunk.id,built);this.businessRoofEffects.attach(chunk.id,built.groups.structures,this.businessRoofMaterials);for(const f of chunk.features)this.owners.set(f.id,chunk.id);built.geometries=geometries(group);for(const g of built.geometries)this.geometryRefs.set(g,(this.geometryRefs.get(g)??0)+1);this.refreshChunkBounds(built);this.measureChunk(built);this.applyLod(built);this.cullKey=null;this.businessDirty=true;if(!deferRefresh)this.refreshBusinesses();return built.stats;
 }
 removeChunk(id,{deferRefresh=false}={}){const c=this.chunks.get(id);if(!c)return false;for(const fid of c.ids)this.owners.delete(fid);this.businessRoofEffects.detach(id);disposeGroup(c.group,this.geometryRefs,c.geometries);this.chunks.delete(id);this.evictions++;this.cullKey=null;this.markerClusters=[];this.businessDirty=true;if(!deferRefresh)this.refreshBusinesses();return true;}
 compile(chunk,group){
  const groups=Object.fromEntries(['bridges','bridgeDetails','terrain','street','minorStreet','structures','buildingOverview','windows','buildingDetails','roofDetails','trees','lamps','pools','markings','crossings','signals','yardDetails','rail','railDetails','transitStops','transitStations','transitProps','railOverview','transitMarkers','businessSigns','businessMarkers'].map(k=>{const g=new THREE.Group();g.name=k;group.add(g);return [k,g];}));const batches=Object.fromEntries(['bridges','bridgeDetails','terrain','street','minorStreet','structures','buildingOverview','roofDetails','markings','crossings','yardDetails','rail','railDetails','transitStops','transitStations'].map(k=>[k,new Batch(this.terrain&&!['structures','roofDetails','bridges','bridgeDetails'].includes(k)?(g)=>g.getAttribute('terrainElevation')?g:this.terrain.drape(g):null)]));
  const terrain=this.terrain,heightAt=(x,z)=>this.heightAt(x,z);if(terrain){for(const k of ['trees','lamps','pools','signals','yardDetails','transitProps','windows','buildingDetails'])groups[k].userData.terrainScale=terrain.scale;for(const k of ['trees','lamps','pools','signals','yardDetails','transitProps'])groups[k].userData.rawHeightAt=(x,z)=>terrain.height(x,z,1);}
  const fts=chunk.features.map(f=>({f,p:classify(f,this.config)}));const known=fts.filter(x=>x.p);const ownedIds=new Set(chunk.features.map(f=>f.id));const context=(chunk.context??[]).filter(f=>!ownedIds.has(f.id)).map(f=>({f,p:classify(f,this.config)})).filter(x=>x.p);const environment=[...known,...context];const stats={features:fts.length,classified:known.length,skipped:fts.length-known.length,profiles:{},trees:0,lamps:0,buildings:0,gardenPlants:0,parkingMarkings:0,playgrounds:0,parkingConnected:0,parkingUnconnected:0,transitTracks:0,busStops:0,railStations:0,railPlatforms:0,railCrossings:0,businesses:0,businessSigns:0,businessTypes:{}};for(const {p} of known)stats.profiles[p.id]=(stats.profiles[p.id]??0)+1;
  const obstacle=new GridIndex(),urban=new GridIndex(),roadIndex=new GridIndex(),mappedLamps=new GridIndex(),placedTrees=new GridIndex(),explicitTrees=new GridIndex();const allRoads=[];const treePos={},playParts={frame:[],equipment:[],ramp:[]};const land=gardenIndex(environment);const windows=[[],[]],details={door:[],trim:[],rail:[],fireDoor:[]},poles=[],heads=[],arms=[],pools=[],signalPoles=[],signalHeads=[],signalLamps=[],signalInactive=[];
  for(const {f,p} of environment){if(p.family==='building'||(p.family==='area'&&urbanBase(p.id))||(p.family==='water'&&polygons(f.geometry).length)){for(const r of (p.family==='building'?buildingFootprints(f):polygons(f.geometry))){const b=bounds(r[0]);if(p.family==='building'||p.family==='water')obstacle.add(b,{rings:r});if(p.family==='building')urban.add([b[0]-55,b[1]-55,b[2]+55,b[3]+55],{rings:r,b,building:true});else if(urbanBase(p.id))urban.add(b,{rings:r});}}
   if(p.id==='prop.lamp')for(const q of points(f.geometry))mappedLamps.add([q[0]-24,q[1]-24,q[0]+24,q[1]+24],q);if(p.family==='tree'){const pts=[...points(f.geometry)];for(const line of lines(f.geometry))for(let d=4;d<pathLength(line);d+=8){const q=pathSample(line,d);if(q)pts.push(q.p);}for(const q of pts)explicitTrees.add([q[0]-5,q[1]-5,q[0]+5,q[1]+5],q);}}
  const isUrban=q=>urban.query(q).some(o=>o.building?(q[0]>=o.b[0]-55&&q[0]<=o.b[2]+55&&q[1]>=o.b[1]-55&&q[1]<=o.b[3]+55):inPolygon(q,o.rings));
  for(const {f,p} of environment)if(p.family==='road'){if(f.tags.tunnel&&f.tags.tunnel!=='no'||grade(f.tags)<0)continue;for(const line of lines(f.geometry)){const q=pathSample(line,pathLength(line)/2)?.p;if(!q)continue;const s=roadStyle(f.tags,p,isUrban(q));const r={f,p,line,s,levels:roadLevels(f.tags,s)};allRoads.push(r);const b=bounds(line),margin=s.widthM/2+Math.max(s.leftM,s.rightM)+4;roadIndex.add([b[0]-margin,b[1]-margin,b[2]+margin,b[3]+margin],r);}}
  const rails=railIndex(environment);
  const bridgePlan=planBridges(allRoads,environment,[...chunk.features,...(chunk.context??[])],terrain);for(const r of allRoads)bridgePlan.attach(r);
  const profile=r=>bridgePlan.get(r.f,r.source?.line??r.line),project=(g,r)=>projectBridgeGeometry(g,profile(r),terrain,r.levels.base);
  stats.bridges=0;for(const b of bridgePlan.bridges)if(ownedIds.has(b.f.id)){buildBridge(b,terrain,batches.bridges,batches.bridgeDetails);stats.bridges++;}
  for(const a of bridgePlan.approaches)if(ownedIds.has(a.f.id))buildApproach(a,terrain,batches.bridges);
  const allFeatures=[...chunk.features,...(chunk.context??[])],planner=createBuildingPlanner(environment,this.config,allFeatures),helipads=new GridIndex();
  for(const f of allFeatures)if(f.tags.aeroway==='helipad'){const locations=[...points(f.geometry),...polygons(f.geometry).map(r=>{const b=bounds(r[0]);return [(b[0]+b[2])/2,(b[1]+b[3])/2];})];for(const q of locations)helipads.add([q[0],q[1],q[0],q[1]],q);}
  const allBusinesses=layoutBusinesses(allFeatures,environment,allRoads,new Set(allFeatures.map(f=>f.id)),planner.plan).filter(b=>this.businessAssets[b.type]);
  const businesses=allBusinesses.filter(b=>ownedIds.has(b.id)),shopBuildings=new Set(allBusinesses.filter(b=>b.sign&&!['fire_station','hospital','industrial','warehouse','church','police'].includes(b.type)).map(b=>b.buildingId));
  stats.buildingArchetypes={};stats.buildingRoofs={};stats.buildingDetails=0;stats.roofSegments=0;stats.roofDetails=0;stats.solarGroups=0;stats.solarModules=0;
  function blocked(q,radius=0){return rails.query(q,radius+3).some(r=>grade(r.f.tags)===0&&nearestSegment(q,r.line).d<radius+2)|| obstacle.query(q,radius).some(o=>inPolygon(q,o.rings)||o.rings.some(r=>r.slice(1).some((b,i)=>segmentDistance(q,r[i],b)<radius)))||roadIndex.query(q,radius).some(r=>nearestSegment(q,r.line).d<r.s.widthM/2+Math.max(r.s.leftM,r.s.rightM)+radius);}
  function addTree(q,id,seed,explicit=false,scale=1){
   const p=this.config.profiles[id];if(!p)return false;
   const shrub=p.shape==='shrub',height=p.heightM*(.75+rand(seed+'h')*.5)*scale,radius=height*(shrub?.63:p.shape==='conifer'||p.shape==='palm'?.20:.29),gap=shrub?1.7:4;
   if(!explicit&&(blocked(q,Math.max(radius+.5,shrub?1:2.5))||explicitTrees.query(q).some(a=>Math.hypot(a[0]-q[0],a[1]-q[1])<5)||land.mapped.query(q,radius).some(o=>yardSurface(o.profile)&&nearPolygon(q,o.rings,radius))))return false;
   if(placedTrees.query(q,4).some(a=>Math.hypot(a[0]-q[0],a[1]-q[1])<gap))return false;
   const a=treePos[id]??(treePos[id]={trunks:[],crowns:[],extra:[]});
   if(!shrub)a.trunks.push(pose(q[0],height*.28,q[1],.24*scale,height*.56,.24*scale));
   a.crowns.push(pose(q[0],height*(shrub?.48:.70),q[1],radius,height*(shrub?.50:.30),radius,rand(seed+'yaw')*6.28));
   if(p.shape==='palm')for(let i=0;i<5;i++)a.extra.push(pose(q[0]+Math.cos(i*1.256)*radius*.7,height*.78,q[1]+Math.sin(i*1.256)*radius*.7,radius,.16,radius*.26,i*1.256));
   placedTrees.add([q[0],q[1],q[0],q[1]],q);stats.trees++;return true;
  }
  const tree=addTree.bind(this);
  const gardenBlocked=(q,r)=>blocked(q,r)||explicitTrees.query(q,r+3).some(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<r+3)||waterLines.query(q,r+6).some(o=>nearestSegment(q,o.line).d<o.width+r);
  const waterLines=new GridIndex();for(const {f,p} of environment)if(p.family==='water')for(const line of lines(f.geometry)){const b=bounds(line),width=f.tags.waterway==='river'?6:f.tags.waterway==='canal'?4:1.25;waterLines.add([b[0]-width,b[1]-width,b[2]+width,b[3]+width],{line,width});}
  // Explicit trees and tree rows remain separate from textured woodland.
  for(const {f,p} of known)if(p.family==='tree'){points(f.geometry).forEach((q,i)=>tree(q,p.id,f.id+i,true));for(const line of lines(f.geometry))for(let d=4;d<pathLength(line);d+=8){const q=pathSample(line,d);if(q)tree(q.p,p.id,f.id+d,true);}}
  const placeOnRoad=(p,r,anchor=null,oldBase=0)=>{const plan=r&&profile(r);if(plan?.sample){const [lift,raw]=plan.sample(...(anchor??[p.x,p.z]));p.y+=lift-oldBase;p.terrainOffset=raw;}return p;};
  const lamp=(q,dir=[1,0],side=1,r=null)=>{const put=(...args)=>placeOnRoad(pose(...args),r,q);const h=5.7,n=[-dir[1]*side,dir[0]*side],a=Math.atan2(-n[1],n[0]);poles.push(put(q[0],h/2,q[1],.12,h,.12));arms.push(put(q[0]+n[0]*.55,h-.14,q[1]+n[1]*.55,1.1,.10,.11,a));heads.push(put(q[0]+n[0]*1.1,h-.22,q[1]+n[1]*1.1,.46,.14,.28,a));pools.push(put(q[0]+n[0]*2.5,.47,q[1]+n[1]*2.5,17,1,12,Math.atan2(-dir[1],dir[0])));stats.lamps++;};
  function findRoad(q,max=20,tags={}){let best=null;for(const r of roadIndex.query(q,max)){if(!motorRoad(r)||grade(r.f.tags)!==grade(tags))continue;const n=projectOnRoad(q,r.line);if(n&&n.d<max&&(!best||n.d<best.d-.01||Math.abs(n.d-best.d)<.01&&roadRank(r.f.tags)>roadRank(best.r.f.tags)))best={...n,r};}return best;}
  const offsetPoint=(q,dir,n)=>[q[0]-dir[1]*n,q[1]+dir[0]*n];
  const advance=(q,dir,d)=>[q[0]+dir[0]*d,q[1]+dir[1]*d];
  const sameGrade=(a,b)=>grade(a.f.tags)===grade(b.f.tags);
  const network=prepareRoadNetwork(allRoads,this.config.roadGeometry),surface=buildRoadSurfaces(network,r=>ownedIds.has(r.f.id));
  const trafficFeatures=environment.map(x=>x.f);
  const crossings=buildCrossings(network,trafficFeatures,surface.masks);
  const traffic=trafficControls(network,trafficFeatures,crossings,pathSample);
  const paint=(batch,key,polys,y,r=null)=>{for(const polygon of polys){const g=flat(polygon,y);batch.add(key,r?project(g,r):g);}};
  const geometryOptions=this.config.roadGeometry??{},visibleSurfaces=new Map(surface.results.map(x=>[x.r,x.asphalt]));
  // Only owned features emit triangles; context is used for clipping and matching.
  for(const item of surface.results){
   const {r,asphalt,curb,sidewalk}=item,levels=r.levels,street=minorRoad(r.f.tags)?batches.minorStreet:batches.street;
   const unpaved=['unpaved','gravel','ground','dirt','sand','fine_gravel','compacted'].includes(r.s.surface);
   paint(street,unpaved?'sandRoad':isPath(r)&&r.s.surface==='asphalt'?'road.local':r.p.id,asphalt,levels.asphalt,r);
   paint(street,'curb',curb,levels.curb,r);
   paint(street,'sidewalk',sidewalk,levels.sidewalk,r);
  }
  for(const c of crossings)if(ownedIds.has(c.id)){for(const p of crossingPaint(c))paint(batches.crossings,'prop.crossing',p,c.road.levels.base+.52,c.road);}
  for(const ctrl of traffic.controls)if(ownedIds.has(ctrl.id)){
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
  const ownedRoads=network.roads.filter(r=>ownedIds.has(r.f.id));
  function generateMarkings(batch,theme){
   const options={...geometryOptions,widthM:theme.markWidthM??geometryOptions.widthM??.12,dashM:theme.markDashM??geometryOptions.dashM??3,gapM:theme.markGapM??geometryOptions.gapM??6};
   for(const r of ownedRoads){
    const {line,levels}=r,length=pathLength(line),reserved=[...(traffic.reserved.get(r)??[])],visible=visibleSurfaces.get(r);
    if(!visible?.length||isPath(r))continue;
    const clear=q=>inside(q,visible)&&!roadIndex.query(q,20).some(o=>o!==r.source&&!isPath(o)&&sameGrade(o,r)&&nearestSegment(q,o.line).d<o.s.widthM/2+(options.clearanceM??1.2));
    const arrows=arrowPositions(r,length,pathSample,clear,reserved);
    for(const mark of lineMarkings(r,length,pathSample,clear,reserved,options))batch.add('mark',project(stroke(mark.line,mark.width,levels.base+.51),r));
    for(const arrow of arrows)drawArrow(batch,arrow.p,arrow.dir,arrow.turns,arrow.width,levels.base+.51,r);
   }
  }
  generateMarkings(batches.markings,this.config.theme);
  const rebuildMarkings=theme=>{const next=new THREE.Group(),batch=new Batch(terrain?g=>g.getAttribute('terrainElevation')?g:terrain.drape(g):null);try{generateMarkings(batch,theme);batch.flush(next,this.materials);}catch(e){disposeGroup(next);throw e;}finally{batch.dispose();}for(const m of [...groups.markings.children]){m.geometry?.dispose();m.removeFromParent();}for(const m of [...next.children])groups.markings.add(m);};
  for(const r of ownedRoads){
   const {f,p,line,s,levels}=r,raised=levels.base,l=s.leftM,rr=s.rightM;
   if((!raised||profile(r)?.bridge)&&s.lightSpacingM>0){const length=pathLength(line),step=s.lightSpacingM,start=Math.min(length*.5,step*(.35+rand(f.id+'lamp')*.3));for(let d=start,i=0;d<length-7;d+=step,i++){const q=pathSample(line,d);if(!q||(!isUrban(q.p)&&f.tags.lit!=='yes'))continue;const side=i%2?1:-1,offset=s.widthM/2+(side===1?l:rr)*.65+.25,n=[-q.dir[1]*side,q.dir[0]*side],pos=[q.p[0]+n[0]*offset,q.p[1]+n[1]*offset];if(mappedLamps.query(pos,20).some(q=>Math.hypot(q[0]-pos[0],q[1]-pos[1])<20)||obstacle.query(pos).some(o=>inPolygon(pos,o.rings))||roadIndex.query(pos).some(o=>o.f.id!==r.f.id&&nearestSegment(pos,o.line).d<o.s.widthM/2+1))continue;lamp(pos,q.dir,-side,r);mappedLamps.add([pos[0]-24,pos[1]-24,pos[0]+24,pos[1]+24],pos);}}
  }
  for(const {f,p} of known){
   if(p.family==='building'){
    let rendered=false;
    for(const [part,rings] of buildingFootprints(f).entries()){
     const plan=planner.plan(f,part);if(!plan)continue;rendered=true;
     stats.buildingArchetypes[plan.kind]=(stats.buildingArchetypes[plan.kind]??0)+1;
     stats.buildingRoofs[plan.roof]=(stats.buildingRoofs[plan.roof]??0)+1;
     const mesh=buildingMesh(plan);stats.roofSegments+=mesh.segments.length;const base=terrain?terrain.buildingBase(rings,1):{min:0,max:0},rigid=g=>terrain?terrain.rigid(g,base.max):g;if(terrain){batches.buildingOverview.add(p.id,flat(rings,.40),f.id);const depth=base.max-base.min;if(depth>.08&&f.tags.building!=='roof')batches.structures.add(p.id+'.wall',terrain.foundation(volume(rings,depth),base.min),f.id);}
     if(f.tags.building!=='roof')for(const detail of roofDetails(plan,mesh,this.config.roofDetails,plan.kind==='hospital'?helipads.query([(plan.axes.loU+plan.axes.hiU)/2*plan.axes.dir[0]+(plan.axes.loV+plan.axes.hiV)/2*plan.axes.n[0],(plan.axes.loU+plan.axes.hiU)/2*plan.axes.dir[1]+(plan.axes.loV+plan.axes.hiV)/2*plan.axes.n[1]],Math.max(100,plan.axes.length,plan.axes.width)):[])){batches.roofDetails.add(detail.material,rigid(detail.geometry));stats.roofDetails++;if(detail.solarModules){stats.solarGroups++;stats.solarModules+=detail.solarModules;}}
     batches.structures.add(p.id,rigid(mesh.roof),f.id);batches.structures.add(p.id+'.wall',rigid(mesh.walls),f.id);
     const b=bounds(rings[0]),q=[(b[0]+b[2])/2,(b[1]+b[3])/2],radius=Math.hypot(b[2]-b[0],b[3]-b[1])/2+45;
     if(f.tags.building!=='roof')for(const detail of facadeLayout(mesh.facadePlan,roadIndex.query(q,radius),shopBuildings.has(f.id))){
      detail.terrainOffset=base.max;if(detail.material==='window'||detail.material==='litWindow')windows[detail.material==='litWindow'?1:0].push(detail);else details[detail.material].push(detail);
      stats.buildingDetails++;
     }
    }
    if(rendered)stats.buildings++;
   }else if(p.family==='area'||p.family==='water'){
    const y=p.family==='water'?(p.id==='water.sea'?.025:.165):areaHeight(p.id)??(p.id==='area.beach'?.13:.09+Object.keys(this.config.profiles).indexOf(p.id)*.0008);
    for(const rings of polygons(f.geometry)){if(!['area.parking','area.parking_space'].includes(p.id))batches.terrain.add(p.id,flat(rings,y));if(p.family==='water'&&p.id!=='water.sea'){for(const r of rings)batches.terrain.add('coastOuter',stroke(r,2.7,y+.012));}
     if(p.id==='area.residential'&&p.gardenSpacingM>0){
      for(const plant of gardenPlants(f.id,rings,p.gardenSpacingM,land,gardenBlocked))if(tree(plant.p,plant.id,plant.seed,false,plant.scale))stats.gardenPlants++;
     }
     if(p.id==='area.parking'||p.id==='area.parking_space'){
      const b=bounds(rings[0]),center=[(b[0]+b[2])/2,(b[1]+b[3])/2],radius=Math.hypot(b[2]-b[0],b[3]-b[1])/2+12;
      const spaces=p.id==='area.parking'?land.mapped.query(center,radius).filter(o=>o.profile==='area.parking_space').map(o=>[o.rings]).filter(o=>intersect([rings],o).length):[];
      const blockedAreas=[...obstacle.query(center,radius).map(o=>[o.rings]),...land.mapped.query(center,radius).filter(o=>o.id!==f.id&&['area.playground','area.paved','area.forest.mixed','area.forest.conifer','area.forest.broadleaf','area.park'].includes(o.profile)).map(o=>[o.rings])];
      const layout=parkingLayout(rings,f.tags,network,surface.masks,blockedAreas,spaces);
      paint(batches.terrain,p.id,layout.surface,y);
      paint(batches.terrain,'road.local',layout.connector,.151);
      for(const stall of layout.stalls){batches.yardDetails.add('mark',stroke(stall.line,.10,.19));stats.parkingMarkings++;}
      if(layout.connected)stats.parkingConnected++;else stats.parkingUnconnected++;
     }
     if(p.id==='area.playground'){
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
     if(p.family==='area'&&p.treeSpacingM>0&&!p.id.startsWith('area.forest.')){const b=bounds(rings[0]),step=p.treeSpacingM;let attempts=0;for(let x=Math.floor(b[0]/step)*step;x<b[2]&&attempts<24000;x+=step)for(let z=Math.floor(b[1]/step)*step;z<b[3]&&attempts++<24000;z+=step){const seed=f.id+':'+x+':'+z,q=[x+rand(seed+'x')*step*.8,z+rand(seed+'z')*step*.8];if(inPolygon(q,rings))tree(q,p.treeProfile==='mixed'?(rand(seed)>.45?'tree.broadleaf':'tree.conifer'):p.treeProfile,seed);}}
    }
    if(p.family==='water')for(const line of lines(f.geometry))batches.terrain.add(p.id,stroke(line,f.tags.waterway==='river'?12:f.tags.waterway==='canal'?8:2.5,.167));
   }else if(p.family==='prop'){
    if(p.shape==='coast'){for(const l of lines(f.geometry)){batches.terrain.add('coastOuter',stroke(l,8,.068));batches.terrain.add('coastInner',stroke(l,2.4,.072));}}
    if(p.shape==='pier'){for(const r of polygons(f.geometry))batches.street.add(p.id,flat(r,.33));for(const l of lines(f.geometry))batches.street.add(p.id,stroke(l,3,.33));}
    if(p.shape==='lamp')for(const q of points(f.geometry)){const n=findRoad(q,40,f.tags);lamp(q,n?.dir??[1,0],1,n?.r);}

   }
  }
  const transitParts={},overviewLines=[],transitLocations=[];renderTransit({known,environment,ownedIds,roads:allRoads,batches,stats,blocked,rails,bridgePlan,terrain,overview:(line,y,plan)=>overviewLines.push({line,y,plan}),location:l=>transitLocations.push(l),put:(key,q,y,w,h,l,yaw)=>{(transitParts[key]??=[]).push(pose(q[0],y,q[1],w,h,l,yaw));}});
  transitOverview(overviewLines,groups.railOverview,this.transitAssets,terrain);const transitEntries=createTransitMarkers(transitLocations,groups.transitMarkers,this.transitAssets);stats.transitMarkers=transitEntries.length;if(terrain)for(const e of transitEntries)e.sprite.position.y+=heightAt(e.location.position[0],e.location.position[1]);
  for(const [key,poses] of Object.entries(transitParts))instances(groups.transitProps,new THREE.BoxGeometry(1,1,1),this.materials['transit.'+key],poses);
  try{for(const [key,b] of Object.entries(batches))b.flush(groups[key],this.materials,{shadows:key==='structures'||key==='bridges'});}finally{for(const b of Object.values(batches))b.dispose();}
  for(const mesh of groups.terrain.children)if(mesh.material.map&&Object.entries(this.materials).some(([id,m])=>id.startsWith('area.forest.')&&m===mesh.material))forestSurfaceUV(mesh.geometry);
  groups.structures.position.y=groups.windows.position.y=groups.buildingDetails.position.y=groups.roofDetails.position.y=.38;
  for(const [key,poses] of Object.entries(details))instances(groups.buildingDetails,new THREE.BoxGeometry(1,1,1),this.materials['building'+key[0].toUpperCase()+key.slice(1)],poses);
  instances(groups.windows,new THREE.BoxGeometry(1,1,1),this.materials.window,windows[0]);instances(groups.windows,new THREE.BoxGeometry(1,1,1),this.materials.litWindow,windows[1]);
  for(const [id,a] of Object.entries(treePos)){const shape=this.config.profiles[id].shape;instances(groups.trees,new THREE.CylinderGeometry(.7,1,1,5),this.materials.trunk,a.trunks,true);instances(groups.trees,shape==='conifer'?new THREE.ConeGeometry(1,2,7):new THREE.IcosahedronGeometry(1,1),this.materials[id],a.crowns,true);instances(groups.trees,new THREE.IcosahedronGeometry(1,0),this.materials[id],a.extra,true);}
  if(this.materials['prop.play_frame'])instances(groups.yardDetails,new THREE.BoxGeometry(1,1,1),this.materials['prop.play_frame'],playParts.frame,true);
  if(this.materials['prop.play_equipment']){instances(groups.yardDetails,new THREE.BoxGeometry(1,1,1),this.materials['prop.play_equipment'],playParts.equipment,true);const ramp=new THREE.BoxGeometry(1,1,1);ramp.rotateZ(-.50);instances(groups.yardDetails,ramp,this.materials['prop.play_equipment'],playParts.ramp,true);}
  instances(groups.lamps,new THREE.CylinderGeometry(1,1,1,5),this.materials['prop.lamp'],poles);instances(groups.lamps,new THREE.BoxGeometry(1,1,1),this.materials['prop.lamp'],arms);instances(groups.lamps,new THREE.BoxGeometry(1,1,1),this.materials.lampHead,heads);instances(groups.pools,new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),this.materials.lightPool,pools);for(const m of groups.pools.children)m.renderOrder=20;
  instances(groups.signals,new THREE.CylinderGeometry(1,1,1,5),this.materials['prop.signal'],signalPoles);instances(groups.signals,new THREE.BoxGeometry(1,1,1),this.materials['prop.signal'],signalHeads);instances(groups.signals,new THREE.SphereGeometry(1,6,4),this.materials.signalRed,signalLamps);instances(groups.signals,new THREE.SphereGeometry(1,6,4),this.materials.window,signalInactive);
  groups.businessSigns.position.y=.38;
  const businessEntries=businesses.map(b=>addBusinessVisual(b,groups,this.businessAssets)).filter(Boolean);if(terrain)for(const e of businessEntries){e.terrainRaw=e.business.roofRings?terrain.buildingBase(e.business.roofRings,1).max:terrain.height(...e.business.roofPosition,1);e.terrainBase=e.terrainRaw*terrain.scale;if(e.signGroup)e.signGroup.position.y=e.terrainBase;}stats.businesses=businesses.length;stats.businessSigns=businesses.filter(b=>b.sign).length;for(const b of businesses)stats.businessTypes[b.type]=(stats.businessTypes[b.type]??0)+1;
  return {group,groups,stats,businesses,businessEntries,transitLocations,transitEntries,rebuildMarkings,ids:chunk.features.map(f=>f.id)};
 }
 refreshChunkBounds(c){
  // Cache full-height bounds; flat LOD scales only toward zero. Recompute
  // after terrain relief/marking changes, not on every camera frame.
  const groups=['structures','windows','buildingDetails','roofDetails'].map(k=>c.groups[k]);
  const scales=groups.map(g=>g.scale.y);for(const g of groups)g.scale.y=1;
  const markers=c.businessEntries.map(e=>[e,e.marker.position.y]);for(const [e] of markers)e.marker.position.y=(e.terrainBase??0)+e.business.buildingHeight+1.6;
  c.bounds=chunkBounds(c.group,{terrain:this.terrain});
  for(const [e,y] of markers)e.marker.position.y=y;
  groups.forEach((g,i)=>g.scale.y=scales[i]);
 }
 measureChunk(c){c.bufferBytes=estimateGeometryBytes(c.group);c.cpuBufferBytes=estimateCpuBufferBytes(c.group);}
 chunkCost(id){const c=this.chunks.get(id);return c?{cpu:c.cpuBufferBytes,gpu:c.bufferBytes}:{cpu:0,gpu:0};}
 terrainCost(){let gpu=0,cpu=0;for(const [id,m] of this.terrainMeshes){gpu+=m.userData.bufferBytes;const tile=this.terrain.tiles.get(id);cpu+=m.userData.bufferBytes+(tile?.values.byteLength??0)+(tile?.samplesDm.length??0)*8;}return {cpu,gpu};}
 setBudgetPressure(value){if(this.budgetPressure===value)return;this.budgetPressure=value;for(const c of this.chunks.values())this.applyLod(c);for(const mesh of this.terrainMeshes.values())this.updateFineTerrainMaterial(mesh);}
 setTerrainOverviewTexture(texture){if(this.overviewTerrainMaterial?.map===texture)return;if(!this.overviewTerrainMaterial)this.overviewTerrainMaterial=new THREE.MeshBasicMaterial({map:texture,color:0xffffff});else {this.overviewTerrainMaterial.map=texture;this.overviewTerrainMaterial.needsUpdate=true;}for(const m of this.terrainMeshes.values())this.updateFineTerrainMaterial(m);}
 updateFineTerrainMaterial(mesh){const show=!!this.budgetPressure&&!!this.overviewTerrainMaterial;if(show&&!mesh.geometry.getAttribute('uv')){const [x,z,X,Z]=this.groundBounds,p=mesh.geometry.getAttribute('position'),uv=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){uv[i*2]=(p.getX(i)-x)/(X-x);uv[i*2+1]=1-(p.getZ(i)-z)/(Z-z);}mesh.geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));mesh.userData.bufferBytes=estimateGeometryBytes(mesh);}mesh.material=show?this.overviewTerrainMaterial:this.materials.ground;}
 /** Main pass never traverses geometry of offscreen chunks. The host can
  * update the shadow map first with the conservative shadow visibility. */
 withMainPass(render){const restore=[];for(const c of this.chunks.values())if(c.mainVisible===false){restore.push([c.group,c.group.visible]);c.group.visible=c.markerVisible!==false;if(c.group.visible)for(const [key,g] of Object.entries(c.groups))if(!['businessMarkers','transitMarkers'].includes(key)){restore.push([g,g.visible]);g.visible=false;}}try{return render();}finally{for(const [o,visible] of restore)o.visible=visible;}}
 updateVisibility(camera,shadowCamera=null){
  const key=camera?[...camera.matrixWorldInverse.elements,...camera.projectionMatrix.elements,this.viewportWidth,this.viewportHeight,...(shadowCamera?.matrixWorldInverse.elements??[]),...(shadowCamera?.projectionMatrix.elements??[])].join(','):'all';
  if(key===this.cullKey)return;this.cullKey=key;
  const main=camera?cameraFrustum(camera):null,markers=camera?cameraFrustum(camera,64,this.viewportWidth,this.viewportHeight):null,shadow=shadowCamera?cameraFrustum(shadowCamera):null;
  let changed=false;
  for(const c of this.chunks.values()){
   const v=main?visibilityForBounds(c.bounds.current,main,markers,shadow):{main:true,markers:true,shadow:false};
   if(c.mainVisible!==v.main||c.markerVisible!==v.markers)changed=true;
   c.mainVisible=v.main;c.markerVisible=v.markers;c.shadowOnly=!v.main&&v.shadow;
   // Shadow-only groups stay available to the directional shadow pass;
   // Three's per-mesh frustum culling still applies to their main-pass meshes.
   c.group.visible=v.main||v.markers||v.shadow;
   c.groups.businessMarkers.visible=v.markers;c.groups.transitMarkers.visible=v.markers;
  }
  for(const m of this.terrainMeshes.values())m.visible=!main||main.intersectsBox(m.userData.bounds);
  if(changed){this.visibilityRevision++;this.businessDirty=true;}
 }
 residencyStats(){let visible=0,markerVisible=0,shadowOnly=0,chunkGpu=0,chunkCpu=0;for(const c of this.chunks.values()){visible+=Number(c.mainVisible!==false);markerVisible+=Number(c.markerVisible!==false);shadowOnly+=Number(!!c.shadowOnly);chunkGpu+=c.bufferBytes??0;chunkCpu+=c.cpuBufferBytes??0;}const terrain=this.terrainCost();return {resident:this.chunks.size,visible,markerVisible,shadowOnly,culled:this.chunks.size-visible,terrainResident:this.terrainMeshes.size,terrainVisible:[...this.terrainMeshes.values()].filter(m=>m.visible).length,estimatedGpuBufferBytes:chunkGpu+terrain.gpu,estimatedCpuBufferBytes:chunkCpu+terrain.cpu,owners:this.owners.size,markerCache:this.markerCache.size,evictions:this.evictions};}
 applyLod(c){const t=this.config.theme,g=c.groups,s=this.span,h=.018+.982*(1-smooth(s,t.fullHeightSpanM,t.flatSpanM));const hs=this.terrain?1:h;g.structures.scale.y=g.windows.scale.y=g.buildingDetails.scale.y=g.roofDetails.scale.y=hs;g.structures.visible=!this.terrain||s<t.flatSpanM;g.buildingOverview.visible=!!this.terrain&&s>=t.flatSpanM;g.bridgeDetails.visible=s<650;g.roofDetails.visible=s<(t.roofDetailSpanM??350);g.windows.visible=s<t.windowSpanM;g.buildingDetails.visible=s<(t.buildingDetailSpanM??300);g.trees.visible=s<t.treeSpanM;g.yardDetails.visible=s<(t.yardDetailSpanM??550);g.lamps.visible=s<t.lampSpanM;g.pools.visible=this.night&&s<(t.poolSpanM??2200);g.markings.visible=s<t.markingSpanM;g.minorStreet.visible=s<(t.minorRoadSpanM??1800);g.crossings.visible=s<t.crossingSpanM;g.signals.visible=s<t.signalSpanM;g.railDetails.visible=g.transitProps.visible=s<(t.transitDetailSpanM??650);g.transitStops.visible=s<(t.transitStopSpanM??1600);g.transitStations.visible=s<(t.transitStationSpanM??5000);applyBusinessLod(c.businessEntries,g,t,s,this.terrain?(g.structures.visible?1:0):h);applyTransitLod(c.transitEntries,g,t,s);if(this.budgetPressure){for(const k of ['windows','buildingDetails','roofDetails','yardDetails','railDetails','lamps','pools'])g[k].visible=false;}if(c.markerVisible===false){g.businessMarkers.visible=false;g.transitMarkers.visible=false;}}
 update({spanM,focus=[0,0],seconds,clouds=true,viewportHeight=600,viewportWidth=800,camera=null,shadowCamera=null}={}){if(!Number.isFinite(spanM)||spanM<=0)throw Error('Invalid camera span');this.span=spanM;this.viewportHeight=Math.max(1,viewportHeight);this.viewportWidth=Math.max(1,viewportWidth);this.markerCamera=camera;if(this.lodSpan!==spanM){this.updateRoadPalette();this.updateBuildingPalette();for(const c of this.chunks.values())this.applyLod(c);this.lodSpan=spanM;}this.updateVisibility(camera,shadowCamera);const markerKey=[spanM,this.viewportWidth,this.viewportHeight,...(camera?.matrixWorldInverse.elements??[]),...(camera?.projectionMatrix.elements??[])].join(',');if(this.businessDirty||this.markerViewKey!==markerKey){this.refreshBusinesses();this.markerViewKey=markerKey;}this.businessRoofEffects.tick(seconds);seconds=seconds??0;const t=this.config.theme;const alpha=clouds?smooth(spanM,t.cloudStartM,t.cloudFullM)*(this.night?(t.cloudOpacityNight??.13):(t.cloudOpacityDay??.22)):0;this.cloudMat.opacity=alpha;this.cloudGroup.visible=alpha>.001;if(alpha)for(let i=0;i<this.clouds.length;i++){const s=this.clouds[i],x=((rand('cx'+i)*2+seconds*.0005)%2-1)*spanM,z=(rand('cz'+i)*2-1)*spanM,w=spanM*(.22+rand('cw'+i)*.30);s.position.set(focus[0]+x,this.heightAt(...focus)+spanM*.20,focus[1]+z);s.scale.set(w,w*.44,1);}}
 setGlobalCatalog(catalog){if(catalog?.version!==1||catalog.frameId!==this.frameId)throw Error('Invalid catalog/frame');this.globalMarkers?.removeFromParent();this.globalMarkers?.clear();this.globalMarkers=new THREE.Group();this.root.add(this.globalMarkers);this.catalogBusinesses=catalog.businesses.map(b=>{const assets=this.businessAssets[b.type];if(!assets)return null;const sprite=new THREE.Sprite(assets.marker);sprite.visible=false;this.globalMarkers.add(sprite);return {b,sprite,material:assets.marker};}).filter(Boolean);this.catalogTransit=catalog.transit.map(l=>{const material=this.transitAssets.markers[l.kind];if(!material)return null;const sprite=new THREE.Sprite(material);sprite.visible=false;this.globalMarkers.add(sprite);return {l,sprite,material};}).filter(Boolean);this.businessDirty=true;}
 getTransitLocations(){return [...this.chunks.values()].flatMap(c=>c.transitLocations).map(l=>structuredClone(l));}
 getBusinesses(){return [...this.chunks.values()].flatMap(c=>c.businesses).map(b=>structuredClone(b));}
 setBusinessFilter(type=null){if(type!==null&&!this.businessAssets[type])throw Error('Unknown business type');this.businessFilter=type;this.transitFilter=null;this.businessHover=null;this.businessDirty=true;this.refreshBusinesses();}
 setBusinessHover(id=null){if(this.businessHover===id)return;this.businessHover=id;this.refreshBusinesses();}
 setTransitFilter(kind=null){if(kind!==null&&!['all','off','bus','station','bus_station','crossing'].includes(kind))throw Error('Unknown transit filter');this.transitFilter=kind;this.businessFilter=null;this.businessHover=null;this.businessDirty=true;this.refreshBusinesses();}
 refreshBusinesses(){this.markerViewKey=null;const allChunks=[...this.chunks.values()],chunks=allChunks.filter(c=>c.markerVisible!==false),entries=chunks.flatMap(c=>c.businessEntries),theme=this.config.theme,transitOnly=this.transitFilter!==null&&this.transitFilter!=='off',enabled=!transitOnly;const roofEnabled=enabled&&this.span<(theme.businessIconMaxSpanM??20000),roofKey=JSON.stringify([roofEnabled,this.businessFilter,this.businessHover]);if(this.businessDirty||roofKey!==this.businessRoofKey){this.businessRoofEffects.sync(entries,theme,this.businessFilter,this.businessHover,roofEnabled,this.businessAssets);this.businessRoofKey=roofKey;}if(this.businessDirty){const matching=new Set(allChunks.flatMap(c=>c.businessEntries).filter(e=>e.business.type===this.businessFilter).map(e=>e.business.buildingId));for(const c of allChunks)shadeBuildings([...c.groups.structures.children,...c.groups.buildingOverview.children],matching,this.businessFilter);this.businessDirty=false;}visibleBusinesses(entries,theme,this.span,this.businessFilter,this.businessHover,enabled);for(const c of allChunks)if(c.markerVisible===false){for(const e of c.businessEntries){e.marker.visible=false;e.marker.material=e.assets.marker;}for(const e of c.transitEntries){e.sprite.visible=false;e.sprite.material=this.transitAssets.markers[e.location.kind];}}
  const items=entries.map(e=>({key:'business:'+e.business.id,category:'business:'+e.business.type,priority:e.business.overview?3:1,sprite:e.marker,material:e.assets.marker,eligible:enabled&&(!this.businessFilter||e.business.type===this.businessFilter)&&this.span<(theme.businessIconMaxSpanM??20000),info:{...e.business,kind:'business'}}));
  for(const c of chunks)for(const e of c.transitEntries){const l=e.location,station=['station','bus_station'].includes(l.kind),cross=l.kind==='crossing',limit=station?(theme.transitStationMarkerSpanM??15000):cross?(theme.transitCrossingMarkerSpanM??900):(theme.transitStopMarkerSpanM??3200),selected=transitOnly&&(this.transitFilter==='all'||this.transitFilter===l.kind);items.push({key:'transit:'+l.id,category:'transit:'+l.kind,priority:station?4:cross?0:2,sprite:e.sprite,material:this.transitAssets.markers[l.kind],eligible:!this.businessFilter&&this.transitFilter!=='off'&&(selected||this.transitFilter===null&&this.span<limit),info:{...l,kind:'transit',transitKind:l.kind,label:({bus:'Bushaltestelle',station:'Bahnhof',bus_station:'Busbahnhof',crossing:'Bahnübergang'})[l.kind]}});}
  // Global catalog markers fill only unloaded ownership cells. Real compiled
  // entries always take precedence; global markers share the existing clustering.
  for(const {b,sprite,material} of this.catalogBusinesses??[]){const loaded=this.chunks.has(b.chunkId)&&this.chunks.get(b.chunkId).markerVisible!==false,q=b.roofPosition??b.position;sprite.position.set(q[0],this.heightAt(...q)+8,q[1]);items.push({key:'business:'+b.id,category:'business:'+b.type,priority:b.overview?3:1,sprite,material,eligible:!loaded&&enabled&&(!this.businessFilter||b.type===this.businessFilter)&&this.span<(theme.businessIconMaxSpanM??20000),info:{...b,kind:'business'}});}
  for(const {l,sprite,material} of this.catalogTransit??[]){const station=['station','bus_station'].includes(l.kind),cross=l.kind==='crossing',limit=station?(theme.transitStationMarkerSpanM??15000):cross?(theme.transitCrossingMarkerSpanM??900):(theme.transitStopMarkerSpanM??3200),selected=transitOnly&&(this.transitFilter==='all'||this.transitFilter===l.kind);sprite.position.set(l.position[0],this.heightAt(...l.position)+(station?8:4),l.position[1]);items.push({key:'transit:'+l.id,category:'transit:'+l.kind,priority:station?4:cross?0:2,sprite,material,eligible:!(this.chunks.has(l.chunkId)&&this.chunks.get(l.chunkId).markerVisible!==false)&&!this.businessFilter&&this.transitFilter!=='off'&&(selected||this.transitFilter===null&&this.span<limit),info:{...l,kind:'transit',transitKind:l.kind,label:({bus:'Bushaltestelle',station:'Bahnhof',bus_station:'Busbahnhof',crossing:'Bahnübergang'})[l.kind]}});}
  this.markerClusters=layoutMapMarkers({entries:items,span:this.span,height:this.viewportHeight,width:this.viewportWidth,camera:this.markerCamera,filtered:!!this.businessFilter||transitOnly,cache:this.markerCache});
 }
 getMapMarkers(){return this.markerClusters.map(markerInfo);}
 pickMapMarker(raycaster){this.root.updateMatrixWorld(true);return pickMapMarker(this.markerClusters,raycaster);}
 pickBusiness(raycaster){if(this.transitFilter!==null&&this.transitFilter!=='off')return null;const marker=this.pickMapMarker(raycaster);if(marker){const m=marker.members[0];if(marker.count===1&&m.kind==='business'){const {kind,...business}=m;return business;}return null;}if(this.span>=(this.config.theme.businessOverviewSpanM??1500))return null;const chunks=[...this.chunks.values()].filter(c=>c.mainVisible!==false&&c.groups.structures.visible),entries=chunks.flatMap(c=>c.businessEntries).filter(e=>!this.businessFilter||e.business.type===this.businessFilter);const hit=buildingHit(chunks.flatMap(c=>c.groups.structures.children),raycaster),visual=pickBusiness(entries,raycaster),choices=hit?entries.filter(e=>e.business.buildingId===hit.id):[];const m=visual&&(!hit||visual.distance<=hit.distance+.15)?visual.business:choices.sort((a,b)=>a.business.id.localeCompare(b.business.id))[0]?.business;return m?structuredClone(m):null;}
 getStats(){return {chunks:this.chunks.size,features:[...this.chunks.values()].reduce((n,c)=>n+c.stats.features,0),details:[...this.chunks.values()].map(c=>({id:c.group.name,...c.stats}))};}
 dispose(){if(this.disposed)return;this.disposed=true;for(const id of [...this.chunks.keys()])this.removeChunk(id,{deferRefresh:true});for(const id of [...this.terrainMeshes.keys()])this.removeTerrainTile(id);this.markerClusters=[];this.catalogBusinesses=[];this.catalogTransit=[];this.geometryRefs.clear();this.owners.clear();disposeGroup(this.root);this.overviewTerrainMaterial?.dispose();Object.values(this.materials).forEach(m=>m.dispose());this.cloudMat.dispose();disposeBusinessAssets(this.businessAssets);disposeTransitAssets(this.transitAssets);disposeMarkerCache(this.markerCache);this.textures.forEach(t=>t.dispose());this.clouds=[];this.textures=[];this.terrainMeshes.clear();}
}
