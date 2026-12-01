export const STREAMING_KEY='woc-world-render.streaming.v1';
export function normalizeStreamingSettings(value={},mobile=false){
 const integer=(n,f,min,max)=>typeof n==='number'&&Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):f;
 return {radius:integer(value?.radius,1,0,5),maxChunks:integer(value?.maxChunks,mobile?48:128,16,256),workers:integer(value?.workers,0,0,16),backgroundWorkers:integer(value?.backgroundWorkers,0,0,16)};
}
// 0 means auto. Speculation cannot exceed the effective geometry pool.
export function streamingParallelism(settings,automatic){const workers=settings.workers||Math.max(1,Math.min(16,automatic)),background=Math.min(workers,settings.backgroundWorkers||workers);return {workers,background,jsonWorkers:Math.min(4,Math.max(1,Math.ceil(workers/2))),terrainConcurrency:Math.max(2,Math.min(8,workers*2)),concurrency:Math.max(2,workers*2),queue:workers*3+4};}
// Visible owners in overview are speculative medium geometry, not rendered
// children. Rank the actual camera footprint before any offscreen ring.
export function overviewPrefetch(plan,expanded,{maxSelected,radius=1,focus,direction,chunkSizeM}){
 const selection=plan.selection.slice(0,maxSelected).map(s=>({...s,quality:'medium',visible:false,zoomTarget:true}));
 const occupied=new Set(selection.map(s=>s.meta.id)),neighbors=radius?expanded.selection.filter(s=>!occupied.has(s.meta.id)).sort((a,b)=>{const rank=({meta})=>{const c=meta.cellBounds,x=(c[0]+c[2])/2-focus[0],z=(c[1]+c[3])/2-focus[1],d=Math.hypot(x,z);return d-(direction?chunkSizeM*.5*(x*direction[0]+z*direction[1])/Math.max(1,d):0);};return rank(a)-rank(b)||a.meta.id.localeCompare(b.meta.id);}).slice(0,Math.max(0,maxSelected-selection.length)).map(s=>({...s,quality:'medium',visible:false})):[];return [...selection,...neighbors];
}
