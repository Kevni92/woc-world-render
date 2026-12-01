// Shared triangulated DEM decimation. Border vertices retain original
// 50 m samples; interior coarse cells use a center fan. CPU, worker and
// rendered mesh must use the identical triangles, not bilinear sampling.
export function coarseCell(data,t,i,j){
 const n=data.cellsPerTile,s=data.stride,c=n/s+1;
 const h=(a,b)=>b===0?t.north[a]:b===n?t.south[a]:a===0?t.west[b]:a===n?t.east[b]:t.grid[b/s*c+a/s];
 const edge=[],add=(a,b)=>edge.push([a,b,h(a,b)]);
 for(let k=0;k<s;k+=j===0?1:s)add(i+k,j);
 for(let k=0;k<s;k+=i+s===n?1:s)add(i+s,j+k);
 for(let k=0;k<s;k+=j+s===n?1:s)add(i+s-k,j+s);
 for(let k=0;k<s;k+=i===0?1:s)add(i,j+s-k);
 const mid=[i+s/2,j+s/2,(h(i,j)+h(i+s,j)+h(i,j+s)+h(i+s,j+s))/4];
 return edge.map((p,k)=>[mid,edge[(k+1)%edge.length],p]);
}
export function coarseHeightSampler(data){
 const tiles=new Map(data.tiles.map(t=>[t.id,t])),n=data.cellsPerTile,s=data.stride,step=data.stepM,size=n*step;
 return (x,z,scale=1)=>{
  const ix=Math.floor(x/size),iz=Math.floor(z/size);let t=tiles.get(`t_${ix}_${iz}`);
  if(!t&&Math.abs(x-ix*size)<1e-7)t=tiles.get(`t_${ix-1}_${iz}`);
  if(!t&&Math.abs(z-iz*size)<1e-7)t=tiles.get(`t_${ix}_${iz-1}`);
  if(!t&&Math.abs(x-ix*size)<1e-7&&Math.abs(z-iz*size)<1e-7)t=tiles.get(`t_${ix-1}_${iz-1}`);
  if(!t)return 0;
  const u=Math.max(0,Math.min(n,x/step-t.ix*n)),v=Math.max(0,Math.min(n,z/step-t.iz*n)),i=Math.min(n-s,Math.floor(u/s)*s),j=Math.min(n-s,Math.floor(v/s)*s);
  for(const [a,b,c] of coarseCell(data,t,i,j)){const d=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);const A=((b[1]-c[1])*(u-c[0])+(c[0]-b[0])*(v-c[1]))/d,B=((c[1]-a[1])*(u-c[0])+(a[0]-c[0])*(v-c[1]))/d,C=1-A-B;if(Math.min(A,B,C)>=-1e-7)return ((A*a[2]+B*b[2]+C*c[2])/10-data.referenceM)*scale;}
  throw Error('Coarse DEM triangle coverage gap');
 };
}
