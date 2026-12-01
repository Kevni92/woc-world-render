// Reversible, render-only batching of already mounted detail cells. Cell
// ownership and the original meshes remain intact for eviction and fallback.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {estimateGeometryBytes,estimateCpuBufferBytes} from './performance-metrics.js';
function compatibleKey(m){
 if(!m.isMesh||!m.visible||Array.isArray(m.material)||!m.material||m.userData.featureRanges||m.instanceColor||m.morphTexture||m.morphTargetInfluences||m.position.lengthSq()||m.quaternion.x||m.quaternion.y||m.quaternion.z||m.quaternion.w!==1||m.scale.x!==1||m.scale.y!==1||m.scale.z!==1)return null;
 const g=m.geometry;
 if(!g||Object.keys(g.morphAttributes).length||g.drawRange.start!==0||g.drawRange.count!==Infinity)return null;
 if(m.isInstancedMesh&&(g.type!=='BoxGeometry'||JSON.stringify(g.parameters)!==JSON.stringify({width:1,height:1,depth:1,widthSegments:1,heightSegments:1,depthSegments:1})||m.instanceMatrix.count!==m.count))return null;
 if(!m.isInstancedMesh&&(g.index||g.groups.length||Object.keys(m.userData).length))return null;
 if(m.isInstancedMesh&&Object.keys(m.userData).some(k=>k!=='terrainElevation'))return null;
 const attrs=Object.entries(g.attributes).map(([k,a])=>[k,a.itemSize,a.normalized,a.array.constructor.name]).sort();
 return JSON.stringify([m.material.uuid,!!m.isInstancedMesh,m.castShadow,m.receiveShadow,m.renderOrder,m.layers.mask,attrs,!!m.userData.terrainElevation]);
}
function mergedInstances(meshes){
 const first=meshes[0],count=meshes.reduce((n,m)=>n+m.count,0),m=new THREE.InstancedMesh(first.geometry.clone(),first.material,count),elevation=first.userData.terrainElevation?new Float32Array(count*2):null;
 let offset=0;for(const old of meshes){m.instanceMatrix.array.set(old.instanceMatrix.array,offset*16);if(elevation)elevation.set(old.userData.terrainElevation,offset*2);offset+=old.count;}
 m.instanceMatrix.needsUpdate=true;if(elevation)m.userData.terrainElevation=elevation;m.computeBoundingSphere();return m;
}
export function disposeDetailBatch(batch){for(const g of Object.values(batch.groups)){g.traverse(m=>{if(m.isInstancedMesh)m.dispose();m.geometry?.dispose();});g.removeFromParent();g.clear();}}
export function buildDetailBatch(layers,{maxBytes=4*1024*1024}={}){
 const batch={groups:{},originals:[],before:0,after:0,bufferBytes:0,cpuBufferBytes:0};
 try{
  for(const key of ['windows','buildingDetails','roofDetails']){
   const bins=new Map();
   for(const layer of layers){const group=layer.groups[key];if(!group)continue;for(const mesh of group.children){const k=compatibleKey(mesh);if(k!==null)(bins.get(k)??bins.set(k,[]).get(k)).push(mesh);}}
   for(const meshes of bins.values()){
    if(meshes.length<2)continue;
    const bytes=meshes.reduce((n,m)=>n+estimateCpuBufferBytes(m),0);if(batch.cpuBufferBytes+bytes>maxBytes)continue;
    const first=meshes[0];let merged;
    if(first.isInstancedMesh)merged=mergedInstances(meshes);else{const geometry=mergeGeometries(meshes.map(m=>m.geometry),false);if(!geometry)continue;merged=new THREE.Mesh(geometry,first.material);}
    merged.castShadow=first.castShadow;merged.receiveShadow=first.receiveShadow;merged.renderOrder=first.renderOrder;merged.layers.mask=first.layers.mask;
    const group=batch.groups[key]??(batch.groups[key]=new THREE.Group());group.name='detail-material-batch';group.add(merged);
    batch.originals.push(...meshes);batch.before+=meshes.length;batch.after++;batch.bufferBytes+=estimateGeometryBytes(merged);batch.cpuBufferBytes+=estimateCpuBufferBytes(merged);
   }
  }
  return batch;
 }catch(e){disposeDetailBatch(batch);throw e;}
}
