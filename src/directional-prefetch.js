// Speculative raw JSON only: no parsing, terrain preparation, geometry jobs,
// scene ownership or persistent-cache writes until a foreground request uses it.
export class DirectionalPrefetch {
 constructor({maxBytes=8*1024*1024,maxEntries=4,clock=()=>performance.now(),fetchRaw}){
  Object.assign(this,{maxBytes,maxEntries,clock,fetchRaw});this.entries=new Map();this.attempts=new Map();this.pending=null;this.last=null;this.direction=null;this.closed=false;this.bytes=0;this.metrics={started:0,completed:0,hits:0,cancelled:0,failed:0,evicted:0,downloadBytes:0,hitBytes:0};
 }
 observe(focus,span,chunkSize){
  const t=this.clock(),prev=this.last;
  if(!prev){this.last={focus:[...focus],span,t};return;}
  const dx=focus[0]-prev.focus[0],dz=focus[1]-prev.focus[1],d=Math.hypot(dx,dz);
  if(d>chunkSize||Math.abs(span-prev.span)>Math.max(20,prev.span*.2)){this.direction=null;this.last={focus:[...focus],span,t};this.cancel();return;}
  if(d>=5){this.direction={x:dx/d,z:dz/d,t};this.last={focus:[...focus],span,t};}
  if(this.direction&&t-this.direction.t>4000)this.direction=null;
 }
 candidates(index,focus,span,excluded){
  if(!this.direction||this.clock()-this.direction.t>4000)return [];
  const {x,z}=this.direction,size=index.chunkSizeM,look=Math.min(size,Math.max(span*.75,size*.4)),px=focus[0]+x*look,pz=focus[1]+z*look;
  return index.chunks.filter(m=>!excluded.has(m.id)&&!this.entries.has(m.id)&&this.clock()-(this.attempts.get(m.id)??-Infinity)>=15000&&m.sizeBytes>0&&m.sizeBytes<=this.maxBytes).map(m=>{
   const b=m.cellBounds,cx=(b[0]+b[2])/2-focus[0],cz=(b[1]+b[3])/2-focus[1],ahead=cx*x+cz*z,lateral=Math.abs(cx*z-cz*x);
   const distance=Math.hypot(Math.max(b[0]-px,0,px-b[2]),Math.max(b[1]-pz,0,pz-b[3]));
   return {m,ahead,lateral,distance};
  }).filter(c=>c.ahead>0&&c.ahead<=size*1.6&&c.lateral<=size*.85&&c.distance<=size*.4).sort((a,b)=>a.distance-b.distance||a.lateral-b.lateral||a.ahead-b.ahead||a.m.id.localeCompare(b.m.id)).map(c=>c.m);
 }
 start(meta,{availableBytes=this.maxBytes}={}){
  if(this.closed||this.pending||this.entries.has(meta.id)||!Number.isFinite(meta.sizeBytes)||meta.sizeBytes<=0)return false;
  const cap=Math.min(this.maxBytes,availableBytes);if(meta.sizeBytes>cap)return false;
  while(this.entries.size>=this.maxEntries||this.bytes+meta.sizeBytes>cap){const oldest=this.entries.keys().next().value;if(oldest===undefined)return false;this.drop(oldest);}
  const job={id:meta.id,controller:new AbortController(),reserved:meta.sizeBytes};this.pending=job;this.metrics.started++;this.attempts.delete(meta.id);this.attempts.set(meta.id,this.clock());while(this.attempts.size>64)this.attempts.delete(this.attempts.keys().next().value);
  Promise.resolve().then(()=>this.fetchRaw(meta,job.controller.signal,Math.min(cap-this.bytes,meta.sizeBytes))).then(raw=>{
   if(this.closed||this.pending!==job||job.controller.signal.aborted)return;
   if(!(raw instanceof ArrayBuffer)||!raw.byteLength||raw.byteLength>job.reserved||this.bytes+raw.byteLength>cap){this.metrics.failed++;return;}
   this.entries.set(meta.id,raw);this.bytes+=raw.byteLength;this.metrics.completed++;this.metrics.downloadBytes+=raw.byteLength;
  }).catch(()=>{if(!job.controller.signal.aborted)this.metrics.failed++;}).finally(()=>{if(this.pending===job)this.pending=null;});
  return true;
 }
 drop(id){const raw=this.entries.get(id);if(!raw)return false;this.entries.delete(id);this.bytes-=raw.byteLength;this.metrics.evicted++;return true;}
 take(id){this.cancel();const raw=this.entries.get(id);if(!raw)return null;this.entries.delete(id);this.bytes-=raw.byteLength;this.metrics.hits++;this.metrics.hitBytes+=raw.byteLength;return raw;}
 cancel(){const p=this.pending;if(!p)return;this.pending=null;p.controller.abort();this.metrics.cancelled++;}
 trim(maxBytes){this.cancel();while(this.bytes>maxBytes&&this.entries.size)this.drop(this.entries.keys().next().value);}
 stats(){return {...this.metrics,bytes:this.bytes,reservedBytes:this.pending?.reserved??0,residentIds:[...this.entries.keys()],activeId:this.pending?.id??null};}
 dispose(){this.closed=true;this.cancel();this.entries.clear();this.attempts.clear();this.bytes=0;}
}
