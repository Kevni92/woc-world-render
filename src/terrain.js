// Versioned metric elevation tiles, independent of OSM features and storage backend.
import * as THREE from 'three';
import {triangles} from './geometry.js';
const eps=1e-7;
const finite=Number.isFinite;
export const MAX_TERRAIN_SCALE=3;
function validScale(s){return finite(s)&&s>=0&&s<=MAX_TERRAIN_SCALE;}
// CPU-side base height and unscaled terrain offset per vertex. Preserve topology,
// feature ranges and shader attributes when the visual relief changes.
function elevationAttribute(g,values){g.setAttribute('terrainElevation',new THREE.Float32BufferAttribute(values,2));return g;}
export function rescaleTerrainGeometry(g,scale){const a=g?.getAttribute('terrainElevation');if(!a)return false;const p=g.getAttribute('position');for(let i=0;i<p.count;i++)p.setY(i,a.getX(i)+a.getY(i)*scale);p.needsUpdate=true;g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();return true;}
export class TerrainField {
 constructor(manifest,{frameId,scale=.5}={}){
  if(manifest?.version!==1||manifest.frameId!==frameId||!finite(manifest.stepM)||manifest.stepM<=0||!Number.isInteger(manifest.cellsPerTile)||manifest.cellsPerTile<1||manifest.cellsPerTile>256||!finite(manifest.referenceM)||!validScale(scale)||!Array.isArray(manifest.tiles))throw Error('Invalid terrain manifest/frame');
  this.step=manifest.stepM;this.n=manifest.cellsPerTile;this.size=this.step*this.n;this.reference=manifest.referenceM;this.scale=scale;this.frameId=frameId;this.tiles=new Map();this.expected=new Set();this.min=Infinity;this.max=-Infinity;
  for(const t of manifest.tiles){const {ix,iz,id}=t;if(!Number.isSafeInteger(ix)||!Number.isSafeInteger(iz)||id!==`t_${ix}_${iz}`||this.expected.has(id))throw Error('Invalid terrain tile index');this.expected.add(id);}
 }
 setTile(t){
  if(t?.version!==1||t.frameId!==this.frameId||!Number.isSafeInteger(t.ix)||!Number.isSafeInteger(t.iz)||t.id!==`t_${t.ix}_${t.iz}`||!this.expected.has(t.id)||!Array.isArray(t.samplesDm)||t.samplesDm.length!==(this.n+1)**2||t.samplesDm.some(v=>!Number.isInteger(v)||v< -12000||v>100000))throw Error('Invalid terrain tile');
  const n=this.n,row=n+1;
  for(const [dx,dz] of [[-1,0],[1,0],[0,-1],[0,1]]){const other=this.tiles.get(`t_${t.ix+dx}_${t.iz+dz}`);if(!other)continue;for(let i=0;i<=n;i++){const a=dx?i*row+(dx<0?0:n):(dz<0?0:n)*row+i,b=dx?i*row+(dx<0?n:0):(dz<0?n:0)*row+i;if(t.samplesDm[a]!==other.samplesDm[b])throw Error('Terrain tile seam mismatch');}}
  const values=Float32Array.from(t.samplesDm,v=>(v/10-this.reference)*this.scale);
  for(const y of values){this.min=Math.min(this.min,y);this.max=Math.max(this.max,y);}
  this.tiles.set(t.id,{...t,values});return this;
 }
 removeTile(id){const removed=this.tiles.delete(id);if(removed){this.min=Infinity;this.max=-Infinity;for(const t of this.tiles.values())for(const y of t.values){this.min=Math.min(this.min,y);this.max=Math.max(this.max,y);}}return removed;}
 tileIds(chunk,pad=0){const ids=new Set(),size=this.size;for(const f of [...chunk.features,...(chunk.context??[])]){let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity;const visit=c=>{if(typeof c[0]==='number'){x=Math.min(x,c[0]);z=Math.min(z,c[1]);X=Math.max(X,c[0]);Z=Math.max(Z,c[1]);}else for(const v of c)visit(v);};visit(f.geometry.coordinates);if(!finite(x))continue;x-=pad;z-=pad;X+=pad;Z+=pad;for(let i=Math.floor(x/size);i<=Math.max(Math.floor(x/size),Math.ceil(X/size)-1);i++)for(let j=Math.floor(z/size);j<=Math.max(Math.floor(z/size),Math.ceil(Z/size)-1);j++)ids.add(`t_${i}_${j}`);}return ids;}
 requiredTiles(chunk){const ids=this.tileIds(chunk);for(const id of ids)if(!this.tiles.has(id))throw Error('Missing terrain dependency '+id+' for '+chunk.id);return ids;}
 hasCoverage(x,z){return this.tiles.has('t_'+Math.floor(x/this.size)+'_'+Math.floor(z/this.size));}
 setScale(scale){if(!validScale(scale))throw Error('Invalid terrain scale');if(scale===this.scale)return;this.scale=scale;this.min=Infinity;this.max=-Infinity;for(const t of this.tiles.values())for(let i=0;i<t.values.length;i++){const y=t.values[i]=(t.samplesDm[i]/10-this.reference)*scale;this.min=Math.min(this.min,y);this.max=Math.max(this.max,y);}}
 getTile(ix,iz){return this.tiles.get(`t_${ix}_${iz}`);}
 height(x,z,scale=this.scale){
  const ix=Math.floor(x/this.size),iz=Math.floor(z/this.size);
  let t=this.getTile(ix,iz);
  if(!t&&Math.abs(x-ix*this.size)<eps)t=this.getTile(ix-1,iz);
  if(!t&&Math.abs(z-iz*this.size)<eps)t=this.getTile(ix,iz-1);
  if(!t&&Math.abs(x-ix*this.size)<eps&&Math.abs(z-iz*this.size)<eps)t=this.getTile(ix-1,iz-1);
  if(!t)return this.fallbackHeight?.(x,z,scale)??0; // coarse host fallback, or legacy flat
  const n=this.n,row=n+1,u=Math.max(0,Math.min(n,(x-t.ix*this.size)/this.step)),v=Math.max(0,Math.min(n,(z-t.iz*this.size)/this.step)),i=Math.min(n-1,Math.floor(u)),j=Math.min(n-1,Math.floor(v)),a=u-i,b=v-j,k=j*row+i;
  const h=t.samplesDm, value=i=>(h[i]/10-this.reference)*scale,nw=value(k),ne=value(k+1),sw=value(k+row),se=value(k+row+1);
  // Same diagonal as ground mesh, not bilinear (no surface intersections).
  return a+b<=1?nw+(ne-nw)*a+(sw-nw)*b:se+(sw-se)*(1-a)+(ne-se)*(1-b);
 }
 mesh(t){
  const n=this.n,row=n+1,positions=[],indices=[],elevations=[];
  for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){const k=j*row+i;positions.push((t.ix*n+i)*this.step,t.values[k]-.12,(t.iz*n+j)*this.step);elevations.push(-.12,t.samplesDm[k]/10-this.reference);}
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){const k=j*row+i;indices.push(k,k+row,k+1,k+1,k+row,k+row+1);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();return elevationAttribute(g,elevations);
 }
 // Clip triangles to raster cells and their shared diagonal before lifting. This
 // also handles narrow roads and very large forest polygons without bridging hills.
 drape(geometry,sampler=null){
  if(!geometry)return geometry;
  const g=geometry.index?geometry.toNonIndexed():geometry,p=g.getAttribute('position'),out=[],elevations=[],s=sampler?this.step/Math.max(1,Math.ceil(this.step/2)):this.step;
  const clip=(poly,fn)=>{const a=[];for(let i=0;i<poly.length;i++){const v=poly[i],w=poly[(i+1)%poly.length],d=fn(v),e=fn(w);if(d>=-eps)a.push(v);if((d>eps&&e< -eps)||(d< -eps&&e>eps)){const k=d/(d-e);a.push(v.map((x,j)=>x+(w[j]-x)*k));}}return a;};
  const emit=poly=>{if(poly.length<3)return;const samples=poly.map(v=>sampler?sampler(v[0],v[2]):[0,this.height(v[0],v[2],1)]),raw=samples.map(v=>v[1]),base=poly.map((v,i)=>v[1]+samples[i][0]),lifted=poly.map((v,i)=>[v[0],base[i]+raw[i]*this.scale,v[2]]);for(let i=1;i<lifted.length-1;i++){const a=lifted[0],b=lifted[i],c=lifted[i+1];const x=b.map((v,j)=>v-a[j]),y=c.map((v,j)=>v-a[j]);if(Math.hypot(x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0])>eps){out.push(...a,...b,...c);for(const j of [0,i,i+1])elevations.push(base[j],raw[j]);}}};
  for(let k=0;k<p.count;k+=3){const q=[0,1,2].map(i=>[p.getX(k+i),p.getY(k+i),p.getZ(k+i)]),lo=axis=>Math.min(...q.map(v=>v[axis])),hi=axis=>Math.max(...q.map(v=>v[axis]));
   const x0=Math.floor(lo(0)/s),x1=Math.max(x0,Math.ceil(hi(0)/s)-1),z0=Math.floor(lo(2)/s),z1=Math.max(z0,Math.ceil(hi(2)/s)-1);
   // Most short markings and tiny details already lie in one terrain triangle.
   if(x0===x1&&z0===z1){const diagonal=(x0+z0+1)*s;if(q.every(v=>v[0]+v[2]<=diagonal+eps)||q.every(v=>v[0]+v[2]>=diagonal-eps)){emit(q);continue;}}
   for(let j=z0;j<=z1;j++){const row=clip(clip(q,v=>v[2]-j*s),v=>(j+1)*s-v[2]);if(row.length<3)continue;
    const a=Math.max(x0,Math.floor(Math.min(...row.map(v=>v[0]))/s)),b=Math.min(x1,Math.max(a,Math.ceil(Math.max(...row.map(v=>v[0]))/s)-1));
    for(let i=a;i<=b;i++){const cell=clip(clip(row,v=>v[0]-i*s),v=>(i+1)*s-v[0]);if(cell.length<3)continue;const diag=v=>(i+j+1)*s-v[0]-v[2];if(cell.every(v=>diag(v)>=-eps))emit(cell);else if(cell.every(v=>diag(v)<=eps))emit(cell);else{emit(clip(cell,diag));emit(clip(cell,v=>-diag(v)));}}
   }
  }
  if(g!==geometry)g.dispose();geometry.dispose();return out.length?elevationAttribute(triangles(out),elevations):null;
 }
 rigid(geometry,raw){const p=geometry.getAttribute('position'),v=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){v[2*i]=p.getY(i);v[2*i+1]=raw;p.setY(i,p.getY(i)+raw*this.scale);}p.needsUpdate=true;geometry.boundingBox=null;geometry.boundingSphere=null;return elevationAttribute(geometry,v);}
 foundation(geometry,rawMin){const p=geometry.getAttribute('position'),v=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){const raw=rawMin+p.getY(i);v[2*i+1]=raw;p.setY(i,raw*this.scale);}p.needsUpdate=true;geometry.boundingBox=null;geometry.boundingSphere=null;return elevationAttribute(geometry,v);}
 buildingBase(rings,scale=this.scale){const h=rings.flat().map(p=>this.height(p[0],p[1],scale));return {min:Math.min(...h),max:Math.max(...h)};}
 raycast(ray){
  if(!this.tiles.size||Math.abs(ray.direction.y)<eps)return null;
  let a=(this.max+1-ray.origin.y)/ray.direction.y,b=(this.min-1-ray.origin.y)/ray.direction.y;if(a>b)[a,b]=[b,a];a=Math.max(0,a);if(b<a)return null;
  const v=new THREE.Vector3(),f=t=>{ray.at(t,v);return this.hasCoverage(v.x,v.z)?v.y-this.height(v.x,v.z):null;};
  const step=Math.max(.5,this.step/2),n=Math.max(1,Math.ceil((b-a)/step));let prev=a,p=f(a);for(let i=1;i<=n;i++){const t=a+(b-a)*i/n,q=f(t);if(p!==null&&q!==null&&p*q<=0){let l=prev,h=t;for(let j=0;j<20;j++){const m=(l+h)/2,fl=f(l),fm=f(m);if(fl===null||fm===null)break;if(fl*fm<=0)h=m;else l=m;}const hit=ray.at((l+h)/2,new THREE.Vector3());if(this.hasCoverage(hit.x,hit.z))return hit;return null;}prev=t;p=q;}return null;
 }
}
export async function loadTerrain(base,frameId,scale=.5,fetcher=(url,options)=>globalThis.fetch(url,options)){
 const url=new URL('index.json',base),response=await fetcher(url);if(!response.ok)throw Error('Terrain index HTTP '+response.status);const manifest=await response.json(),field=new TerrainField(manifest,{frameId,scale});
 // Host can instead fetch tiles incrementally, before dependent OSM chunks.
 const tiles=await Promise.all(manifest.tiles.map(async t=>{const r=await fetcher(new URL(t.id+'.json',base));if(!r.ok)throw Error('Terrain tile HTTP '+r.status);return r.json();}));for(const t of tiles)field.setTile(t);return field;
}
