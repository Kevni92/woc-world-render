import * as THREE from 'three';
import {roadRank,grade,minorRoad,roadLevels,projectOnRoad,motorRoad,crossingType,lanePlan,turnArrows,signalApproaches} from './road-layout.js';
import {applyVisualSettings} from './visual-settings.js';
import {classify,validateConfig,validateChunk,roadStyle,buildingStyle} from './classifier.js';
import {polygons,lines,points,inPolygon,bounds,rand,hash,flat,volume,stroke,rectangle,Batch,GridIndex,nearestSegment,pathSample,pathLength,segmentDistance,triangles} from './geometry.js';

const smooth=THREE.MathUtils.smoothstep, clamp=THREE.MathUtils.clamp;
const material=(color,basic=false)=>basic?new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}):new THREE.MeshStandardMaterial({color,roughness:.94,side:THREE.DoubleSide});
const pose=(x,y,z,sx,sy,sz,angle=0)=>({x,y,z,sx,sy,sz,angle});
function instances(group,geometry,mat,poses,shadow=false){if(!poses.length){geometry.dispose();return;}const mesh=new THREE.InstancedMesh(geometry,mat,poses.length),dummy=new THREE.Object3D();poses.forEach((p,i)=>{dummy.position.set(p.x,p.y,p.z);dummy.scale.set(p.sx,p.sy,p.sz);dummy.rotation.set(0,p.angle,0);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.instanceMatrix.needsUpdate=true;mesh.castShadow=shadow;mesh.receiveShadow=shadow;mesh.computeBoundingSphere();group.add(mesh);}
function radialTexture(cloud=false){const n=64,bytes=new Uint8Array(n*n*4);for(let z=0;z<n;z++)for(let x=0;x<n;x++){const a=(x+.5)/n*2-1,b=(z+.5)/n*2-1;let d=Math.hypot(a,b);if(cloud)d=Math.min(d,Math.hypot(a*.9+.32,b*1.3),Math.hypot(a*.9-.36,b*1.2+.09));const alpha=Math.max(0,1-d);const i=(z*n+x)*4;bytes[i]=bytes[i+1]=bytes[i+2]=255;bytes[i+3]=Math.round(255*alpha**(cloud?1.8:2.3));}const tex=new THREE.DataTexture(bytes,n,n);tex.magFilter=tex.minFilter=THREE.LinearFilter;tex.needsUpdate=true;return tex;}
function closeRing(r){return r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]?r:[...r,r[0]];}
function ring4(r){return r.slice(0,-1);}
function gableRoof(rings,h){const r=ring4(rings[0]);if(r.length!==4||rings.length!==1)return null;const [a,b,c,d]=r,dx=b[0]-a[0],dz=b[1]-a[1],ex=c[0]-b[0],ez=c[1]-b[1],l=Math.hypot(dx,dz),w=Math.hypot(ex,ez);if(l<3||w<3||Math.abs(dx*ex+dz*ez)>l*w*.04||Math.hypot(a[0]+c[0]-b[0]-d[0],a[1]+c[1]-b[1]-d[1])>.2)return null;const p=l>=w?[a,b,c,d]:[b,c,d,a],mid=(q,s)=>[(q[0]+s[0])/2,(q[1]+s[1])/2],m=mid(p[0],p[3]),n=mid(p[1],p[2]),rise=Math.min(h*.30,Math.min(l,w)*.30,6);const base=h-rise,vec=(q,y)=>[q[0],y,q[1]],A=vec(p[0],base),B=vec(p[1],base),C=vec(p[2],base),D=vec(p[3],base),M=vec(m,h),N=vec(n,h);return {base,geometry:triangles([A,B,M,B,N,M,D,M,C,C,M,N,A,M,D,B,C,N].flat())};}
function disposeGroup(group){group.traverse(o=>{o.geometry?.dispose();if(o.isInstancedMesh)o.dispose();});group.removeFromParent();group.clear();}

/** Independent of the DOM, simulation and database. Scene, camera and render loop are owned by the caller. */
export class WorldRenderer {
 constructor(scene,config,{frameId,groundBounds=[-1000,-1000,1000,1000]}={}){
  if(!frameId)throw Error('A shared metric frameId is required');this.scene=scene;this.config=validateConfig(config);this.frameId=frameId;this.chunks=new Map();this.owners=new Map();this.night=true;this.span=700;this.root=new THREE.Group();this.root.name='WOC WorldRenderer';scene.add(this.root);this.materials={};this.colors={};this.textures=[];
  const m=(id,n,d,basic=false)=>{this.materials[id]=material(n,basic);this.colors[id]=[n,d];};const t=config.theme;
  for(const [id,p] of Object.entries(config.profiles)){m(id,p.night,p.day,['road','water'].includes(p.family)||id==='prop.coast');if(p.family==='building'){const dark=c=>'#'+new THREE.Color(c).multiplyScalar(.62).getHexString();m(id+'.wall',dark(p.night),dark(p.day));}}
  m('ground',t.groundNight,t.groundDay);m('sidewalk',t.sidewalkNight,t.sidewalkDay,true);m('curb',t.curbNight,t.curbDay,true);m('mark','#b8b8ab','#e5e5d8',true);m('window',t.windowNight,t.windowDay);m('litWindow','#e5af69','#597383');this.materials.litWindow.emissive.set('#ffc77e');m('trunk','#463f38','#716047');m('pole','#43505a','#67747b');m('signalRed','#8b151c','#73191c');this.materials.signalRed.emissive.set('#e32b36');m('signalGreen','#235b37','#235b37');m('sandRoad','#524b42','#a99e85',true);
  m('coastOuter',t.coastOuterNight??'#165068',t.coastOuterDay??'#5399ad',true);m('coastInner',t.coastInnerNight??'#23778a',t.coastInnerDay??'#78bcca',true);
  const lightTexture=radialTexture();this.textures.push(lightTexture);this.materials.lightPool=new THREE.MeshBasicMaterial({color:'#e7d3b0',map:lightTexture,transparent:true,opacity:t.lightPoolOpacity??.31,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false});
  this.materials.lampHead=new THREE.MeshStandardMaterial({color:'#dac9a8',emissive:t.lampColor,emissiveIntensity:1.8});
  const cloudTex=radialTexture(true);this.textures.push(cloudTex);this.cloudGroup=new THREE.Group();this.root.add(this.cloudGroup);this.cloudMat=new THREE.SpriteMaterial({map:cloudTex,color:'#b8cbd8',transparent:true,opacity:0,depthWrite:false});this.clouds=[];
  for(let i=0;i<13;i++){const s=new THREE.Sprite(this.cloudMat);s.renderOrder=90;this.cloudGroup.add(s);this.clouds.push(s);}
  const [x,z,X,Z]=groundBounds;const g=new THREE.Mesh(new THREE.PlaneGeometry(X-x,Z-z).rotateX(-Math.PI/2),this.materials.ground);g.position.set((x+X)/2,-.12,(z+Z)/2);g.receiveShadow=true;this.root.add(g);
  this.roadColors=Object.entries(config.profiles).filter(([,p])=>p.family==='road').map(([id,p])=>({id,near:[new THREE.Color(p.night),new THREE.Color(p.day)],far:[new THREE.Color(p.overviewNight??p.night),new THREE.Color(p.overviewDay??p.day)]}));
  this.setNight(true);
 }
 setVisualSettings(settings){
  const next=applyVisualSettings(this.config,settings),t=next.theme;this.config=next;
  for(const [id,p] of Object.entries(next.profiles)){this.colors[id]=[p.night,p.day];if(p.family==='building'){const dark=c=>'#'+new THREE.Color(c).multiplyScalar(.62).getHexString();this.colors[id+'.wall']=[dark(p.night),dark(p.day)];}}
  for(const key of ['ground','sidewalk','curb','window','coastOuter','coastInner'])if(t[key+'Night']&&t[key+'Day'])this.colors[key]=[t[key+'Night'],t[key+'Day']];
  this.roadColors=Object.entries(next.profiles).filter(([,p])=>p.family==='road').map(([id,p])=>({id,near:[new THREE.Color(p.night),new THREE.Color(p.day)],far:[new THREE.Color(p.overviewNight??p.night),new THREE.Color(p.overviewDay??p.day)]}));
  this.materials.lampHead.emissive.set(t.lampColor);this.materials.lightPool.opacity=t.lightPoolOpacity??.31;this.setNight(this.night);
 }
 setNight(night){this.night=Boolean(night);for(const [id,c] of Object.entries(this.colors))this.materials[id].color.set(c[this.night?0:1]);this.materials.litWindow.emissiveIntensity=this.night?(this.config.theme.windowEmission??1.2):0;this.materials.lampHead.emissiveIntensity=this.night?(this.config.theme.lampEmission??1.5):0;this.materials.signalRed.emissiveIntensity=this.night?.65:.15;this.updateRoadPalette();for(const c of this.chunks.values())this.applyLod(c);}
 updateRoadPalette(){const t=this.config.theme,k=this.night?0:1,blend=smooth(this.span,t.roadOverviewStartM??450,t.roadOverviewFullM??2300);for(const r of this.roadColors)this.materials[r.id].color.copy(r.near[k]).lerp(r.far[k],blend);}
 setChunk(chunk){validateChunk(chunk,this.frameId);for(const f of chunk.features){const owner=this.owners.get(f.id);if(owner!==undefined&&owner!==chunk.id)throw Error(`Feature ${f.id} belongs to ${owner}, not ${chunk.id}`);}
  const group=new THREE.Group();group.name=chunk.id;let built;try{built=this.compile(chunk,group);}catch(e){disposeGroup(group);throw e;}this.removeChunk(chunk.id);this.root.add(group);this.chunks.set(chunk.id,built);for(const f of chunk.features)this.owners.set(f.id,chunk.id);this.applyLod(built);return built.stats;
 }
 removeChunk(id){const c=this.chunks.get(id);if(!c)return false;for(const fid of c.ids)this.owners.delete(fid);disposeGroup(c.group);this.chunks.delete(id);return true;}
 compile(chunk,group){
  const groups=Object.fromEntries(['terrain','street','minorStreet','structures','windows','trees','lamps','pools','markings','crossings','signals'].map(k=>{const g=new THREE.Group();g.name=k;group.add(g);return [k,g];}));const batches=Object.fromEntries(['terrain','street','minorStreet','structures','markings','crossings'].map(k=>[k,new Batch()]));
  const fts=chunk.features.map(f=>({f,p:classify(f,this.config)}));const known=fts.filter(x=>x.p);const ownedIds=new Set(chunk.features.map(f=>f.id));const context=(chunk.context??[]).filter(f=>!ownedIds.has(f.id)).map(f=>({f,p:classify(f,this.config)})).filter(x=>x.p);const environment=[...known,...context];const stats={features:fts.length,classified:known.length,skipped:fts.length-known.length,profiles:{},trees:0,lamps:0,buildings:0};for(const {p} of known)stats.profiles[p.id]=(stats.profiles[p.id]??0)+1;
  const obstacle=new GridIndex(),urban=new GridIndex(),roadIndex=new GridIndex(),mappedLamps=new GridIndex(),placedTrees=new GridIndex(),explicitTrees=new GridIndex();const roadItems=[];const treePos={};const windows=[[],[]],poles=[],heads=[],arms=[],pools=[],signalPoles=[],signalHeads=[],signalLamps=[],signalInactive=[];
  for(const {f,p} of environment){if(p.family==='building'||(p.family==='area'&&p.id==='area.urban')||(p.family==='water'&&polygons(f.geometry).length)){for(const r of polygons(f.geometry)){const b=bounds(r[0]);if(p.family==='building'||p.family==='water')obstacle.add(b,{rings:r});if(p.family==='building')urban.add([b[0]-55,b[1]-55,b[2]+55,b[3]+55],{rings:r,b,building:true});else if(p.id==='area.urban')urban.add(b,{rings:r});}}
   if(p.id==='prop.lamp')for(const q of points(f.geometry))mappedLamps.add([q[0]-24,q[1]-24,q[0]+24,q[1]+24],q);if(p.family==='tree')for(const q of points(f.geometry))explicitTrees.add([q[0]-5,q[1]-5,q[0]+5,q[1]+5],q);}
  const isUrban=q=>urban.query(q).some(o=>o.building?(q[0]>=o.b[0]-55&&q[0]<=o.b[2]+55&&q[1]>=o.b[1]-55&&q[1]<=o.b[3]+55):inPolygon(q,o.rings));
  for(const {f,p} of environment)if(p.family==='road'){if(f.tags.tunnel&&f.tags.tunnel!=='no'||grade(f.tags)<0)continue;for(const line of lines(f.geometry)){const q=pathSample(line,pathLength(line)/2)?.p;if(!q)continue;const s=roadStyle(f.tags,p,isUrban(q));const r={f,p,line,s,levels:roadLevels(f.tags,s)};if(ownedIds.has(f.id))roadItems.push(r);const b=bounds(line),margin=s.widthM/2+Math.max(s.leftM,s.rightM)+4;roadIndex.add([b[0]-margin,b[1]-margin,b[2]+margin,b[3]+margin],r);}}
  function blocked(q,radius=0){return obstacle.query(q,radius).some(o=>inPolygon(q,o.rings)||o.rings.some(r=>r.slice(1).some((b,i)=>segmentDistance(q,r[i],b)<radius)))||roadIndex.query(q,radius).some(r=>nearestSegment(q,r.line).d<r.s.widthM/2+Math.max(r.s.leftM,r.s.rightM)+radius);}
  function addTree(q,id,seed,explicit=false){if(!explicit&&(blocked(q,2.5)||explicitTrees.query(q).some(a=>Math.hypot(a[0]-q[0],a[1]-q[1])<5)))return;if(placedTrees.query(q,4).some(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<4))return;const p=this.config.profiles[id];if(!p)return;const height=p.heightM*(.75+rand(seed+'h')*.5),radius=height*(p.shape==='conifer'?.20:p.shape==='palm'?.20:.29);const a=treePos[id]??(treePos[id]={trunks:[],crowns:[],extra:[]});a.trunks.push(pose(q[0],height*.28,q[1],.24,height*.56,.24));a.crowns.push(pose(q[0],height*.70,q[1],radius,height*.30,radius,rand(seed+'yaw')*6.28));if(p.shape==='palm')for(let i=0;i<5;i++)a.extra.push(pose(q[0]+Math.cos(i*1.256)*radius*.7,height*.78,q[1]+Math.sin(i*1.256)*radius*.7,radius,.16,radius*.26,i*1.256));placedTrees.add([q[0],q[1],q[0],q[1]],q);stats.trees++;}
  const tree=addTree.bind(this);
  // Explicit trees win over generated forest instances.
  for(const {f,p} of known)if(p.family==='tree'){points(f.geometry).forEach((q,i)=>tree(q,p.id,f.id+i,true));for(const line of lines(f.geometry))for(let d=4;d<pathLength(line);d+=8){const q=pathSample(line,d);if(q)tree(q.p,p.id,f.id+d,true);}}
  const lamp=(q,dir=[1,0],side=1)=>{const h=5.7,n=[-dir[1]*side,dir[0]*side],a=Math.atan2(-n[1],n[0]);poles.push(pose(q[0],h/2,q[1],.12,h,.12));arms.push(pose(q[0]+n[0]*.55,h-.14,q[1]+n[1]*.55,1.1,.10,.11,a));heads.push(pose(q[0]+n[0]*1.1,h-.22,q[1]+n[1]*1.1,.46,.14,.28,a));pools.push(pose(q[0]+n[0]*2.5,.47,q[1]+n[1]*2.5,17,1,12,Math.atan2(-dir[1],dir[0])));stats.lamps++;};
  function findRoad(q,max=20){let best=null;for(const r of roadIndex.query(q,max)){if(!motorRoad(r)||grade(r.f.tags)!==0)continue;const n=projectOnRoad(q,r.line);if(n&&n.d<max&&(!best||n.d<best.d-.01||Math.abs(n.d-best.d)<.01&&roadRank(r.f.tags)>roadRank(best.r.f.tags)))best={...n,r};}return best;}
  const offsetPoint=(q,dir,n)=>[q[0]-dir[1]*n,q[1]+dir[0]*n];
  const advance=(q,dir,d)=>[q[0]+dir[0]*d,q[1]+dir[1]*d];
  const sameGrade=(a,b)=>grade(a.f.tags)===grade(b.f.tags);
  const clearMark=(q,r)=>!roadIndex.query(q,20).some(o=>o!==r&&motorRoad(o)&&sameGrade(o,r)&&nearestSegment(q,o.line).d<o.s.widthM/2+1.2);
  const crossingPoints=environment.filter(({f})=>f.tags.highway==='crossing').flatMap(({f})=>points(f.geometry));
  const drawCrossing=(q,tags)=>{const type=crossingType(tags);if(!type)return;const n=findRoad(q,12);if(!n||n.d>n.r.s.widthM/2+1.5)return;const {r,dir}=n,w=r.s.widthM,y=r.levels.mark+.003;const center=n.p;
   if(type==='zebra'){for(let off=-w/2+.38;off<w/2-.12;off+=.75)batches.crossings.add('prop.crossing',rectangle(offsetPoint(center,dir,off),dir,.42,2.8,y));}
   else{for(const side of [-1,1])for(let off=-w/2+.3;off<w/2-.15;off+=.75)batches.crossings.add('prop.crossing',rectangle(offsetPoint(advance(center,dir,side*1.35),dir,off),dir,.44,.13,y));}
  };
  function drawArrow(q,dir,turns,width,y){const len=Math.min(2.6,width*.9),half=Math.min(.65,width*.24),stem=advance(q,dir,-len*.48),head=advance(q,dir,len*.45);
   for(const turn of turns){const sign=turn.includes('left')?-1:turn.includes('right')?1:0;let tip=head,arm=dir,shaft=[stem,head];if(turn==='reverse')continue;
    if(sign){const bend=advance(q,dir,len*.12),side=[-dir[1]*sign,dir[0]*sign];tip=offsetPoint(advance(q,dir,turn.startsWith('slight')?len*.48:len*.18),dir,half*sign*1.35);arm=turn.startsWith('slight')?[dir[0]*.707+side[0]*.707,dir[1]*.707+side[1]*.707]:side;shaft=[stem,bend,tip];}
    batches.markings.add('mark',stroke(shaft,.15,y));const back=advance(tip,arm,-.47);batches.markings.add('mark',stroke([offsetPoint(back,arm,-.25),tip,offsetPoint(back,arm,.25)],.15,y));}
  }
  for(const r of roadItems){const {f,p,line,s,levels}=r;const raised=levels.base,l=s.leftM,rr=s.rightM,street=minorRoad(f.tags)?batches.minorStreet:batches.street;
   // Shared vertical bands: EVERY same-grade asphalt surface wins over EVERY curb/sidewalk.
   // Within asphalt, OSM road rank wins. Bridge levels always precede road rank.
   if(l||rr)street.add('sidewalk',stroke(line,s.widthM+l+rr,levels.sidewalk,(rr-l)/2));
   if(l||rr)street.add('curb',stroke(line,s.widthM+.38,levels.curb));
   const unpaved=['unpaved','gravel','ground','dirt','sand','fine_gravel','compacted'].includes(s.surface);
   street.add(unpaved?'sandRoad':p.id,stroke(line,s.widthM,levels.asphalt));
   const length=pathLength(line),lanes=lanePlan(f.tags,s),showMark=motorRoad(r)&&s.markings&&f.tags.lane_markings!=='no';
   if(showMark&&lanes.n>1&&lanes.width>=1.5){for(let i=1;i<lanes.n;i++){const off=-s.widthM/2+i*lanes.width;for(let d=3;d+4<length-2;d+=12){const a=pathSample(line,d),b=pathSample(line,d+4),mid=pathSample(line,d+2);if(!a||!b||!mid||![a,mid,b].every(q=>clearMark(q.p,r)))continue;batches.markings.add('mark',stroke([offsetPoint(a.p,a.dir,off),offsetPoint(b.p,b.dir,off)],.14,levels.mark));}}}
   if(motorRoad(r)&&f.tags.lane_markings!=='no')for(const arrow of turnArrows(f.tags,s)){if(length<8)continue;const distance=Math.min(12,length*.33),q=pathSample(line,arrow.sign===1?length-distance:distance);if(!q||!clearMark(q.p,r))continue;drawArrow(offsetPoint(q.p,q.dir,arrow.offset),q.dir.map(x=>x*arrow.sign),arrow.turns,arrow.width,levels.mark);}
   if(f.tags.footway==='crossing'||f.tags.cycleway==='crossing'){const q=pathSample(line,length/2)?.p;if(q&&!crossingPoints.some(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<8))drawCrossing(q,f.tags);}
   if(!raised&&s.lightSpacingM>0){const length=pathLength(line),step=s.lightSpacingM,start=Math.min(length*.5,step*(.35+rand(f.id+'lamp')*.3));for(let d=start,i=0;d<length-7;d+=step,i++){const q=pathSample(line,d);if(!q||(!isUrban(q.p)&&f.tags.lit!=='yes'))continue;const side=i%2?1:-1,offset=s.widthM/2+(side===1?l:rr)*.65+.25,n=[-q.dir[1]*side,q.dir[0]*side],pos=[q.p[0]+n[0]*offset,q.p[1]+n[1]*offset];if(mappedLamps.query(pos,20).some(q=>Math.hypot(q[0]-pos[0],q[1]-pos[1])<20)||obstacle.query(pos).some(o=>inPolygon(pos,o.rings))||roadIndex.query(pos).some(o=>o!==r&&nearestSegment(pos,o.line).d<o.s.widthM/2+1))continue;lamp(pos,q.dir,-side);mappedLamps.add([pos[0]-24,pos[1]-24,pos[0]+24,pos[1]+24],pos);}}
  }
  for(const {f,p} of known){
   if(p.family==='building'){stats.buildings++;const style=buildingStyle(f.tags,p);for(const rings of polygons(f.geometry)){const roof=style.roof==='gable'?gableRoof(rings,style.heightM):null;const base=roof?.base??style.heightM;const g=volume(rings,base); // Separate roof and wall faces before material batching.
     const pos=g.getAttribute('position'),norm=g.getAttribute('normal'),roofV=[],wallV=[];for(let i=0;i<pos.count;i+=3){if(norm.getY(i)<-.5)continue;const a=norm.getY(i)>.5?roofV:wallV;if(roof&&a===roofV)continue;for(let j=i;j<i+3;j++)a.push(pos.getX(j),pos.getY(j),pos.getZ(j));}g.dispose();if(roofV.length)batches.structures.add(p.id,triangles(roofV));if(wallV.length)batches.structures.add(p.id+'.wall',triangles(wallV));if(roof)batches.structures.add(p.id,roof.geometry);
     // Window rectangles along footprint edges; deterministic occupancy, no texture files.
     if(f.tags.building==='roof'||f.tags.building==='shed'||f.tags.building==='garage'||base<4)continue;const r=rings[0],floors=Math.min(20,Math.max(1,Math.floor(base/3.2)));for(let i=1;i<r.length;i++){const a=r[i-1],b=r[i],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<5)continue;const dir=[dx/len,dz/len],normal=[-dir[1],dir[0]],test=[(a[0]+b[0])/2+normal[0]*.2,(a[1]+b[1])/2+normal[1]*.2];if(inPolygon(test,rings)){normal[0]*=-1;normal[1]*=-1;}for(let d=2.5;d<len-1.5;d+=4.5)for(let floor=0;floor<floors;floor++){const y=(floor+.63)*base/floors,lit=rand(f.id+':'+i+':'+d+':'+floor)<p.litWindowRatio;windows[lit?1:0].push(pose(a[0]+dir[0]*d+normal[0]*.075,y,a[1]+dir[1]*d+normal[1]*.075,1.5,1.1,.15,Math.atan2(-dir[1],dir[0])));}}
    }
   }else if(p.family==='area'||p.family==='water'){
    const y=p.family==='water'?(p.id==='water.sea'?.025:.165):p.id==='area.urban'?.075:p.id==='area.beach'?.13:.09+Object.keys(this.config.profiles).indexOf(p.id)*.0008;
    for(const rings of polygons(f.geometry)){batches.terrain.add(p.id,flat(rings,y));if(p.family==='water'&&p.id!=='water.sea'){for(const r of rings)batches.terrain.add('coastOuter',stroke(r,2.7,y+.012));}
     if(p.family==='area'&&p.treeSpacingM>0){const b=bounds(rings[0]),step=p.treeSpacingM;let attempts=0;for(let x=Math.floor(b[0]/step)*step;x<b[2]&&attempts<24000;x+=step)for(let z=Math.floor(b[1]/step)*step;z<b[3]&&attempts++<24000;z+=step){const seed=f.id+':'+x+':'+z,q=[x+rand(seed+'x')*step*.8,z+rand(seed+'z')*step*.8];if(!inPolygon(q,rings))continue;const id=p.treeProfile==='mixed'?(rand(seed)>.45?'tree.broadleaf':'tree.conifer'):p.treeProfile;tree(q,id,seed);}}
    }
    if(p.family==='water')for(const line of lines(f.geometry))batches.terrain.add(p.id,stroke(line,f.tags.waterway==='river'?12:f.tags.waterway==='canal'?8:2.5,.167));
   }else if(p.family==='prop'){
    if(p.shape==='coast'){for(const l of lines(f.geometry)){batches.terrain.add('coastOuter',stroke(l,8,.068));batches.terrain.add('coastInner',stroke(l,2.4,.072));}}
    if(p.shape==='pier'){for(const r of polygons(f.geometry))batches.street.add(p.id,flat(r,.33));for(const l of lines(f.geometry))batches.street.add(p.id,stroke(l,3,.33));}
    if(p.shape==='lamp')for(const q of points(f.geometry)){const n=findRoad(q,40);lamp(q,n?.dir??[1,0],1);}
    if(f.tags.highway==='crossing')for(const q of points(f.geometry))drawCrossing(q,f.tags);
    if(p.shape==='signal')for(const q of points(f.geometry)){
     const candidates=roadIndex.query(q,18),approaches=signalApproaches(q,f.tags,candidates);
     for(const {r,dir,p:at,offset} of approaches){
      const others=candidates.filter(o=>o!==r&&motorRoad(o)&&sameGrade(o,r)&&nearestSegment(at,o.line).d<.15&&Math.abs(nearestSegment(at,o.line).dir[0]*dir[0]+nearestSegment(at,o.line).dir[1]*dir[1])<.8);
      const setback=others.length?Math.max(...others.map(o=>o.s.widthM/2))+1.8:0;
      const stop=advance(at,dir,-setback),pos=offsetPoint(stop,dir,offset),yaw=Math.atan2(-dir[0],-dir[1]),base=r.levels.base;
      if(obstacle.query(pos).some(o=>inPolygon(pos,o.rings)))continue;
      signalPoles.push(pose(pos[0],base+1.5,pos[1],.10,3,.10));
      signalHeads.push(pose(pos[0],base+3.2,pos[1],.32,.85,.32,yaw));
      const face=advance(pos,dir,-.18);
      signalLamps.push(pose(face[0],base+3.44,face[1],.12,.12,.12));
      signalInactive.push(pose(face[0],base+3.2,face[1],.12,.12,.12),pose(face[0],base+2.96,face[1],.12,.12,.12));
      const lane=lanePlan(r.f.tags,r.s),width=lane.one?r.s.widthM:r.s.widthM/2,center=offsetPoint(stop,dir,lane.one?0:r.s.widthM/4);
      batches.crossings.add('prop.crossing',rectangle(center,dir,width-.15,.23,r.levels.mark+.004));
     }
     if(crossingType(f.tags)&&!crossingPoints.some(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<8))drawCrossing(q,f.tags);
    }
   }
  }
  try{for(const [key,b] of Object.entries(batches))b.flush(groups[key],this.materials,{shadows:key==='structures'});}finally{for(const b of Object.values(batches))b.dispose();}
  groups.structures.position.y=groups.windows.position.y=.38;
  instances(groups.windows,new THREE.BoxGeometry(1,1,1),this.materials.window,windows[0]);instances(groups.windows,new THREE.BoxGeometry(1,1,1),this.materials.litWindow,windows[1]);
  for(const [id,a] of Object.entries(treePos)){const shape=this.config.profiles[id].shape;instances(groups.trees,new THREE.CylinderGeometry(.7,1,1,5),this.materials.trunk,a.trunks,true);instances(groups.trees,shape==='conifer'?new THREE.ConeGeometry(1,2,7):new THREE.IcosahedronGeometry(1,1),this.materials[id],a.crowns,true);instances(groups.trees,new THREE.IcosahedronGeometry(1,0),this.materials[id],a.extra,true);}
  instances(groups.lamps,new THREE.CylinderGeometry(1,1,1,5),this.materials['prop.lamp'],poles);instances(groups.lamps,new THREE.BoxGeometry(1,1,1),this.materials['prop.lamp'],arms);instances(groups.lamps,new THREE.BoxGeometry(1,1,1),this.materials.lampHead,heads);instances(groups.pools,new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),this.materials.lightPool,pools);for(const m of groups.pools.children)m.renderOrder=20;
  instances(groups.signals,new THREE.CylinderGeometry(1,1,1,5),this.materials['prop.signal'],signalPoles);instances(groups.signals,new THREE.BoxGeometry(1,1,1),this.materials['prop.signal'],signalHeads);instances(groups.signals,new THREE.SphereGeometry(1,6,4),this.materials.signalRed,signalLamps);instances(groups.signals,new THREE.SphereGeometry(1,6,4),this.materials.window,signalInactive);
  return {group,groups,stats,ids:chunk.features.map(f=>f.id)};
 }
 applyLod(c){const t=this.config.theme,g=c.groups,s=this.span,h=.018+.982*(1-smooth(s,t.fullHeightSpanM,t.flatSpanM));g.structures.scale.y=g.windows.scale.y=h;g.windows.visible=s<t.windowSpanM;g.trees.visible=s<t.treeSpanM;g.lamps.visible=s<t.lampSpanM;g.pools.visible=this.night&&s<(t.poolSpanM??2200);g.markings.visible=s<t.markingSpanM;g.minorStreet.visible=s<(t.minorRoadSpanM??1800);g.crossings.visible=s<t.crossingSpanM;g.signals.visible=s<t.signalSpanM;}
 update({spanM,focus=[0,0],seconds=0,clouds=true}={}){if(!Number.isFinite(spanM)||spanM<=0)throw Error('Invalid camera span');this.span=spanM;this.updateRoadPalette();for(const c of this.chunks.values())this.applyLod(c);const t=this.config.theme;const alpha=clouds?smooth(spanM,t.cloudStartM,t.cloudFullM)*(this.night?(t.cloudOpacityNight??.13):(t.cloudOpacityDay??.22)):0;this.cloudMat.opacity=alpha;this.cloudGroup.visible=alpha>.001;if(alpha)for(let i=0;i<this.clouds.length;i++){const s=this.clouds[i],x=((rand('cx'+i)*2+seconds*.0005)%2-1)*spanM,z=(rand('cz'+i)*2-1)*spanM,w=spanM*(.22+rand('cw'+i)*.30);s.position.set(focus[0]+x,spanM*.20,focus[1]+z);s.scale.set(w,w*.44,1);}}
 getStats(){return {chunks:this.chunks.size,features:[...this.chunks.values()].reduce((n,c)=>n+c.stats.features,0),details:[...this.chunks.values()].map(c=>({id:c.group.name,...c.stats}))};}
 dispose(){for(const id of [...this.chunks.keys()])this.removeChunk(id);disposeGroup(this.root);Object.values(this.materials).forEach(m=>m.dispose());this.cloudMat.dispose();this.textures.forEach(t=>t.dispose());}
}
