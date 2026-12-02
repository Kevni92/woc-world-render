// Rendering adapter: the only stage that creates scene objects and uses assets.
import * as THREE from 'three';
import {GROUPS,geometryFromPayload,validateCompiledChunkSteps,finishSteps} from './compiled-chunk.js';
import {mountTransitOverview,createTransitMarkers} from './transit-visuals.js';
import {addBusinessVisual} from './business-render.js';
import {forestQuad} from './forest-visuals.js';
const primitiveFactories={forestBroadleaf:()=>forestQuad(false),forestConifer:()=>forestQuad(true),forestBroadleafAlt:()=>forestQuad(false,1),forestConiferAlt:()=>forestQuad(true,1),box:()=>new THREE.BoxGeometry(1,1,1),ramp:()=>new THREE.BoxGeometry(1,1,1).rotateZ(-.50),trunk:()=>new THREE.CylinderGeometry(.7,1,1,5),cone:()=>new THREE.ConeGeometry(1,2,7),ico1:()=>new THREE.IcosahedronGeometry(1,1),ico0:()=>new THREE.IcosahedronGeometry(1,0),cylinder:()=>new THREE.CylinderGeometry(1,1,1,5),plane:()=>new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),sphere:()=>new THREE.SphereGeometry(1,6,4)};
export function disposeDetached(group){const found=new Set();group.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(!o.isSprite&&o.geometry)found.add(o.geometry);});for(const g of found)g.dispose();group.removeFromParent();group.clear();}
function mountEntries(entries,group,materials,primitives,transitAssets){for(const e of entries){if(e.kind==='rail'){mountTransitOverview(e,group,transitAssets);continue;}const material=materials[e.material];if(!material)throw Error('Missing material role '+e.material);let mesh;if(e.kind==='instances'){let g=primitives.get(e.primitive);if(!g){g=primitiveFactories[e.primitive]();primitives.set(e.primitive,g);}mesh=new THREE.InstancedMesh(g,material,e.matrices.length/16);mesh.instanceMatrix=new THREE.InstancedBufferAttribute(e.matrices,16);mesh.instanceMatrix.needsUpdate=true;if(e.elevations)mesh.userData.terrainElevation=e.elevations;mesh.computeBoundingSphere();}else{mesh=new THREE.Mesh(geometryFromPayload(e.geometry),material);if(e.featureRanges)mesh.userData.featureRanges=e.featureRanges;}mesh.castShadow=e.castShadow;mesh.receiveShadow=e.receiveShadow;mesh.renderOrder=e.renderOrder;group.add(mesh);}}
export function rebuildMountedMarkings(entries,group,materials){const next=new THREE.Group();try{mountEntries(entries,next,materials,new Map());}catch(e){disposeDetached(next);throw e;}for(const m of [...group.children]){m.geometry?.dispose();m.removeFromParent();}for(const m of [...next.children])group.add(m);}
export function mountCompiledChunk(payload,assets,options){return finishSteps(mountCompiledChunkSteps(payload,assets,options));}
export function* mountCompiledChunkSteps(payload,assets,{trusted=false,group=new THREE.Group()}={}){
 const {materials,businessAssets,transitAssets,terrain=null}=assets;
 if(!trusted)yield* validateCompiledChunkSteps(payload,{materialRoles:new Set(Object.keys(materials))});
 group.name=payload.chunkId;const groups=Object.fromEntries(GROUPS.map(k=>{const g=new THREE.Group();g.name=k;group.add(g);return [k,g];}));const primitives=new Map();
 let completed=false;
 try{
  for(const k of GROUPS)for(const e of payload.groups[k]){mountEntries([e],groups[k],materials,primitives,transitAssets);yield;}
  groups.structures.position.y=groups.windows.position.y=groups.buildingDetails.position.y=groups.roofDetails.position.y=groups.businessSigns.position.y=.38;
  const businessEntries=[];for(const [i,b] of payload.businesses.entries()){const e=addBusinessVisual(b,groups,businessAssets);if(!e)throw Error('Missing business assets '+b.type);if(terrain){e.terrainRaw=payload.businessTerrain[i];e.terrainBase=e.terrainRaw*terrain.scale;if(e.signGroup)e.signGroup.position.y=e.terrainBase;}businessEntries.push(e);yield;}
  const transitEntries=[];for(const [i,l] of payload.transitLocations.entries()){const [entry]=createTransitMarkers([l],groups.transitMarkers,transitAssets);entry.sprite.position.y+=payload.transitHeights[i];transitEntries.push(entry);yield;}
  completed=true;
  return {group,groups,quality:payload.quality,separateBuildingDetails:!!payload.separateBuildingDetails,reuseBuildingBodies:!!payload.reuseBuildingBodies,dataRevision:payload.dataRevision,geometryConfigHash:payload.geometryConfigHash,terrainRevision:payload.terrainRevision,detailLayers:new Map(),stats:{...payload.stats},businesses:payload.businesses,businessEntries,transitLocations:payload.transitLocations,transitEntries,ids:payload.ids,source:payload.source,terrainDependencies:new Set(payload.terrainDependencies)};
 }finally{if(!completed)disposeDetached(group);}
}
