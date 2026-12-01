import * as THREE from 'three';
import {rescaleTerrainGeometry} from './terrain.js';
import {coarseCell,coarseHeightSampler} from './coarse-height.js';
import {atlasUv} from './overview-atlas.js';
/** Coarse cells use all original samples on the outer border, so their edges
 * coincide with adjacent detailed DEM tiles. Interior is deliberately simplified. */
export class CoarseTerrain{
 constructor(data,bounds,scale,scene){
  if(data?.version!==1||!Number.isInteger(data.stride)||data.stride<1||data.cellsPerTile%data.stride)throw Error('Invalid coarse terrain');
  Object.assign(this,{data,bounds,scale});this.sampleHeight=coarseHeightSampler(data);this.size=data.stepM*data.cellsPerTile;this.tiles=new Map();this.meshes=new Map();this.group=new THREE.Group();this.group.name='Coarse terrain overview';scene.add(this.group);
  this.material=new THREE.MeshBasicMaterial({color:0xffffff});const n=data.cellsPerTile,s=data.stride,step=data.stepM,cols=n/s+1,ref=data.referenceM,[minX,minZ,maxX,maxZ]=bounds;
  for(const t of data.tiles){this.tiles.set(t.id,t);const vertices=[],heights=[],uv=[];
   const vertex=(i,j,raw)=>{const x=(t.ix*n+i)*step,z=(t.iz*n+j)*step,y=raw/10-ref;vertices.push(x,y*scale-.12,z);heights.push(-.12,y);uv.push((x-minX)/(maxX-minX),1-(z-minZ)/(maxZ-minZ));};
   for(let j=0;j<n;j+=s)for(let i=0;i<n;i+=s)for(const tri of coarseCell(data,t,i,j))for(const p of tri)vertex(...p);
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('terrainElevation',new THREE.Float32BufferAttribute(heights,2));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();const mesh=new THREE.Mesh(g,this.material);mesh.name=t.id;this.group.add(mesh);this.meshes.set(t.id,mesh);
  }
 }
 height(x,z,scale=this.scale){return this.sampleHeight(x,z,scale);}
 raycast(ray){const r=new THREE.Raycaster(ray.origin,ray.direction);this.group.updateMatrixWorld(true);const hit=r.intersectObjects([...this.meshes.values()].filter(m=>m.visible),false)[0];return hit?.point??null;}
 setScale(scale){if(scale===this.scale)return;this.scale=scale;for(const mesh of this.meshes.values())rescaleTerrainGeometry(mesh.geometry,scale);}
 setDetailed(ids){for(const [id,m] of this.meshes)m.visible=!ids.has(id);}
 setMap(mini,anisotropy=1){const canvas=mini.terrainOverviewCache,fit=mini.terrainOverviewFit;if(!canvas||!fit||!mini.atlasBounds)throw Error('Missing terrain overview atlas');if(!this.texture){this.texture=new THREE.CanvasTexture(canvas);this.texture.colorSpace=THREE.SRGBColorSpace;this.texture.minFilter=THREE.LinearMipmapLinearFilter;this.texture.magFilter=THREE.LinearFilter;this.texture.anisotropy=anisotropy;this.material.map=this.texture;this.material.needsUpdate=true;}const transform=atlasUv(this.bounds,mini.atlasBounds,fit,canvas.width,canvas.height);this.texture.repeat.set(...transform.repeat);this.texture.offset.set(...transform.offset);this.texture.needsUpdate=true;}
 dispose(){this.group.removeFromParent();for(const m of this.meshes.values())m.geometry.dispose();this.texture?.dispose();this.material.dispose();}
}
