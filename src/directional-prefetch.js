// The expanded camera plan uses the same feature/cell visibility rules as
// the foreground plan. Speculation only adds bounded requests after foreground.
export function neighborPrefetch(visible,expanded,{maxSelected,maxNeighbors=8,maxDetails=24,focus,direction=null,chunkSizeM=500}){
 const owners=new Set(visible.selection.map(s=>s.meta.id)),visibleCells=new Set(visible.detailCells.map(d=>d.chunkId+':'+d.cellId));
 const rank=({meta})=>{const b=meta.cellBounds,x=(b[0]+b[2])/2-focus[0],z=(b[1]+b[3])/2-focus[1],d=Math.hypot(x,z);return d-(direction?chunkSizeM*.5*(x*direction[0]+z*direction[1])/Math.max(1,d):0);};
 const neighbors=expanded.selection.filter(s=>!owners.has(s.meta.id)).sort((a,b)=>rank(a)-rank(b)||a.meta.id.localeCompare(b.meta.id)).slice(0,Math.max(0,Math.min(maxNeighbors,maxSelected-visible.selection.length))).map(s=>({...s,visible:false}));
 const selected=new Set([...owners,...neighbors.map(s=>s.meta.id)]),order=new Map(neighbors.map((s,i)=>[s.meta.id,i]));
 const details=expanded.detailCells.filter(d=>selected.has(d.chunkId)&&!visibleCells.has(d.chunkId+':'+d.cellId)).sort((a,b)=>(order.get(a.chunkId)??-1)-(order.get(b.chunkId)??-1)||a.distance-b.distance||a.cellId.localeCompare(b.cellId)).slice(0,maxDetails);
 return {selection:[...visible.selection,...neighbors],neighbors,details};
}
export function panDirection(previous,focus,chunkSizeM){
 if(!previous)return {focus:[...focus],direction:null};
 const x=focus[0]-previous.focus[0],z=focus[1]-previous.focus[1],d=Math.hypot(x,z);
 if(d<5)return previous;
 return {focus:[...focus],direction:d>chunkSizeM*2?null:[x/d,z/d]};
}
