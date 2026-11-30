import * as THREE from 'three';
import {businessTypes} from './business-layout.js';
// Built-in 5x7 lettering, deterministic and DOM-free (headless Three.js tests use the same assets).
const font={
 A:'01110/10001/10001/11111/10001/10001/10001',B:'11110/10001/10001/11110/10001/10001/11110',C:'01111/10000/10000/10000/10000/10000/01111',D:'11110/10001/10001/10001/10001/10001/11110',E:'11111/10000/10000/11110/10000/10000/11111',F:'11111/10000/10000/11110/10000/10000/10000',G:'01111/10000/10000/10111/10001/10001/01111',H:'10001/10001/10001/11111/10001/10001/10001',I:'11111/00100/00100/00100/00100/00100/11111',J:'00111/00010/00010/00010/10010/10010/01100',K:'10001/10010/10100/11000/10100/10010/10001',L:'10000/10000/10000/10000/10000/10000/11111',M:'10001/11011/10101/10101/10001/10001/10001',N:'10001/11001/10101/10011/10001/10001/10001',O:'01110/10001/10001/10001/10001/10001/01110',P:'11110/10001/10001/11110/10000/10000/10000',Q:'01110/10001/10001/10001/10101/10010/01101',R:'11110/10001/10001/11110/10100/10010/10001',S:'01111/10000/10000/01110/00001/00001/11110',T:'11111/00100/00100/00100/00100/00100/00100',U:'10001/10001/10001/10001/10001/10001/01110',V:'10001/10001/10001/10001/10001/01010/00100',W:'10001/10001/10001/10101/10101/11011/10001',X:'10001/10001/01010/00100/01010/10001/10001',Y:'10001/10001/01010/00100/00100/00100/00100',Z:'11111/00001/00010/00100/01000/10000/11111'};
function lettering(text){const w=text.length*6+5,h=13,data=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let v=x===0||y===0||x===w-1||y===h-1?150:31;const j=x-3,k=y-3;if(j>=0&&k>=0&&k<7&&j%6<5){const glyph=font[text[Math.floor(j/6)]]?.split('/');if(glyph?.[6-k]?.[j%6]==='1')v=255;}const i=(y*w+x)*4;data[i]=data[i+1]=data[i+2]=v;data[i+3]=255;}
 const t=new THREE.DataTexture(data,w,h);t.colorSpace=THREE.SRGBColorSpace;t.magFilter=THREE.NearestFilter;t.minFilter=THREE.LinearFilter;t.needsUpdate=true;return t;}

// Rasterized, DOM-free category pictograms, with an opaque dark circular backplate.
const glyphs={
fire_station:[["M",18,5,21,13,26,10,29,20,25,28,12,28,7,21,10,14,14,17,18,5]],
police:[["M",18,5,29,9,27,22,18,30,9,22,7,9,18,5],["M",18,11,18,23],["M",12,17,24,17]],
doctor:[["M",10,7,10,18,14,22,18,22,22,18,22,7],["M",16,22,16,27,24,29,28,24],["C",28,20,3]],
hospital:[["M",18,8,18,28],["M",8,18,28,18],["M",14,8,22,8,22,14,28,14,28,22,22,22,22,28,14,28,14,22,8,22,8,14,14,14,14,8]],
bank:[["M",6,13,18,6,30,13,6,13],["M",9,15,9,26],["M",18,15,18,26],["M",27,15,27,26],["M",6,28,30,28]],
warehouse:[["M",6,29,6,13,18,7,30,13,30,29,6,29],["M",12,29,12,17,24,17,24,29],["M",12,21,24,21],["M",12,25,24,25]],
industrial:[["M",6,28,6,17,13,12,13,18,20,13,20,18,27,13,30,28,6,28],["M",24,14,24,6,28,6,28,14]],
church:[["M",18,5,18,13],["M",14,9,22,9],["M",8,29,8,21,13,17,13,13,18,10,23,13,23,17,28,21,28,29,8,29],["M",16,29,16,23,20,23,20,29]],
gym:[["M",9,18,27,18],["M",9,11,9,25],["M",13,10,13,26],["M",23,10,23,26],["M",27,11,27,25]],
 supermarket:[['M',7,9,10,9,13,22,25,22,28,12,11,12],['C',15,27,1.8],['C',24,27,1.8]],
 clothing_store:[['M',12,8,7,11,5,17,11,19,13,15,13,27,23,27,23,15,25,19,31,17,29,11,24,8,21,12,15,12,12,8]],
 car_dealer:[['M',7,24,7,16,11,10,24,10,29,16,29,24,7,24],['M',7,17,29,17],['M',10,24,10,27],['M',26,24,26,27],['C',12,20,1],['C',24,20,1]],
 car_repair:[['M',9,27,21,15,19,10,22,7,23,12,27,13,29,9,30,15,26,20,22,20,12,30,9,27]],
 gas_station:[['M',8,28,8,8,21,8,21,28,8,28],['M',10,11,19,11,19,17,10,17,10,11],['M',21,19,24,19,24,25,28,25,28,15,25,12]],
 hardware_store:[['M',11,27,25,13,21,9,17,9,13,13,17,16,8,25,11,27],['M',21,9,25,9,28,12,25,15]],
 hairdresser:[['C',11,24,4],['C',25,24,4],['M',14,21,26,8],['M',22,21,10,8]],
 bar:[['M',8,9,28,9,18,20,18,28],['M',12,28,24,28],['M',11,13,25,13]],
 restaurant:[['M',9,8,9,16,12,19,15,16,15,8],['M',12,8,12,28],['M',25,8,21,15,21,20,25,20,25,28,25,8]]
};
function iconTexture(id){const n=72,a=new Uint8Array(n*n*4),shapes=glyphs[id]??glyphs.supermarket;const dist=(x,y,x0,y0,x1,y1)=>{const dx=x1-x0,dy=y1-y0,t=Math.max(0,Math.min(1,((x-x0)*dx+(y-y0)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(x-x0-t*dx,y-y0-t*dy);};for(let y=0;y<n;y++)for(let x=0;x<n;x++){const u=(x+.5)/2,v=36-(y+.5)/2,r=Math.hypot(u-18,v-18);let d=Infinity;for(const s of shapes){if(s[0]==='C')d=Math.min(d,Math.abs(Math.hypot(u-s[1],v-s[2])-s[3]));else for(let i=3;i<s.length;i+=2)d=Math.min(d,dist(u,v,s[i-2],s[i-1],s[i],s[i+1]));}const i=(y*n+x)*4;const w=Math.max(0,Math.min(1,(1.25-d)*2));const bg=r>16?165:33;const color=Math.round(bg+(255-bg)*w);a[i]=a[i+1]=a[i+2]=color;a[i+3]=Math.round(255*Math.max(0,Math.min(1,(17.5-r)*2)));}const t=new THREE.DataTexture(a,n,n);t.colorSpace=THREE.SRGBColorSpace;t.magFilter=t.minFilter=THREE.LinearFilter;t.needsUpdate=true;return t;}

export function createBusinessAssets(config){const assets={};for(const t of businessTypes){const p=config.profiles['business.'+t.id];if(!p)continue;const sign=lettering(t.sign),icon=iconTexture(t.id);assets[t.id]={sign:new THREE.MeshBasicMaterial({map:sign,color:p.night,side:THREE.FrontSide}),marker:new THREE.SpriteMaterial({map:icon,color:p.night,depthTest:false,depthWrite:false,transparent:true,toneMapped:false}),accent:new THREE.MeshStandardMaterial({color:p.night,roughness:.8}),glass:new THREE.MeshStandardMaterial({color:'#647a80',roughness:.45}),panel:new THREE.MeshStandardMaterial({color:'#454b4b',roughness:.9}),outline:new THREE.LineBasicMaterial({color:p.night,transparent:true,opacity:.65,depthWrite:false}),hover:new THREE.LineBasicMaterial({color:'#a8eddb',depthWrite:false}),textures:[sign,icon]};}return assets;}
export function updateBusinessAssets(assets,config,night){for(const [id,a] of Object.entries(assets)){const p=config.profiles['business.'+id];const c=new THREE.Color(p[night?'night':'day']);a.sign.color.copy(c);if(night)a.sign.color.multiplyScalar(1+(config.theme.businessSignEmission??.22)*(id==='bar'?1:.45));a.marker.color.copy(c);a.accent.color.copy(c);a.outline.color.copy(c);}}
export function disposeBusinessAssets(assets){for(const a of Object.values(assets)){for(const k of ['sign','marker','accent','glass','panel','outline','hover'])a[k].dispose();for(const t of a.textures)t.dispose();}}
export function addBusinessVisual(b,groups,assets){const a=assets[b.type];if(!a)return null;const tag=o=>{o.userData.businessId=b.id;return o;};let signGroup=null;
 if(b.sign){const s=b.sign;signGroup=new THREE.Group();signGroup.position.set(s.position[0],0,s.position[1]);signGroup.rotation.y=Math.atan2(s.normal[0],s.normal[1]);
  const sign=tag(new THREE.Mesh(new THREE.PlaneGeometry(s.width,s.height),a.sign));sign.position.set(0,s.y,.035);signGroup.add(sign);
  const piece=(mat,x,y,z,w,h,d)=>{if(w<=0||h<=0)return;const m=tag(new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat));m.position.set(x,y,z);signGroup.add(m);};
  piece(a.panel,0,s.y,0,s.width+.10,s.height+.10,.06);
  const lower=Math.max(.35,Math.min(1.45,s.y-s.height/2-.2)),height=Math.max(.32,Math.min(1.6,s.y-s.height/2-.30));
  if(s.facade==='garage'){piece(a.panel,0,lower/2,.006,s.width*.84,lower,.05);for(let i=1;i<=3;i++)piece(a.accent,0,lower*i/4,.04,s.width*.83,.035,.02);}
  else if(['glass','store','awning','medical','civic'].includes(s.facade)){for(const x of [-.26,.26])piece(a.glass,x*s.width,lower*.55,.008,s.width*.43,height*.72,.045);if(s.facade==='awning')piece(a.accent,0,s.y-s.height/2-.14,.13,s.width,.09,.28);}
  else if(s.facade==='hospital'){piece(a.accent,0,s.y-s.height/2-.16,.18,s.width,.12,.34);}
  else if(['fire','warehouse','industrial','church'].includes(s.facade)){/* dedicated building facade remains visible */}
  else if(s.facade==='neon'){piece(a.glass,0,lower*.55,.008,s.width*.65,height*.72,.045);}
  else if(s.facade==='fuel')piece(a.accent,0,s.y-s.height/2-.12,.04,s.width,.10,.08);
  groups.businessSigns.add(signGroup);
 }
 const marker=tag(new THREE.Sprite(a.marker));marker.position.set(b.roofPosition[0],b.buildingHeight+1.6,b.roofPosition[1]);marker.scale.set(8,8,1);groups.businessMarkers.add(marker);let outline=null;if(b.roofRings){const v=[];for(const r of b.roofRings)for(let i=1;i<r.length;i++)v.push(r[i-1][0],0,r[i-1][1],r[i][0],0,r[i][1]);const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(v,3));outline=new THREE.LineSegments(geo,a.outline);groups.businessMarkers.add(outline);}return {business:b,marker,signGroup,outline,assets:a};
}
export function applyBusinessLod(entries,groups,theme,span,heightScale){const near=span<(theme.businessSignSpanM??250),far=span<(theme.businessOverviewSpanM??1500);groups.businessSigns.visible=near;groups.businessSigns.scale.y=entries.some(e=>e.terrainBase!==undefined)?1:heightScale;groups.businessMarkers.visible=true;for(const e of entries){e.marker.position.y=(e.terrainBase??0)+e.business.buildingHeight*heightScale+1.6;if(e.outline)e.outline.position.y=(e.terrainBase??0)+e.business.buildingHeight*heightScale+.44;}}
export function visibleBusinesses(entries,theme,span,filter,hover,enabled){const far=span<(theme.businessIconMaxSpanM??20000),near=span<(theme.businessSignSpanM??250);for(const e of entries){const b=e.business,active=enabled&&(!filter||b.type===filter),focused=b.id===hover;e.marker.visible=false;if(e.signGroup)e.signGroup.visible=active&&near;if(e.outline){e.outline.visible=active&&far&&(focused||Boolean(filter)||near);e.outline.material=focused?e.assets.hover:e.assets.outline;}}}
export function pickBusiness(entries,raycaster){let best=null;for(const e of entries){for(const o of [e.signGroup]){if(!o||!o.visible||!o.parent?.visible)continue;for(const hit of raycaster.intersectObject(o,true)){if(!best||hit.distance<best.distance)best={distance:hit.distance,business:e.business};}}}return best??null;}
export function buildingHit(meshes,raycaster){const hit=raycaster.intersectObjects(meshes,false)[0];if(!hit)return null;const vertex=hit.faceIndex*3,range=hit.object.userData.featureRanges?.find(r=>vertex>=r.start&&vertex<r.end);return range?{id:range.id,distance:hit.distance}:null;}
export function shadeBuildings(meshes,matching,filter){for(const mesh of meshes){const c=mesh.geometry.getAttribute('color');if(!c)continue;for(const r of mesh.userData.featureRanges??[]){const shade=!filter||matching.has(r.id)?1:.67;c.array.fill(shade,r.start*3,r.end*3);}c.needsUpdate=true;}}
