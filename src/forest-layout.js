import {bounds,inPolygon,hash,polygons} from './geometry.js';

export const isForest=id=>id.startsWith('area.forest.');
export function forestRandom(seed){
 let x=hash(seed);x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);
 return ((x^(x>>>16))>>>0)/4294967296;
}
export function forestLod(span,theme,previous=-1){
 const limits=[theme.forestDetailSpanM??400,theme.forestCrownSpanM??1500,theme.forestClusterSpanM??4000];
 if(previous<0)return limits.findIndex(v=>span<v)===-1?3:limits.findIndex(v=>span<v);
 let lod=previous;while(lod<3&&span>=limits[lod]*1.08)lod++;while(lod>0&&span<limits[lod-1]*.92)lod--;return lod;
}
// For large OSM rings, bucket crossing edges by z. Ray casting then tests only
// edges crossing the query's horizontal row, not thousands of unrelated vertices.
export function prepareForestPolygon(rings,step=64){
 const prepare=ring=>{
  if(ring.length<64)return q=>inPolygon(q,[ring]);
  const rows=new Map();
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[j],b=ring[i];if(a[1]===b[1])continue;
   for(let z=Math.floor(Math.min(a[1],b[1])/step);z<=Math.floor(Math.max(a[1],b[1])/step);z++){let row=rows.get(z);if(!row)rows.set(z,row=[]);row.push([a,b]);}
  }
  return q=>{let hit=false;for(const [a,b] of rows.get(Math.floor(q[1]/step))??[])if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<(b[0]-a[0])*(q[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;return hit;};
 };
 const outer=prepare(rings[0]),holes=rings.slice(1).map(prepare);return q=>outer(q)&&!holes.some(fn=>fn(q));
}
export function forestCells(owned,size=128){
 const cells=new Map();
 for(const {f,p} of owned)if(isForest(p.id)&&p.treeSpacingM>0){
  for(const rings of polygons(f.geometry)){
   const b=bounds(rings[0]),contains=prepareForestPolygon(rings);
   for(let ix=Math.floor(b[0]/size);ix<Math.ceil(b[2]/size);ix++)for(let iz=Math.floor(b[1]/size);iz<Math.ceil(b[3]/size);iz++){
    const key=ix+':'+iz;
    if(!cells.has(key))cells.set(key,{key,x:ix*size,z:iz*size,size,areas:[]});
    cells.get(key).areas.push({id:f.id,profile:p,rings,b,contains});
   }
  }
 }
 for(const cell of cells.values())cell.areas.sort((a,b)=>a.id.localeCompare(b.id));
 return cells;
}
function candidate(ix,iz,step){
 const seed='forest:'+ix+':'+iz;
 return {seed,q:[(ix+.05+.9*forestRandom(seed+':x'))*step,(iz+.05+.9*forestRandom(seed+':z'))*step]};
}
// World-aligned jittered candidates; independent of render-cell boundaries or zoom.
export function forestTrees(cell,{spacing=7,profiles,allowed=()=>true,lod=0}){
 const result=[],{x,z,size,areas}=cell,step=spacing*(lod===2?4:lod===1?2:1),candidates=new Map();
 const get=(ix,iz)=>{const key=ix+':'+iz;let c=candidates.get(key);if(!c){c=candidate(ix,iz,step);c.priority=forestRandom(c.seed+':priority');candidates.set(key,c);}return c;};
 for(let ix=Math.floor(x/step);ix<Math.ceil((x+size)/step);ix++)for(let iz=Math.floor(z/step);iz<Math.ceil((z+size)/step);iz++){
  const {seed,q,priority}=get(ix,iz);
  if(q[0]<x||q[0]>=x+size||q[1]<z||q[1]>=z+size)continue;
  const area=areas.find(a=>q[0]>=a.b[0]&&q[0]<=a.b[2]&&q[1]>=a.b[1]&&q[1]<=a.b[3]&&a.contains(q));
  if(!area)continue;
  const patch=forestRandom('patch:'+Math.floor(q[0]/55)+':'+Math.floor(q[1]/55));
  if(forestRandom(seed+':density')>.76+.23*patch)continue;
  // Resolve close pairs using a stable priority, including candidates across cell edges.
  let close=false;
  for(let dx=-1;dx<=1&&!close;dx++)for(let dz=-1;dz<=1;dz++)if(dx||dz){
   const other=get(ix+dx,iz+dz);
   const dxm=q[0]-other.q[0],dzm=q[1]-other.q[1];if(dxm*dxm+dzm*dzm<(step*.42)**2&&other.priority<priority){close=true;break;}
  }
  if(close)continue;
  const id=area.profile.treeProfile==='mixed'?(forestRandom(seed+':species')<.57?'tree.broadleaf':'tree.conifer'):area.profile.treeProfile;
  const p=profiles[id];if(!p)continue;
  const height=p.heightM*(.63+forestRandom(seed+':height')*.96)*(.87+patch*.26);
  const radius=height*(p.shape==='conifer'?.22:.35)*(.85+forestRandom(seed+':width')*.32)*(lod===2?3.2:lod===1?1.8:1);
  // Larger representative crowns must not cover mapped paths or clearings.
  if(!allowed(q,radius,area.id))continue;
  result.push({q,id,seed,height,radius,aspect:.82+forestRandom(seed+':aspect')*.36,angle:forestRandom(seed+':yaw')*Math.PI*2,tint:.76+forestRandom(seed+':tint')*.34});
 }
 return result;
}
