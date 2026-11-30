import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { land, coast, greens, roads, buildings, surfaces, piers, locations, districts } from './world.js';
import {LOD,roundPolygon,naturalCoast,contains,boundaryDistance,roadDistance,carriageWidth,crossingPlans,pathLength,pathSample} from './details.js';

// Rendering only. No simulated movement, state mutation, or C++ dependencies.
const $=id=>document.getElementById(id), root=$('map'), labels=$('labels');
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.15;
renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
root.appendChild(renderer.domElement);
const scene=new THREE.Scene(); scene.background=new THREE.Color('#081622');
const camera=new THREE.OrthographicCamera(-1,1,1,-1,1,5500);
const composer=new EffectComposer(renderer); composer.addPass(new RenderPass(scene,camera));
const bloom=new UnrealBloomPass(new THREE.Vector2(1,1),0.48,0.65,0.82); composer.addPass(bloom); composer.addPass(new OutputPass());
const hemi=new THREE.HemisphereLight('#a2c8ff','#20252b',1.8); scene.add(hemi);
const sun=new THREE.DirectionalLight('#b7d9ff',2.1); sun.position.set(-650,850,-420); sun.castShadow=true;
Object.assign(sun.shadow.camera,{left:-820,right:820,top:820,bottom:-820,near:10,far:2400}); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.mapSize.set(2048,2048); sun.shadow.normalBias=.45; sun.shadow.bias=-.00015; scene.add(sun);
const fill=new THREE.DirectionalLight('#799ccb',.45);fill.position.set(650,300,600);scene.add(fill);
const palette={
 sidewalk:['#536879','#c7cecc'],curb:['#253949','#8b999c'],asphalt:['#263847','#757d83'],asphaltMain:['#51483b','#85817a'],crosswalk:['#c2d3db','#f5f5ed'],parkPath:['#657364','#c7bfa2'],rock:['#746d61','#b0a38e'],shrub:['#315b3b','#66965b'],pole:['#233a49','#65717c'],signalBody:['#142631','#29323a'],
 land:['#172b3b','#a7b7bc'], parcel:['#223744','#99aab0'], beach:['#9f835b','#d8c391'], plaza:['#344957','#b8c5c6'], promenade:['#526068','#d4c7ac'], grass:['#244b35','#7ca58a'],
 roofResidential:['#345773','#7895ad'],roofCommercial:['#42617c','#8da6ba'],roofWarehouse:['#2c4c66','#728fa4'],wall:['#233b50','#8297a7'],trim:['#6b95b0','#b3c7d4'],roofUnit:['#304857','#8c9da5'],window:['#102333','#496477'],windowLit:['#ffb759','#658195'],pier:['#6d6652','#b7a17b'],
 roadEdge:['#273e50','#8a9ca6'],roadLocal:['#6c8495','#e1e6e7'],roadMain:['#84724f','#e4d3ab'],roadInner:['#a18c61','#eee0bb'],roadGlow:['#ffd08a','#b5a071'],marking:['#ffe3ae','#a48f5a'],tree1:['#386c49','#6e9d63'],tree2:['#285b43','#56935d'],tree3:['#437b4e','#84ac72'],trunk:['#463e35','#75624a']
};
const mats={}; let isNight=true;
for(const [name,colors] of Object.entries(palette)){
 const basic=['roadEdge','roadLocal','roadMain','roadInner','roadGlow','marking','sidewalk','curb','asphalt','asphaltMain','crosswalk','parkPath'].includes(name);
 mats[name]=basic?new THREE.MeshBasicMaterial({color:colors[0]}):new THREE.MeshStandardMaterial({color:colors[0],roughness:.89,metalness:0,side:THREE.DoubleSide});
}
function shape(poly){const s=new THREE.Shape();poly.forEach(([x,z],i)=>i?s.lineTo(x,-z):s.moveTo(x,-z));s.closePath();return s;}
function flat(poly,y,mat){const g=new THREE.ShapeGeometry(shape(poly));g.rotateX(-Math.PI/2);const m=new THREE.Mesh(g,mat);m.position.y=y;m.receiveShadow=true;scene.add(m);return m;}
function extrude(poly,h,roof,wall){const g=new THREE.ExtrudeGeometry(shape(poly),{depth:h,bevelEnabled:false,curveSegments:1});g.rotateX(-Math.PI/2);const m=new THREE.Mesh(g,[roof,wall]);m.castShadow=true;m.receiveShadow=true;return m;}
const natural=naturalCoast(coast,surfaces.filter(s=>s[0]==='beach').map(s=>s[1]));
const visualCoast=natural.coast;
const visualGreens=[...greens,...surfaces.filter(s=>s[0]==='grass').map(s=>s[1])].map(p=>roundPolygon(p,11));
// A world-space distance field: cyan shoreline, fade to deep ocean, optional contours.
const extent=1800, res=512, data=new Uint8Array(res*res*4);
function segmentDist(x,z,a,b){const dx=b[0]-a[0],dz=b[1]-a[1],l=dx*dx+dz*dz;const t=l?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/l)):0;return Math.hypot(x-a[0]-dx*t,z-a[1]-dz*t);}
for(let j=0;j<res;j++)for(let i=0;i<res;i++){const x=-extent+(i+.5)*2*extent/res,z=-extent+(j+.5)*2*extent/res;let d=1e9;for(let k=1;k<visualCoast.length;k++)d=Math.min(d,segmentDist(x,z,visualCoast[k-1],visualCoast[k]));const idx=(j*res+i)*4;const v=Math.round(Math.min(d,900)/900*65535);data[idx]=v>>8;data[idx+1]=v&255;data[idx+3]=255;}
// Use a float field for smooth filtering (rather than interpolating packed bytes).
const distanceData=new Float32Array(res*res);for(let i=0;i<distanceData.length;i++)distanceData[i]=((data[4*i]*256+data[4*i+1])/65535)*900;
// Canvas-compatible byte texture with linear filtering; 0..600m at 2.35m precision.
const dBytes=new Uint8Array(res*res);for(let i=0;i<dBytes.length;i++)dBytes[i]=Math.round(Math.min(600,distanceData[i])/600*255);
const distanceTex=new THREE.DataTexture(dBytes,res,res,THREE.RedFormat,THREE.UnsignedByteType);distanceTex.magFilter=distanceTex.minFilter=THREE.LinearFilter;distanceTex.needsUpdate=true;
const waterMat=new THREE.ShaderMaterial({uniforms:{distField:{value:distanceTex},shallow:{value:new THREE.Color('#1598ac')},mid:{value:new THREE.Color('#0b435d')},deep:{value:new THREE.Color('#071b2b')},rim:{value:new THREE.Color('#38eaff')},night:{value:1},grid:{value:1}},vertexShader:`varying vec2 wp; void main(){vec4 w=modelMatrix*vec4(position,1.);wp=w.xz;gl_Position=projectionMatrix*viewMatrix*w;}`,fragmentShader:`
 uniform sampler2D distField;uniform vec3 shallow,mid,deep,rim;uniform float night,grid;varying vec2 wp;
 void main(){float d=texture2D(distField,clamp(wp/${2*extent}.0+.5,0.,1.)).r*600.;vec3 c=mix(shallow,mid,smoothstep(0.,105.,d));c=mix(c,deep,smoothstep(85.,480.,d));float glow=exp(-d/13.);c+=rim*glow*(.20+night*1.25);float band=abs(fract(d/36.+.5)-.5);float contour=(1.-smoothstep(.012,.045,band))*smoothstep(8.,28.,d)*(1.-smoothstep(180.,480.,d));vec2 g=abs(fract(wp/100.+.5)-.5);float crosshair=max((1.-smoothstep(.007,.016,g.x))*(1.-smoothstep(.025,.04,g.y)),(1.-smoothstep(.007,.016,g.y))*(1.-smoothstep(.025,.04,g.x)));c+=rim*(contour*.035+crosshair*.075)*grid;gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`});
const water=new THREE.Mesh(new THREE.PlaneGeometry(extent*2,extent*2).rotateX(-Math.PI/2),waterMat);water.position.y=-.45;scene.add(water);
// Extend only the artificial world borders visually; actual coast unchanged.
flat([[-extent,-extent],[coast[0][0],-extent],...visualCoast,[coast.at(-1)[0],extent],[-extent,extent]],0,mats.land);
// Broad, world-anchored color variation and wet sand; no external textures.
function naturalMaterial(mat,beach=false){mat.onBeforeCompile=shader=>{shader.uniforms.natureDistance={value:distanceTex};shader.vertexShader='varying vec2 natureXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n natureXZ=(modelMatrix*vec4(transformed,1.0)).xz;');shader.fragmentShader='varying vec2 natureXZ; uniform sampler2D natureDistance;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
 float n=sin(natureXZ.x*.11+sin(natureXZ.y*.073))*cos(natureXZ.y*.087+sin(natureXZ.x*.06));
 float n2=sin(natureXZ.x*.39+natureXZ.y*.28)*cos(natureXZ.y*.43);
 diffuseColor.rgb*=1.0+n*.09+n2*.025;
 ${beach?'float shore=texture2D(natureDistance,clamp(natureXZ/3600.0+0.5,0.0,1.0)).r*600.0; diffuseColor.rgb*=mix(.66,1.08,smoothstep(1.0,13.0+n*2.0,shore));':''}`);};mat.customProgramCacheKey=()=>beach?'wet-sand-v2':'organic-grass-v2';}
naturalMaterial(mats.grass);naturalMaterial(mats.beach,true);
for(const p of visualGreens)flat(p,.10,mats.grass);
for(const [type,p] of surfaces)if(type!=='grass')flat(type==='beach'?natural.beach(p):p,.12,mats[type]);
for(const [p,h] of piers){const m=extrude(p,h,mats.pier,mats.wall);scene.add(m);}
// Batched flat round-ended street corridors. The geometry follows actual centerlines.
function stroke(path,width,y,mat){const positions=[];const tri=(a,b,c)=>positions.push(a[0],y,a[1],b[0],y,b[1],c[0],y,c[1]);const r=width/2;
 for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],dx=b[0]-a[0],dz=b[1]-a[1],n=Math.hypot(dx,dz);if(!n)continue;const nx=-dz/n*r,nz=dx/n*r;const p=[a[0]+nx,a[1]+nz],q=[a[0]-nx,a[1]-nz],u=[b[0]+nx,b[1]+nz],v=[b[0]-nx,b[1]-nz];tri(p,u,q);tri(q,u,v);}
 for(const p of path)for(let i=0;i<14;i++){const a=i*Math.PI/7,b=(i+1)*Math.PI/7;tri(p,[p[0]+Math.cos(b)*r,p[1]+Math.sin(b)*r],[p[0]+Math.cos(a)*r,p[1]+Math.sin(a)*r]);}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.computeVertexNormals();const m=new THREE.Mesh(g,mat);m.material.side=THREE.DoubleSide;scene.add(m);return m;}
// Draw complete layers across the network, so pavement and curbs never cut across intersections.
const roadGroup=new THREE.Group();scene.add(roadGroup);
function roadStroke(path,w,y,mat){const m=stroke(path,w,y,mat);roadGroup.add(m);return m;}
for(const r of roads)roadStroke(r[3],r[1],.21,mats.sidewalk);
for(const r of roads)roadStroke(r[3],carriageWidth(r)+.60,.24,mats.curb);
for(const r of roads)if(r[2])roadStroke(r[3],carriageWidth(r)+.12,.26,mats.roadGlow);
for(const r of roads)roadStroke(r[3],carriageWidth(r)-(r[2]?.72:0),.29+(r[2]?.001:0),r[2]?mats.asphaltMain:mats.asphalt);
const markingGroup=new THREE.Group(),crosswalkGroup=new THREE.Group();scene.add(markingGroup,crosswalkGroup);
const crossings=crossingPlans(roads,buildings,land);
for(const r of roads.filter(r=>r[2]&&r[0]!=='north-avenue')){const length=pathLength(r[3]);for(let s=6;s+7<length;s+=19){const a=pathSample(r[3],s),b=pathSample(r[3],s+7),m=pathSample(r[3],s+3.5);if([a,b,m].some(q=>roads.some(o=>o!==r&&roadDistance(q.p,o)<o[1]/2+5)||crossings.some(c=>c.r===r&&Math.hypot(c.p[0]-q.p[0],c.p[1]-q.p[1])<4)))continue;markingGroup.add(stroke([a.p,b.p],.28,.34,mats.marking));}}
function rectangleAt(p,dir,n,len,width){return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>[p[0]+dir[0]*len/2*a+n[0]*width/2*b,p[1]+dir[1]*len/2*a+n[1]*width/2*b]);}
// Combine all zebra stripes into one geometry/material instead of hundreds of draw calls.
const zebraVertices=[];
for(const c of crossings){for(let t=-c.half+.7;t<c.half-.4;t+=1.3){const p=[c.p[0]+c.n[0]*t,c.p[1]+c.n[1]*t],q=rectangleAt(p,c.dir,c.n,3.5,.75);for(const i of [0,2,1,0,3,2])zebraVertices.push(q[i][0],.35,q[i][1]);}}
const zebraGeometry=new THREE.BufferGeometry();zebraGeometry.setAttribute('position',new THREE.Float32BufferAttribute(zebraVertices,3));zebraGeometry.computeVertexNormals();mats.crosswalk.side=THREE.DoubleSide;crosswalkGroup.add(new THREE.Mesh(zebraGeometry,mats.crosswalk));
// Deterministic roof variations and facade windows; per-building LOD groups.
let seed=20261130;const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const boxGeo=new THREE.BoxGeometry(1,1,1);const temp=new THREE.Object3D();
function box(group,mat,x,y,z,w,h,d,yaw=0,shadow=true){const m=new THREE.Mesh(boxGeo,mat);m.position.set(x,y,z);m.scale.set(w,h,d);m.rotation.y=yaw;m.castShadow=shadow;m.receiveShadow=true;group.add(m);return m;}
function bounds(poly){return [Math.min(...poly.map(p=>p[0])),Math.min(...poly.map(p=>p[1])),Math.max(...poly.map(p=>p[0])),Math.max(...poly.map(p=>p[1]))];}
function inside(x,z,p){let hit=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const a=p[i],b=p[j];if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
function instanced(group,geometry,mat,items,cast=false){if(!items.length)return;const m=new THREE.InstancedMesh(geometry,mat,items.length);items.forEach((o,i)=>{temp.position.set(...o.pos);temp.rotation.set(0,o.yaw||0,0);temp.scale.set(...o.scale);temp.updateMatrix();m.setMatrixAt(i,temp.matrix);});m.instanceMatrix.needsUpdate=true;m.castShadow=cast;m.receiveShadow=true;group.add(m);return m;}
function gabled(poly,h,roofH,mat,wallMat){const [x1,z1,x2,z2]=bounds(poly);const base=h-roofH;const a=[x1,base,z1],b=[x2,base,z1],c=[x2,base,z2],d=[x1,base,z2];let p,q,roofTris,wallTris;
 if(x2-x1>=z2-z1){p=[x1,h,(z1+z2)/2];q=[x2,h,(z1+z2)/2];roofTris=[a,b,q,a,q,p,d,p,q,d,q,c];wallTris=[a,p,d,b,c,q];}else{p=[(x1+x2)/2,h,z1];q=[(x1+x2)/2,h,z2];roofTris=[a,p,q,a,q,d,b,c,q,b,q,p];wallTris=[a,b,p,d,q,c];}
 const make=(tris,m)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(tris.flat(),3));g.computeVertexNormals();const obj=new THREE.Mesh(g,m);obj.castShadow=true;obj.receiveShadow=true;return obj;};return [make(roofTris,mat),make(wallTris,wallMat)];}
const bGroups=[],pickables=[];
for(const b of buildings){const group=new THREE.Group(),detail=new THREE.Group();scene.add(group);group.add(detail);const [x1,z1,x2,z2]=bounds(b.poly),cx=(x1+x2)/2,cz=(z1+z2)/2;
 const roof=mats['roof'+b.p[0].toUpperCase()+b.p.slice(1)], isRect=b.poly.length===4&&b.poly.every(([x,z])=>(x===x1||x===x2)&&(z===z1||z===z2)), gable=isRect&&(b.p==='residential'||b.id==='dock-11');const rh=gable?(b.id==='dock-11'?4:Math.min(b.h*.23,5)):0, eave=b.h-rh;
 const main=extrude(b.poly,eave,roof,mats.wall);group.add(main);main.userData.building=b;pickables.push(main);
 if(gable){for(const r of gabled(b.poly,b.h,rh,roof,mats.wall)){group.add(r);r.userData.building=b;pickables.push(r);}}
 const lit=[],dark=[];
 for(let i=0;i<b.poly.length;i++){const a=b.poly[i],c=b.poly[(i+1)%b.poly.length],dx=c[0]-a[0],dz=c[1]-a[1],len=Math.hypot(dx,dz);if(!len)continue;const yaw=-Math.atan2(dz,dx),ox=dz/len,oz=-dx/len;
 if(!gable)box(group,mats.trim,(a[0]+c[0])/2,b.h+.25,(a[1]+c[1])/2,len,.6,.7,yaw,false);
 for(let yy=3.2;yy<eave-1.5;yy+=4.8){const n=Math.floor(len/(b.p==='warehouse'?10:6));for(let k=0;k<n;k++){const t=(k+.5)/n,x=a[0]+dx*t+ox*.13,z=a[1]+dz*t+oz*.13;(rng()<.23?lit:dark).push({pos:[x,yy,z],scale:[b.p==='warehouse'?3.8:2.6,1.4,.35],yaw});}}
 }
 instanced(detail,boxGeo,mats.window,dark);instanced(detail,boxGeo,mats.windowLit,lit);
 if(!gable&&isRect&&x2-x1>23&&z2-z1>20){box(detail,mats.roofUnit,cx,b.h+1,cz,Math.min(12,(x2-x1)*.3),2,Math.min(8,(z2-z1)*.24));if(b.id==='old-11')box(detail,mats.trim,cx+8,b.h+.25,cz,4,.6,12);}
 bGroups.push({b,group,detail});
}
// Decorative park walks: sample an elliptical loop only where the full corridor fits.
const parkPathGroup=new THREE.Group(),natureGroup=new THREE.Group();scene.add(parkPathGroup,natureGroup);
const parkPaths=[];
for(const poly of visualGreens){const [x1,z1,x2,z2]=bounds(poly);if(x2-x1<75||z2-z1<65)continue;const cx=(x1+x2)/2,cz=(z1+z2)/2;let loop=null;
 for(const f of [.33,.28,.22,.16]){const p=Array.from({length:41},(_,i)=>{const a=i/40*Math.PI*2;return [cx+Math.cos(a)*(x2-x1)*f,cz+Math.sin(a)*(z2-z1)*f*(1+.09*Math.sin(a*3))];});if(p.every(q=>contains(q,poly)&&boundaryDistance(q,poly)>4&&!roads.some(r=>roadDistance(q,r)<r[1]/2+4)&&!buildings.some(b=>contains(q,b.poly)||boundaryDistance(q,b.poly)<4))){loop=p;break;}}
 if(loop){parkPaths.push(loop);parkPathGroup.add(stroke(loop,2.3,.16,mats.parkPath));}
}
function clearOfProps(p,r=2){return !roads.some(o=>roadDistance(p,o)<o[1]/2+r)&&!buildings.some(b=>contains(p,b.poly)||boundaryDistance(p,b.poly)<r)&&!piers.some(([poly])=>contains(p,poly)||boundaryDistance(p,poly)<r);}
const rocks=[],shrubs=[];
for(const [type,original] of surfaces.filter(s=>s[0]==='beach')){const poly=natural.beach(original),[x1,z1,x2,z2]=bounds(poly);for(let i=0,n=0;i<450&&n<34;i++){const p=[x1+rng()*(x2-x1),z1+rng()*(z2-z1)];if(!contains(p,poly)||boundaryDistance(p,poly)<2||!clearOfProps(p,2)||rocks.some(q=>Math.hypot(q.pos[0]-p[0],q.pos[2]-p[1])<3))continue;const r=.4+rng()*1.1;rocks.push({pos:[p[0],.3+r*.32,p[1]],scale:[r,r*.48,r*.75],yaw:rng()*6.28});n++;}}
for(const poly of visualGreens){const [x1,z1,x2,z2]=bounds(poly);for(let i=0,n=0;i<160&&n<14;i++){const p=[x1+rng()*(x2-x1),z1+rng()*(z2-z1)];if(!contains(p,poly)||boundaryDistance(p,poly)<2||!clearOfProps(p,2)||parkPaths.some(l=>l.slice(1).some((b,k)=>segmentDist(p[0],p[1],l[k],b)<3))||shrubs.some(q=>Math.hypot(q.pos[0]-p[0],q.pos[2]-p[1])<3))continue;const r=.8+rng()*1.3;shrubs.push({pos:[p[0],r*.55,p[1]],scale:[r,r*.65,r],yaw:rng()*6.28});n++;}}
instanced(natureGroup,new THREE.DodecahedronGeometry(1,0),mats.rock,rocks,true);instanced(natureGroup,new THREE.IcosahedronGeometry(1,0),mats.shrub,shrubs,true);
// Low-poly traffic lights, on the sidewalk at the right side of crossing approaches.
// Decorative signals only: no traffic simulation. Static opposing directions are not modelled.
const signalGroup=new THREE.Group();scene.add(signalGroup);
const signalOff=new THREE.MeshStandardMaterial({color:'#38414a',roughness:.8});
const signalColors=['#ff4549','#ffc747','#48eea1'].map(color=>new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:1.8,roughness:.5}));
const signalSites=[];
for(const c of crossings){if(!c.r[2])continue;const sign=1;const x=c.p[0]+c.n[0]*(c.half+1.05)*sign+c.dir[0]*2.2,z=c.p[1]+c.n[1]*(c.half+1.05)*sign+c.dir[1]*2.2;const p=[x,z];if(!contains(p,land)||buildings.some(b=>contains(p,b.poly)||boundaryDistance(p,b.poly)<.7)||piers.some(([poly])=>contains(p,poly))||roads.some(o=>o!==c.r&&roadDistance(p,o)<o[1]/2+.4)||signalSites.some(q=>Math.hypot(x-q[0],z-q[1])<4))continue;signalSites.push(p);
 const g=new THREE.Group();g.position.set(x,.23,z);g.rotation.y=-Math.atan2(c.dir[1],c.dir[0])+Math.PI/2;signalGroup.add(g);
 box(g,mats.pole,0,2.0,0,.28,4,.28);box(g,mats.curb,0,.12,0,.65,.24,.65);box(g,mats.signalBody,0,3.8,0,.70,1.45,.45);
 for(let i=0;i<3;i++){const lamp=new THREE.Mesh(new THREE.SphereGeometry(.17,10,6),i===2?signalColors[i]:signalOff);lamp.position.set(0,4.27-i*.44,-.27);lamp.scale.z=.48;g.add(lamp);box(g,mats.signalBody,0,4.44-i*.44,-.27,.52,.10,.50,0,false);}
}
// Procedural translucent clouds: world-space billboards, behind HTML labels, no downloads.
const cloudGroup=new THREE.Group();scene.add(cloudGroup);const cloudSprites=[];
function cloudTexture(){const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;const ctx=canvas.getContext('2d');for(let i=0;i<28;i++){const x=85+rng()*342,y=65+rng()*126,r=25+rng()*55;const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'rgba(255,255,255,0.20)');g.addColorStop(.42,'rgba(255,255,255,0.11)');g.addColorStop(1,'rgba(255,255,255,0)');ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);}const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;return t;}
const cloudTextures=[cloudTexture(),cloudTexture(),cloudTexture()];
for(let i=0;i<13;i++){const m=new THREE.SpriteMaterial({map:cloudTextures[i%3],color:'#b6c9d6',transparent:true,opacity:0,depthWrite:false,toneMapped:false});const sprite=new THREE.Sprite(m);const x=-1100+rng()*2200,z=-850+rng()*1700,w=280+rng()*420;const y=150+rng()*75;sprite.position.set(x,y,z);sprite.scale.set(w,w*.5,1);sprite.renderOrder=30;cloudGroup.add(sprite);cloudSprites.push({sprite,x,z,y,speed:2+rng()*3});}

// Trees only in explicit grass polygons. Reject roads, buildings, boundary-adjacent and crowded sites.
const treeGroup=new THREE.Group();scene.add(treeGroup);const treePos=[],trunks=[],crowns=[[],[],[]];
for(const p of visualGreens){const [x1,z1,x2,z2]=bounds(p);const desired=Math.min(65,Math.ceil((x2-x1)*(z2-z1)/380));let count=0;for(let attempt=0;attempt<desired*18&&count<desired;attempt++){const x=x1+rng()*(x2-x1),z=z1+rng()*(z2-z1);if(!inside(x,z,p)||p.some((a,i)=>segmentDist(x,z,a,p[(i+1)%p.length])<4)||roads.some(r=>r[3].some((a,i)=>i&&segmentDist(x,z,r[3][i-1],a)<r[1]/2+4))||parkPaths.some(l=>l.slice(1).some((b,k)=>segmentDist(x,z,l[k],b)<5))||shrubs.some(q=>Math.hypot(x-q.pos[0],z-q.pos[2])<3)||buildings.some(b=>inside(x,z,b.poly)||b.poly.some((a,i)=>segmentDist(x,z,a,b.poly[(i+1)%b.poly.length])<4))||treePos.some(q=>Math.hypot(x-q[0],z-q[1])<9))continue;
 treePos.push([x,z]);count++;const h=5+rng()*5,r=2.7+rng()*1.7;trunks.push({pos:[x,h*.27,z],scale:[.65,h*.54,.65]});crowns[Math.floor(rng()*3)].push({pos:[x,h*.66,z],scale:[r,h*.48,r],yaw:rng()*6.28});}}
instanced(treeGroup,new THREE.CylinderGeometry(.65,1,1,6),mats.trunk,trunks,true);crowns.forEach((c,i)=>instanced(treeGroup,new THREE.IcosahedronGeometry(1,1),mats['tree'+(i+1)],c,true));
// HUD marker layer uses the same world-space camera projection.
const labelItems=[];function addLabel(name,x,z,y,kind,click){const el=document.createElement(click?'button':'div');el.className='label '+kind;el.textContent=name;if(click)el.onclick=click;labels.appendChild(el);labelItems.push({el,x,z,y,kind});return el;}
let selected=null;const selectBox=new THREE.Box3Helper(new THREE.Box3(),0xffca78);selectBox.visible=false;scene.add(selectBox);
function showSelection(title,body,b){$('selTitle').textContent=title;$('selText').textContent=body;$('selection').style.display='block';selected=b||null;selectBox.visible=!!b;}
function clearSelection(){$('selection').style.display='none';selected=null;selectBox.visible=false;}
$('clear').onclick=clearSelection;
for(const [name,x,z,bid,type] of locations){const b=bGroups.find(v=>v.b.id===bid);addLabel(name,x,z,b?b.b.h+5:7,'poi',()=>showSelection(name,type+' · '+(bid||'Grünfläche'),b));}
for(const [name,x,z] of districts)addLabel(name,x,z,2,'district');addLabel('Breakwater Bay',475,-214,0,'bay');
addLabel('●',-9,4,5,'unit');addLabel('●',32,4,5,'unit');addLabel('▲',134,4,5,'unit player');
// Orthographic orbit/pan with smooth zoom-dependent tilt and geometry detail.
let span=700,targetSpan=700,yaw=0,pitch=40,targetPitch=40,autoTilt=true;const focus=new THREE.Vector3(30,0,-65), ground=new THREE.Plane(new THREE.Vector3(0,1,0),0),ray=new THREE.Raycaster(),ndc=new THREE.Vector2();
const clamp=THREE.MathUtils.clamp,lerp=THREE.MathUtils.lerp,smooth=THREE.MathUtils.smoothstep;const cvs=renderer.domElement;
function updateCamera(){const aspect=root.clientWidth/Math.max(1,root.clientHeight);Object.assign(camera,{left:-span*aspect/2,right:span*aspect/2,top:span/2,bottom:-span/2});const p=THREE.MathUtils.degToRad(Math.max(.001,pitch)),distance=1800;camera.position.set(focus.x+Math.sin(yaw)*Math.sin(p)*distance,Math.cos(p)*distance,focus.z+Math.cos(yaw)*Math.sin(p)*distance);camera.up.set(-Math.sin(yaw),0,-Math.cos(yaw));camera.lookAt(focus);camera.updateProjectionMatrix();camera.updateMatrixWorld();}
function atGround(x,y){const r=cvs.getBoundingClientRect();ndc.set((x-r.left)/r.width*2-1,-(y-r.top)/r.height*2+1);ray.setFromCamera(ndc,camera);return ray.ray.intersectPlane(ground,new THREE.Vector3());}
let zoomAnchor=null;
function zoom(factor,x,y){if(x!==undefined){const p=atGround(x,y);zoomAnchor=p?{x,y,p}:null;}else zoomAnchor=null;targetSpan=clamp(targetSpan*factor,80,1650);}
cvs.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(clamp(e.deltaY,-250,250)*.0014),e.clientX,e.clientY);},{passive:false});
cvs.addEventListener('contextmenu',e=>e.preventDefault());let drag=null;
cvs.addEventListener('pointerdown',e=>{if(e.button!==0&&e.button!==2)return;zoomAnchor=null;cvs.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,rotate:e.button===2||e.shiftKey,moved:false};});
cvs.addEventListener('pointermove',e=>{if(!drag)return;if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>4)drag.moved=true;if(drag.rotate){yaw-=(e.clientX-drag.x)*.005;targetPitch=clamp(targetPitch+(e.clientY-drag.y)*.20,0,65);autoTilt=false;$('auto').checked=false;}else if(drag.moved){const a=atGround(drag.x,drag.y),b=atGround(e.clientX,e.clientY);if(a&&b){focus.add(a.sub(b));focus.x=clamp(focus.x,-1200,1200);focus.z=clamp(focus.z,-1200,1200);updateCamera();}}drag.x=e.clientX;drag.y=e.clientY;});
cvs.addEventListener('pointerup',e=>{if(drag&&!drag.moved&&!drag.rotate){const r=cvs.getBoundingClientRect();ndc.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(ndc,camera);const hit=ray.intersectObjects(pickables,false)[0];if(hit){const b=bGroups.find(g=>g.b===hit.object.userData.building);showSelection(b.b.id,`${b.b.p} · ${b.b.h} m Gebäudehöhe`,b);}else clearSelection();}drag=null;});cvs.addEventListener('pointercancel',()=>drag=null);
function view(s,x,z,p,auto){zoomAnchor=null;targetSpan=s;focus.set(x,0,z);yaw=0;targetPitch=p;autoTilt=auto;$('auto').checked=auto;clearSelection();}
$('overview').onclick=()=>view(1550,30,10,0,true);$('closeup').onclick=()=>view(200,65,-30,53,true);$('reset').onclick=()=>view(700,30,-65,40,true);
$('tilt').onclick=()=>{zoomAnchor=null;autoTilt=false;$('auto').checked=false;targetPitch=targetPitch>10?0:50;};$('north').onclick=()=>yaw=0;$('left').onclick=()=>yaw-=Math.PI/6;$('right').onclick=()=>yaw+=Math.PI/6;$('plus').onclick=()=>zoom(.76);$('minus').onclick=()=>zoom(1.32);
$('auto').onchange=e=>{autoTilt=e.target.checked;};$('angle').oninput=e=>{autoTilt=false;$('auto').checked=false;targetPitch=Number(e.target.value);};
$('grid').onchange=e=>waterMat.uniforms.grid.value=e.target.checked?1:0;
function setLight(night){isNight=night;for(const [k,cs] of Object.entries(palette))mats[k].color.set(cs[night?0:1]);if(night){mats.roadGlow.color.multiplyScalar(1.9);mats.marking.color.multiplyScalar(1.2);mats.windowLit.emissive.set('#ffab4a');mats.windowLit.emissiveIntensity=1.5;}else{mats.windowLit.emissiveIntensity=0;}hemi.color.set(night?'#a2c8ff':'#e4f3ff');hemi.intensity=night?1.7:2.4;sun.color.set(night?'#b7d9ff':'#fff3d5');sun.intensity=night?2.0:2.8;fill.intensity=night?.45:.75;
 const u=waterMat.uniforms;u.shallow.value.set(night?'#1598ac':'#80c9d3');u.mid.value.set(night?'#0b435d':'#398da7');u.deep.value.set(night?'#071b2b':'#22556e');u.night.value=night?1:0;
 for(const c of cloudSprites)c.sprite.material.color.set(night?'#a5b9d3':'#ffffff');
 $('night').classList.toggle('active',night);$('day').classList.toggle('active',!night);$('time').textContent=night?'03:25':'13:25';}
$('night').onclick=()=>setLight(true);$('day').onclick=()=>setLight(false);setLight(true);
function resize(){const w=root.clientWidth,h=root.clientHeight;renderer.setSize(w,h,false);composer.setSize(w,h);updateCamera();}window.addEventListener('resize',resize);resize();
const v=new THREE.Vector3();let last=performance.now();
function frame(now){const dt=Math.min(.05,(now-last)/1000);last=now;const alpha=1-Math.exp(-dt*11);span=lerp(span,targetSpan,alpha);if(autoTilt)targetPitch=54*(1-smooth(span,220,1100));pitch=lerp(pitch,targetPitch,alpha);updateCamera();if(zoomAnchor){const p=atGround(zoomAnchor.x,zoomAnchor.y);if(p){focus.add(zoomAnchor.p.clone().sub(p));focus.x=clamp(focus.x,-1200,1200);focus.z=clamp(focus.z,-1200,1200);updateCamera();}if(Math.abs(span-targetSpan)<.1&&Math.abs(pitch-targetPitch)<.1)zoomAnchor=null;}
 const height=.025+.975*(1-smooth(span,260,1120));for(const b of bGroups){b.group.scale.y=height;b.detail.visible=span<680&&pitch>8;}
 markingGroup.visible=span<LOD.pavement;
 crosswalkGroup.visible=$('streetDetails').checked&&span<LOD.crossings;
 signalGroup.visible=$('streetDetails').checked&&span<LOD.signals;
 parkPathGroup.visible=span<LOD.pavement;
 natureGroup.visible=$('trees').checked&&span<LOD.nature;
 const cloudAlpha=$('clouds').checked?smooth(span,LOD.cloudStart,LOD.cloudFull)*(isNight?.20:.34):0;
 cloudGroup.visible=cloudAlpha>.001;
 for(const c of cloudSprites){c.sprite.material.opacity=cloudAlpha;c.sprite.position.x=((c.x+1100+(now/1000)*c.speed)%2200)-1100;}
 $('detailStatus').textContent=signalGroup.visible?'Ampeln · Zebrastreifen':crosswalkGroup.visible?'Zebrastreifen':cloudGroup.visible?'Fernansicht · Wolken':'Straßenkörper';treeGroup.visible=$('trees').checked&&span<1000;treeGroup.scale.y=Math.min(1,height*1.4);if(selected){selectBox.box.setFromObject(selected.group);selectBox.visible=true;}
 for(const item of labelItems){const y=item.kind==='poi'?Math.max(3,item.y*height):item.y;v.set(item.x,y,item.z).project(camera);const hide=Math.abs(v.x)>1.04||Math.abs(v.y)>1.04||v.z<-1||v.z>1||(item.kind==='district'&&span<430)||(item.kind.includes('unit')&&span>1450);item.el.style.display=hide?'none':'';if(!hide){item.el.style.left=`${(v.x*.5+.5)*100}%`;item.el.style.top=`${(-v.y*.5+.5)*100}%`;}}
 $('angle').value=Math.round(targetPitch);$('angleText').textContent=Math.round(pitch)+'°';$('span').textContent=Math.round(span)+' m';$('lod').textContent=span>1050?'2D':span>680?'Volumen':'Detail';$('tilt').textContent=pitch<8?'2D':'3D';const metersPerPixel=span/root.clientHeight;const scaleM=[5,10,20,50,100,200,500].reduce((a,b)=>Math.abs(b/metersPerPixel-100)<Math.abs(a/metersPerPixel-100)?b:a);$('scale').style.width=scaleM/metersPerPixel+'px';$('scaleText').textContent=scaleM+' m';
 if($('bloom').checked&&isNight)composer.render();else renderer.render(scene,camera);requestAnimationFrame(frame);
}
$('loading').hidden=true;requestAnimationFrame(frame);
