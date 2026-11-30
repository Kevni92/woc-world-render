import {queryChunkIndex} from './chunk-index.js';
const intersects=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const expand=(b,m)=>[b[0]-m,b[1]-m,b[2]+m,b[3]+m];
const overlap=(a,b)=>Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
const distance=(b,p)=>Math.hypot(Math.max(b[0]-p[0],0,p[0]-b[2]),Math.max(b[1]-p[1],0,p[1]-b[3]));
export function projectedBounds(corners,heightRange,margin=0){
 const points=[];for(const {origin,direction} of corners){if(Math.abs(direction[1])<1e-6)throw Error('Camera ray parallel to ground');for(const y of heightRange){const t=(y-origin[1])/direction[1];points.push([origin[0]+t*direction[0],origin[2]+t*direction[2]]);}}
 return expand([Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))],margin);
}
export function rankChunks(index,visible,focus,limit=48,forced=[]){
 const force=new Set(forced),outer=expand(visible,index.chunkSizeM),candidates=queryChunkIndex(index,outer);
 for(const c of index.chunks)if(force.has(c.id)&&!candidates.includes(c))candidates.push(c);
 return candidates.sort((a,b)=>Number(force.has(b.id))-Number(force.has(a.id))||Number(intersects(b.featureBounds,visible))-Number(intersects(a.featureBounds,visible))||overlap(b.featureBounds,visible)-overlap(a.featureBounds,visible)||distance(a.featureBounds,focus)-distance(b.featureBounds,focus)||a.id.localeCompare(b.id)).slice(0,limit);
}
const aborted=()=>Object.assign(Error('Aborted'),{name:'AbortError'});
const defaultYield=()=>new Promise(resolve=>setTimeout(resolve,0));
/** Host-controlled streaming. Pipeline slots include terrain acquisition and compile wait.
 * Ready entries may be retained up to maxReady; undesired jobs cannot mount. */
export class ChunkStreamingController {
 constructor({index,load,prepare=async()=>()=>{},mount,unmount,onChange=()=>{},concurrency=4,maxReady=48,yieldFrame=defaultYield,retryMs=750,maxRetries=3,clock=()=>performance.now()}){
  Object.assign(this,{index,load,prepare,mount,unmount,onChange,concurrency,maxReady,yieldFrame,retryMs,maxRetries,clock});this.entries=new Map();this.desired=new Map();this.active=0;this.compileTail=Promise.resolve();this.generation=0;this.closed=false;
 }
 update(visible,focus,{overview=false,forced=[]}={}){
  if(this.closed)return;
  const ranked=overview?[]:rankChunks(this.index,visible,focus,this.maxReady,forced),next=new Map(ranked.map((c,i)=>[c.id,{meta:c,priority:i}]));
  this.desired=next;
  for(const [id,e] of this.entries)if(!next.has(id)){
   if(e.state==='ready'){if(overview)this.evict(id,e);continue;}
   this.entries.delete(id);e.abort?.abort();
  }
  for(const [id,{meta}] of next){const e=this.entries.get(id);if(e)e.used=this.clock();else this.entries.set(id,{meta,state:'queued',tries:0,used:this.clock()});}
  this.trim();this.pump();
 }
 trim(){
  const ready=[...this.entries].filter(([,e])=>e.state==='ready');
  const stale=ready.filter(([id])=>!this.desired.has(id)).sort((a,b)=>a[1].used-b[1].used);
  // Reserve capacity for current desired set; never evict a desired chunk.
  let extra=Math.max(0,stale.length+this.desired.size-this.maxReady);
  while(extra--&&stale.length){const [id,e]=stale.shift();this.evict(id,e);}
 }
 evict(id,e){this.entries.delete(id);try{this.unmount(id);}finally{e.release?.();}this.onChange(id,'idle');}
 current(e){return !this.closed&&this.entries.get(e.meta.id)===e&&this.desired.has(e.meta.id)&&!e.abort?.signal.aborted;}
 setState(e,state){e.state=state;this.onChange(e.meta.id,state);}
 pump(){
  if(this.closed)return;
  for(const [id] of this.desired){if(this.active>=this.concurrency)break;const e=this.entries.get(id);if(!e||e.state!=='queued')continue;this.run(e);}
 }
 async run(e){
  this.active++;e.abort=new AbortController();e.generation=++this.generation;const signal=e.abort.signal;e.tries++;this.setState(e,'fetching');let release;
  try{
   const chunk=await this.load(e.meta,{signal});if(!this.current(e))throw aborted();
   release=await this.prepare(chunk,signal);if(!this.current(e))throw aborted();
   const job=this.compileTail.then(async()=>{await this.yieldFrame();if(!this.current(e))throw aborted();this.setState(e,'compiling');this.mount(chunk);e.release=release;release=null;this.setState(e,'ready');});
   this.compileTail=job.catch(()=>{});await job;
  }catch(error){
   if(this.current(e)){e.error=String(error);this.setState(e,'failed');if(e.tries<this.maxRetries){const delay=this.retryMs*2**(e.tries-1);setTimeout(()=>{if(this.current(e)&&e.state==='failed'){this.setState(e,'queued');this.pump();}},delay);}}
  }finally{release?.();this.active--;this.trim();this.pump();}
 }
 stats(){const states={idle:this.index.chunks.length-this.entries.size,queued:0,fetching:0,compiling:0,ready:0,failed:0};for(const e of this.entries.values())states[e.state]++;return {...states,desired:this.desired.size,active:this.active,settled:[...this.desired.keys()].every(id=>{const e=this.entries.get(id);return e?.state==='ready'||e?.state==='failed'&&e.tries>=this.maxRetries;}),desiredIds:[...this.desired.keys()],readyIds:[...this.entries].filter(([,e])=>e.state==='ready').map(([id])=>id)};}
 dispose(){this.closed=true;this.desired.clear();for(const [id,e] of this.entries){if(e.state==='ready')this.evict(id,e);else e.abort?.abort();}this.entries.clear();}
}

/** Shared, reference-counted tile fetch pool. A tile is removed only after the
 * last pending or mounted chunk releases it. Aborted consumers do not cancel peers. */
export class TerrainTilePool{
 constructor({load,mount,unmount,concurrency=4}){Object.assign(this,{load,mount,unmount,concurrency});this.tiles=new Map();this.queue=[];this.active=0;}
 acquire(ids,signal){
  if(signal?.aborted)return Promise.reject(aborted());
  const records=[...new Set(ids)].map(id=>{let e=this.tiles.get(id);if(!e){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});e={id,refs:0,state:'queued',promise,resolve,reject,abort:new AbortController()};this.tiles.set(id,e);this.queue.push(e);}e.refs++;return e;});
  let released=false;const release=()=>{if(released)return;released=true;signal?.removeEventListener('abort',cancel);for(const e of records){if(--e.refs!==0)continue;this.tiles.delete(e.id);if(e.state==='ready')this.unmount(e.id);else {e.abort.abort();if(e.state==='queued')e.reject(aborted());}}this.pump();};
  let rejectAbort;const cancellation=new Promise((_,reject)=>{rejectAbort=reject;});const cancel=()=>{rejectAbort(aborted());release();};signal?.addEventListener('abort',cancel,{once:true});
  const result=Promise.race([Promise.all(records.map(e=>e.promise)),cancellation]).then(()=>{signal?.removeEventListener('abort',cancel);return release;},err=>{release();throw err;});this.pump();return result;
 }
 pump(){while(this.active<this.concurrency&&this.queue.length){const e=this.queue.shift();if(e.refs===0||this.tiles.get(e.id)!==e)continue;this.active++;e.state='fetching';Promise.resolve().then(()=>this.load(e.id,e.abort.signal)).then(tile=>{if(e.refs===0||this.tiles.get(e.id)!==e)throw aborted();this.mount(tile);e.state='ready';e.resolve();}).catch(error=>{e.state='failed';e.reject(error);}).finally(()=>{this.active--;this.pump();});}}
}
