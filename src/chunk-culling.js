import * as THREE from 'three';
import {MAX_TERRAIN_SCALE} from './terrain.js';
const tmpBox=new THREE.Box3(),tmpPoint=new THREE.Vector3(),matrix=new THREE.Matrix4();
/** Include ALL LOD groups, even if hidden, and instance/line bounds. Sprite
 * anchors are included; billboard size is handled by the camera screen margin. */
export function chunkBounds(group,{terrain=null}={}){
 group.updateWorldMatrix(true,true);
 const box=new THREE.Box3();group.traverse(o=>{
  if(o.isSprite){box.expandByPoint(o.getWorldPosition(tmpPoint));return;}
  if(!o.geometry)return;
  if(o.isInstancedMesh){if(!o.boundingBox)o.computeBoundingBox();tmpBox.copy(o.boundingBox);}
  else {if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();tmpBox.copy(o.geometry.boundingBox);}
  if(!tmpBox.isEmpty())box.union(tmpBox.applyMatrix4(o.matrixWorld));
 });
 if(box.isEmpty())return {current:box,maximum:box.clone()};
 // Flat building LOD scales positive/negative Y toward zero. At other scales
 // terrain offsets change linearly, so bound the full permitted interval.
 if(!terrain){box.min.y=Math.min(0,box.min.y);box.max.y=Math.max(0,box.max.y);}
 const maximum=box.clone();
 if(terrain){let raw=0;group.traverse(o=>{
  const a=o.geometry?.getAttribute('terrainElevation');if(a)for(let i=0;i<a.count;i++)raw=Math.max(raw,Math.abs(a.getY(i)));
  const e=o.userData?.terrainElevation??o.userData?.terrainLineRaw;if(e){const inst=!!o.userData.terrainElevation;for(let i=inst?1:0;i<e.length;i+=inst?2:1)raw=Math.max(raw,Math.abs(e[i]));}
 });const delta=raw*Math.max(terrain.scale,MAX_TERRAIN_SCALE-terrain.scale);maximum.min.y-=delta;maximum.max.y+=delta;}
 return {current:box,maximum};
}
export function cameraFrustum(camera,marginPx=0,width=800,height=600){
 camera.updateMatrixWorld();matrix.copy(camera.projectionMatrix);
 // Expand clip-space horizontally/vertically without modifying the host camera.
 const x=1+2*marginPx/Math.max(1,width),y=1+2*marginPx/Math.max(1,height);
 for(const i of [0,4,8,12])matrix.elements[i]/=x;
 for(const i of [1,5,9,13])matrix.elements[i]/=y;
 return new THREE.Frustum().setFromProjectionMatrix(matrix.multiply(camera.matrixWorldInverse));
}
export function visibilityForBounds(box,main,markers=main,shadow=null){
 if(box.isEmpty())return {main:false,markers:false,shadow:false};
 return {main:main.intersectsBox(box),markers:markers.intersectsBox(box),shadow:!!shadow&&shadow.intersectsBox(box)};
}
