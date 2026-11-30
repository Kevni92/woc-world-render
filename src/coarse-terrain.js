import * as THREE from 'three';
import {rescaleTerrainGeometry} from './terrain.js';
/** Coarse cells use all original samples on the outer border, so their edges
 * coincide with adjacent detailed DEM tiles. Interior is deliberately simplified. */
export class CoarseTerrain{
 constructor(data,bounds,scale,scene){
  if(data?.version!==1||!Number.isInteger(data.stride)||data.stride<1||data.cellsPerTile%data.stride)throw Error('Invalid coarse terrain');
  Object.assign(this,{data,bounds,scale});this.size=data.stepM*data.cellsPerTile;this.tiles=new Map();this.meshes=new Map();this.group=new THREE.Group();this.group.name='Coarse terrain overview';scene.add(this.group);
  this.material=new THREE.MeshBasicMaterial({color:0xffffff});const n=data.cellsPerTile,s=data.stride,step=data.stepM,cols=n/s+1,ref=data.referenceM,[minX,minZ,maxX,maxZ]=bounds;
  for(const t of data.tiles){this.tiles.set(t.id,t);const vertices=[],heights=[],uv=[];
   const h=(i,j)=>j===0?t.north[i]:j===n?t.south[i]:i===0?t.west[j]:i===n?t.east[j]:t.grid[j/s*cols+i/s];
   const vertex=(i,j,raw)=>{const x=(t.ix*n+i)*step,z=(t.iz*n+j)*step,y=raw/10-ref;vertices.push(x,y*scale-.13,z);heights.push(-.13,y);uv.push((x-minX)/(maxX-minX),1-(z-minZ)/(maxZ-minZ));};
   for(let j=0;j<n;j+=s)for(let i=0;i<n;i+=s){
    const edge=[];const add=(a,b)=>edge.push([a,b,h(a,b)]);
    for(let k=0;k<s;k+=j===0?1:s)add(i+k,j);
    for(let k=0;k<s;k+=i+s===n?1:s)add(i+s,j+k);
    for(let k=0;k<s;k+=j+s===n?1:s)add(i+s-k,j+s);
    for(let k=0;k<s;k+=i===0?1:s)add(i,j+s-k);
    const mid=[i+s/2,j+s/2,(h(i,j)+h(i+s,j)+h(i,j+s)+h(i+s,j+s))/4];
    for(let k=0;k<edge.length;k++){vertex(...mid);vertex(...edge[(k+1)%edge.length]);vertex(...edge[k]);}
   }
   const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('terrainElevation',new THREE.Float32BufferAttribute(heights,2));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();const mesh=new THREE.Mesh(g,this.material);mesh.name=t.id;this.group.add(mesh);this.meshes.set(t.id,mesh);
  }
 }
 height(x,z,scale=this.scale){const t=this.tiles.get('t_'+Math.floor(x/this.size)+'_'+Math.floor(z/this.size));if(!t)return 0;const {cellsPerTile:n,stride:s,stepM:step,referenceM:ref}=this.data,c=n/s+1,u=(x-t.ix*this.size)/(step*s),v=(z-t.iz*this.size)/(step*s),i=Math.min(c-2,Math.floor(u)),j=Math.min(c-2,Math.floor(v)),a=u-i,b=v-j,k=j*c+i,h=t.grid;return ((h[k]*(1-a)*(1-b)+h[k+1]*a*(1-b)+h[k+c]*(1-a)*b+h[k+c+1]*a*b)/10-ref)*scale;}
 setScale(scale){if(scale===this.scale)return;this.scale=scale;for(const mesh of this.meshes.values())rescaleTerrainGeometry(mesh.geometry,scale);}
 setDetailed(ids){for(const [id,m] of this.meshes)m.visible=!ids.has(id);}
 setMap(mini){if(!mini.fit)return;if(!this.texture){this.texture=new THREE.CanvasTexture(mini.overviewCache);this.texture.colorSpace=THREE.SRGBColorSpace;this.material.map=this.texture;this.material.needsUpdate=true;}const f=mini.overviewFit,w=mini.overviewCache.width,h=mini.overviewCache.height;this.texture.repeat.set(f.width/w,f.height/h);this.texture.offset.set(f.left/w,1-(f.top+f.height)/h);this.texture.needsUpdate=true;}
 dispose(){this.group.removeFromParent();for(const m of this.meshes.values())m.geometry.dispose();this.texture?.dispose();this.material.dispose();}
}
