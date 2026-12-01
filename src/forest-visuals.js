import * as THREE from 'three';
import {bounds,inPolygon,segmentDistance,rand} from './geometry.js';
const hash01=s=>{let h=Math.floor(rand(s)*4294967296);h=Math.imul(h^(h>>>16),0x45d9f3b);return ((h^(h>>>16))>>>0)/4294967296;};
export function forestPositions(f,p,rings,out,blocked,config){
 const {spacingM=7,maxTreesPerChunk=4096,cellSizeM=64}=config.forestGeometry??{},limit=Math.min(4096,Math.max(1,maxTreesPerChunk)),b=bounds(rings[0]),area=(b[2]-b[0])*(b[3]-b[1]),step=Math.max(5,spacingM,Math.sqrt(area/Math.max(1,limit*4)));let attempts=0;
 for(let x=Math.floor(b[0]/step);x*step<b[2]&&out.size<limit&&attempts<limit*16;x++)for(let z=Math.floor(b[1]/step);z*step<b[3]&&out.size<limit&&attempts++<limit*16;z++){
  const seed=f.id+':'+x+':'+z,q=[(x+.12+.76*hash01(seed+'x'))*step,(z+.12+.76*hash01(seed+'z'))*step],height=6+hash01(seed+'h')*13,conifer=p.id.endsWith('conifer')||p.id.endsWith('mixed')&&hash01(seed+'kind')<.48,w=height*(conifer?.42:.70)*(.8+.55*hash01(seed+'width')),r=w*.35;
  if(!inPolygon(q,rings)||rings.some(ring=>ring.slice(1).some((v,i)=>segmentDistance(q,ring[i],v)<r))||blocked(q,r))continue;
  const key=Math.round(q[0]/5)+':'+Math.round(q[1]/5);if(out.has(key))continue;
  out.set(key,{q,height,w,conifer,variant:Number(hash01(seed+'variant')>.5),yaw:hash01(seed+'yaw')*Math.PI*2,cell:Math.floor(q[0]/cellSizeM)+':'+Math.floor(q[1]/cellSizeM)});
 }
}
const pose=(x,y,z,sx,sy,sz,angle=0)=>({x,y,z,sx,sy,sz,angle});
export function emitForest(positions,groups,instances,detailed){
 const sprites=[[],[],[],[]],cells=new Map();
 for(const {q,height:h,w,conifer,variant=0,yaw=0,cell} of [...positions.values()].sort((a,b)=>hash01(a.q.join(':'))-hash01(b.q.join(':')))){
  const [x,z]=q,i=Number(conifer)*2+variant;sprites[i].push(pose(x,h/2,z,w,h,w));
  if(detailed){const a=cells.get(cell+':'+i)??{trunks:[],crowns:[],conifer};a.trunks.push(pose(x,h*.3,z,h*.018,h*.6,h*.018,yaw));a.crowns.push(pose(x,h*.65,z,w*.5,h*(conifer?.36:.35),w*(variant?.38:.5),yaw));cells.set(cell+':'+i,a);}
 }
 for(const i of [0,1,2,3])instances(groups.forestBillboards,['forestBroadleaf','forestBroadleafAlt','forestConifer','forestConiferAlt'][i],i>=2?'forestConifer':'forestBroadleaf',sprites[i]);
 for(const a of cells.values()){instances(groups.forestNear,'trunk','trunk',a.trunks,true);instances(groups.forestNear,a.conifer?'cone':'ico1',a.conifer?'tree.conifer':'tree.broadleaf',a.crowns,true);}
}
export function forestAtlas(){
 const n=128,w=n*4,data=new Uint8Array(w*n*4);
 for(let type=0;type<4;type++)for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const u=(x+.5)/n*2-1,v=(y+.5)/n,noise=hash01(type+':'+x+':'+y),trunk=Math.abs(u)<.045&&v<.48;
  let foliage=false;if(type<2){for(const [cx,cy,rx,ry] of [[0,.66,.57,.29],[-.34,.57,.44,.24],[.34,.57,.44,.25],[-.16,.83,.43,.15],[.19,.79,.43,.19]])if(((u-cx)/(rx*(type===1?.78:1)))**2+((v-cy-(type===1?.04:0))/ry)**2<.94+noise*.15)foliage=true;}
  else{for(const [base,top,rad] of [[.18,.74,.85],[.35,.86,.66],[.52,.98,.46]])if(v>=base&&v<top&&Math.abs(u)<rad*(type===3?.73:1)*(1-(v-base)/(top-base))*(.86+.25*noise))foliage=true;}
  const i=(y*w+type*n+x)*4,shade=.72+.27*noise+.15*(u<0?1:0);
  const c=foliage?([[86,137,63],[112,145,73],[59,104,57],[72,113,88]][type]):[103,76,45];for(let k=0;k<3;k++)data[i+k]=Math.min(255,Math.round(c[k]*shade));data[i+3]=foliage||trunk?255:0;
 }
 const tex=new THREE.DataTexture(data,w,n);tex.colorSpace=THREE.SRGBColorSpace;tex.magFilter=THREE.LinearFilter;tex.minFilter=THREE.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.needsUpdate=true;return tex;
}
export function forestQuad(conifer,variant=0){
 const g=new THREE.PlaneGeometry(1,1),uv=g.getAttribute('uv');for(let i=0;i<uv.count;i++)uv.setX(i,(uv.getX(i)*.98+.01+Number(conifer)*2+variant)*.25);
 g.boundingBox=new THREE.Box3(new THREE.Vector3(-.75,-.75,-.75),new THREE.Vector3(.75,.75,.75));g.boundingSphere=new THREE.Sphere(new THREE.Vector3(),1);return g;
}
export function billboardMaterial(atlas){
 const m=new THREE.MeshBasicMaterial({map:atlas,alphaTest:.48,side:THREE.DoubleSide});
 m.onBeforeCompile=shader=>{shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0);
 mvPosition.xy += position.xy * vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
 gl_Position = projectionMatrix * mvPosition;`);};m.customProgramCacheKey=()=> 'woc-forest-billboard-v1';return m;
}
