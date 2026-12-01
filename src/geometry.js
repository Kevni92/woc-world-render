import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {geometryPayload,geometryFromPayload} from './compiled-chunk.js';
// Shared geometry primitives in world meters.
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export const mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
function segmentDistanceSquared(p,a,b){const dx=b[0]-a[0],dz=b[1]-a[1],l=dx*dx+dz*dz,px=p[0]-a[0],pz=p[1]-a[1],t=l?Math.max(0,Math.min(1,(px*dx+pz*dz)/l)):0;return (px-dx*t)**2+(pz-dz*t)**2;}
export function segmentDistance(p,a,b){return Math.sqrt(segmentDistanceSquared(p,a,b));}
export function contains(p,poly){let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
export function pathSample(path,s){let walked=0;for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],l=distance(a,b);if(l<.001)continue;if(s<=walked+l||i===path.length-1){const t=Math.max(0,Math.min(1,(s-walked)/l));return {p:mix(a,b,t),dir:[(b[0]-a[0])/l,(b[1]-a[1])/l]};}walked+=l;}return null;}
export const pathLength=p=>p.slice(1).reduce((n,b,i)=>n+distance(p[i],b),0);
export const polygons=g=>g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
export const lines=g=>g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
export const points=g=>g.type==='Point'?[g.coordinates]:g.type==='MultiPoint'?g.coordinates:[];
export const inPolygon=(p,r)=>contains(p,r[0])&&!r.slice(1).some(h=>contains(p,h));
export function bounds(r){let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity;for(const p of r){x=Math.min(x,p[0]);z=Math.min(z,p[1]);X=Math.max(X,p[0]);Z=Math.max(Z,p[1]);}return [x,z,X,Z];}
export function hash(s){let h=2166136261;for(const c of s){h=Math.imul(h^c.charCodeAt(0),16777619);}return h>>>0;}
export function rand(s){return hash(s)/4294967296;}
function draw(shape,ring){ring.forEach(([x,z],i)=>i?shape.lineTo(x,-z):shape.moveTo(x,-z));shape.closePath();return shape;}
export function shape(rings){const s=draw(new THREE.Shape(),rings[0]);for(const r of rings.slice(1))s.holes.push(draw(new THREE.Path(),r));return s;}
export function flat(rings,y=0){return new THREE.ShapeGeometry(shape(rings)).rotateX(-Math.PI/2).translate(0,y,0);}
export function volume(rings,h){return new THREE.ExtrudeGeometry(shape(rings),{depth:h,bevelEnabled:false,curveSegments:1}).rotateX(-Math.PI/2);}
export function triangles(vertices){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.computeVertexNormals();return g;}
export function stroke(path,width,y,offset=0,caps=[true,true]){if(width<=0)return null;const v=[],r=width/2;const add=(a,b,c)=>v.push(a[0],y,a[1],b[0],y,b[1],c[0],y,c[1]);const offsetPath=path.map((p,i)=>{const a=path[Math.max(0,i-1)],b=path[Math.min(i+1,path.length-1)],l=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [p[0]-(b[1]-a[1])*offset/l,p[1]+(b[0]-a[0])*offset/l];});
 for(let i=1;i<offsetPath.length;i++){const a=offsetPath[i-1],b=offsetPath[i],dx=b[0]-a[0],dz=b[1]-a[1],n=Math.hypot(dx,dz);if(n<.001)continue;const nx=-dz/n*r,nz=dx/n*r,p=[a[0]+nx,a[1]+nz],q=[a[0]-nx,a[1]-nz],u=[b[0]+nx,b[1]+nz],w=[b[0]-nx,b[1]-nz];add(p,u,q);add(q,u,w);}
 for(const [j,p] of offsetPath.entries())if(!(j===0&&!caps[0]||j===offsetPath.length-1&&!caps[1]))for(let i=0;i<10;i++){const a=i*Math.PI/5,b=(i+1)*Math.PI/5;add(p,[p[0]+r*Math.cos(b),p[1]+r*Math.sin(b)],[p[0]+r*Math.cos(a),p[1]+r*Math.sin(a)]);}return v.length?triangles(v):null;}
export function rectangle(p,dir,w,l,y){const n=[-dir[1],dir[0]],q=(a,b)=>[p[0]+dir[0]*a+n[0]*b,p[1]+dir[1]*a+n[1]*b];const a=q(-l/2,-w/2),b=q(l/2,-w/2),c=q(l/2,w/2),d=q(-l/2,w/2);return triangles([a,b,d,b,c,d].flatMap(p=>[p[0],y,p[1]]));}
export class Batch {
 constructor(transform=null){this.parts=new Map();this.transform=transform;}
 add(key,g,featureId=null){if(!g)return;if(this.transform)g=this.transform(g,key);if(!g)return;let n=g.index?g.toNonIndexed():g;if(n!==g)g.dispose();for(const attr of Object.keys(n.attributes))if(!['position','normal','terrainElevation','wocFacadeCoord','wocFacadeShape','wocFacadeExtra'].includes(attr))n.deleteAttribute(attr);n.clearGroups();if(featureId!==null)n.userData.featureId=featureId;(this.parts.get(key)??this.parts.set(key,[]).get(key)).push(n);}
 compile({shadows=false,decorate=null}={}){const out=[];try{for(const [key,parts] of this.parts){const merged=mergeGeometries(parts,false);if(!merged)throw Error('Unable to batch '+key);try{let featureRanges;if(parts.some(p=>p.userData.featureId!==undefined)){let offset=0;featureRanges=parts.map(p=>{const start=offset;offset+=p.getAttribute('position').count;return {id:p.userData.featureId,start,end:offset};});const color=new Float32Array(offset*3);color.fill(1);merged.setAttribute('color',new THREE.BufferAttribute(color,3));}decorate?.(merged,key);const geometry=geometryPayload(merged);if(geometry.bounds)out.push({kind:'mesh',material:key,geometry,bounds:geometry.bounds,featureRanges,castShadow:shadows,receiveShadow:true,renderOrder:0});}finally{merged.dispose();}}return out;}finally{this.dispose();}}
 flush(group,materials,options={}){for(const e of this.compile(options)){const mesh=new THREE.Mesh(geometryFromPayload(e.geometry),materials[e.material]);if(e.featureRanges)mesh.userData.featureRanges=e.featureRanges;mesh.castShadow=e.castShadow;mesh.receiveShadow=e.receiveShadow;group.add(mesh);}}

 dispose(){for(const parts of this.parts.values())for(const p of parts)p.dispose();this.parts.clear();}
}
// A small grid index limits vegetation and lamp placement checks to nearby geometries.
export class GridIndex {constructor(size=64){this.size=size;this.cells=new Map();}keys(b){const out=[];for(let x=Math.floor(b[0]/this.size);x<=Math.floor(b[2]/this.size);x++)for(let z=Math.floor(b[1]/this.size);z<=Math.floor(b[3]/this.size);z++)out.push(x+':'+z);return out;}add(b,value){for(const k of this.keys(b))(this.cells.get(k)??this.cells.set(k,[]).get(k)).push(value);}query(p,r=0){const found=new Set();for(const k of this.keys([p[0]-r,p[1]-r,p[0]+r,p[1]+r]))for(const v of this.cells.get(k)??[])found.add(v);return [...found];}}
export function nearestSegment(p,path){let best=Infinity,dx=1,dz=0,l=1;for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],x=b[0]-a[0],z=b[1]-a[1],len2=x*x+z*z;if(len2<.0001)continue;const q=segmentDistanceSquared(p,a,b);if(q<best){best=q;dx=x;dz=z;l=Math.sqrt(len2);}}return {d:Math.sqrt(best),dir:[dx/l,dz/l]};}
