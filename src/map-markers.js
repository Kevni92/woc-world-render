import * as THREE from 'three';
const digits=['111/101/101/101/111','010/110/010/010/111','111/001/111/100/111','111/001/111/001/111','101/101/111/001/001','111/100/111/001/111','111/100/111/101/111','111/001/010/010/010','111/101/111/101/111','111/101/111/001/111'];
const plus='000/010/111/010/000';
export const markerOrder=1000;
// Greedy screen-space packing. Each visible candidate belongs to exactly one cluster.
// Stable representatives, no world/chunk boundary dependency, no category data loss.
export function clusterMarkers(candidates,gap=52){const out=[],grid=new Map(),key=(x,y)=>x+':'+y;
 for(const item of [...candidates].sort((a,b)=>b.priority-a.priority||a.key.localeCompare(b.key))){
  const x=Math.floor(item.x/gap),y=Math.floor(item.y/gap);let best=null,d=gap;
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(const c of grid.get(key(x+i,y+j))??[]){const n=Math.hypot(item.x-c.rep.x,item.y-c.rep.y);if(n<d){best=c;d=n;}}
  if(best){best.members.push(item);continue;}
  const c={rep:item,members:[item]};out.push(c);const k=key(x,y);(grid.get(k)??grid.set(k,[]).get(k)).push(c);
 }return out;}
export function markerPixels(span,filtered=false){return Math.round(Math.max(28,Math.min(42,28+Math.log2(Math.max(1,span/250))*2.5))+(filtered?2:0));}
export function createMarkerCache(limit=128){const cache=new Map();cache.limit=limit;return cache;}
function countTexture(count,base){const n=96,data=new Uint8Array(n*n*4),str=count>999?'999+':String(count),mixed=!base,src=base?.image,scale=str.length>2?3:4;const textW=(str.length*4-1)*scale;const bx=mixed?48:65,by=mixed?48:69,bw=mixed?40:Math.max(20,textW/2+5),bh=mixed?40:15;
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=(y*n+x)*4;
  if(src?.data&&x<80&&y<80){const sx=Math.min(src.width-1,Math.floor(x/80*src.width)),sy=Math.min(src.height-1,Math.floor(y/80*src.height)),j=(sy*src.width+sx)*4;data.set(src.data.subarray(j,j+4),i);}
  const dx=(x-bx)/bw,dy=(y-by)/bh,r=mixed?Math.hypot(dx,dy):Math.max(Math.abs(dx),Math.abs(dy));
  if(r<=1){const c=r>.88?192:27;data[i]=c;data[i+1]=r>.88?219:44;data[i+2]=r>.88?210:47;data[i+3]=255;}
  const u=Math.floor((x-(bx-textW/2))/scale),v=Math.floor(((by+2.5*scale)-y)/scale);if(u>=0&&v>=0&&v<5&&u%4<3){const ch=str[Math.floor(u/4)],g=ch==='+'?plus:digits[Number(ch)];if(g?.split('/')[v]?.[u%4]==='1'){data[i]=data[i+1]=data[i+2]=245;data[i+3]=255;}}
 }const t=new THREE.DataTexture(data,n,n);t.colorSpace=THREE.SRGBColorSpace;t.magFilter=t.minFilter=THREE.LinearFilter;t.needsUpdate=true;return t;}
function clusterMaterial(cache,cluster){const rep=cluster.rep,homogeneous=cluster.members.every(m=>m.category===rep.category),n=cluster.members.length,k=(homogeneous?rep.category:'mixed')+':'+Math.min(1000,n);let mat=cache.get(k);if(!mat){mat=new THREE.SpriteMaterial({map:countTexture(n,homogeneous?rep.material.map:null),transparent:true,depthTest:false,depthWrite:false,toneMapped:false});}else cache.delete(k);cache.set(k,mat);return mat;}
export function disposeMarkerCache(cache){for(const m of cache.values()){m.map.dispose();m.dispose();}cache.clear();}
const tmp=new THREE.Vector3();
export function layoutMapMarkers({entries,span,height,width,camera,filtered,cache}){
 const px=markerPixels(span,filtered),candidates=[];
 for(const e of entries){e.sprite.visible=false;e.sprite.material=e.material;if(!e.eligible)continue;
  const p=e.sprite.position;let x=p.x/span*height,y=p.z/span*height;
  if(camera){tmp.copy(p).project(camera);x=(tmp.x+1)*width/2;y=(1-tmp.y)*height/2;if(tmp.z< -1||tmp.z>1||x< -60||x>width+60||y< -60||y>height+60)continue;}
  candidates.push({...e,x,y});
 }
 const clusters=clusterMarkers(candidates,px+17),referenced=new Set();
 for(const c of clusters){const e=c.rep,s=e.sprite,side=span/Math.max(1,height)*(c.members.length>1?px+12:px);s.scale.set(side,side,1);s.visible=true;s.renderOrder=markerOrder;s.material=c.members.length>1?clusterMaterial(cache,c):e.material;if(c.members.length>1)referenced.add(s.material);}
 // All active and inactive sprites were reset above. Only evict materials
 // that are not referenced by any current cluster; LRU order is insertion order.
 for(const [key,material] of cache){if(cache.size<=(cache.limit??128))break;if(referenced.has(material))continue;material.map.dispose();material.dispose();cache.delete(key);}
 return clusters;
}
export function markerInfo(c){const members=c.members.map(m=>m.info),position=c.rep.info.position;return {count:members.length,position:[...position],members:structuredClone(members)};}
export function pickMapMarker(clusters,raycaster){for(const c of clusters){if(!c.rep.sprite.visible||!c.rep.sprite.parent?.visible)continue;if(raycaster.intersectObject(c.rep.sprite,false).length)return markerInfo(c);}return null;}
