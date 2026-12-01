import {QUALITIES} from './geometry-lod.js';
import {satisfiesQuality} from './viewport-priority.js';
const expand=(b,m)=>[b[0]-m,b[1]-m,b[2]+m,b[3]+m];
const distance=(b,p)=>Math.hypot(Math.max(b[0]-p[0],0,p[0]-b[2]),Math.max(b[1]-p[1],0,p[1]-b[3]));
export function projectedBounds(corners,heightRange,margin=0){
 const points=[];for(const {origin,direction} of corners){if(Math.abs(direction[1])<1e-6)throw Error('Camera ray parallel to ground');for(const y of heightRange){const t=(y-origin[1])/direction[1];points.push([origin[0]+t*direction[0],origin[2]+t*direction[2]]);}}
 return expand([Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))],margin);
}
const aborted=()=>Object.assign(Error('Aborted'),{name:'AbortError'});
/** Host-controlled streaming. Pipeline slots include terrain acquisition and compile wait.
 * Ready entries may be retained up to maxReady; undesired jobs cannot mount. */
export class ChunkStreamingController {
 constructor({index,load,prepare=async()=>()=>{},unmount,compile,prepareMount,mountQueue,onChange=()=>{},concurrency=4,maxReady=48,maxSelected=maxReady,deferFullUpgrade=()=>false,allowBackground=()=>true,maxBackgroundActive=1,maxCpuBytes=Infinity,maxGpuBytes=Infinity,maxPendingBytes=Infinity,cost=()=>({cpu:0,gpu:0}),sharedCost=()=>({cpu:0,gpu:0}),hysteresisM=150,hysteresisMs=1200,retryMs=750,maxRetries=3,clock=()=>performance.now()}){
  if(typeof compile!=='function'||typeof prepareMount!=='function'||typeof mountQueue?.enqueue!=='function')throw Error('Staged worker pipeline required');
  Object.assign(this,{index,load,prepare,unmount,compile,prepareMount,mountQueue,onChange,concurrency,maxReady,maxSelected,deferFullUpgrade,allowBackground,maxBackgroundActive,maxCpuBytes,maxGpuBytes,maxPendingBytes,cost,sharedCost,hysteresisM,hysteresisMs,retryMs,maxRetries,clock});this.entries=new Map();this.desired=new Map();this.active=0;this.generation=0;this.closed=false;this.paused=false;this.evictions=0;this.pendingBytes=0;this.waiters=[];this.focus=null;this.deferredFocus=null;this.forced=new Set();
 }
 update(visible,focus,{overview=false,forced=[],quality='full',selection,maxReady=this.maxReady,maxSelected=this.maxSelected}={}){
  if(this.closed)return;if(!QUALITIES.includes(quality)||!Array.isArray(selection)||overview&&selection.some(s=>s.visible||s.quality!=='medium')||!Number.isInteger(maxReady)||!Number.isInteger(maxSelected)||maxSelected<1||maxReady<maxSelected||selection.length>maxSelected)throw Error('Invalid viewport selection');this.maxReady=maxReady;this.maxSelected=maxSelected;
  const changed=!this.deferredFocus||Math.hypot(focus[0]-this.deferredFocus[0],focus[1]-this.deferredFocus[1])>=this.hysteresisM||this.lastVisible&&Math.max(...visible.map((v,i)=>Math.abs(v-this.lastVisible[i])))>=this.hysteresisM;
  if(changed){this.deferredFocus=[...focus];this.lastVisible=[...visible];}this.focus=[...focus];this.visible=visible;this.forced=new Set(forced);
  this.overview=overview;this.requestedQuality=quality;const next=new Map(selection.map((item,i)=>[item.meta.id,{...item,priority:i}]));
  const previous=this.desired;for(const [id,item] of next){const e=this.entries.get(id);if(item.visible&&previous.get(id)?.visible===false&&e?.residentQuality){this.prefetchBodyHits=(this.prefetchBodyHits??0)+Number(satisfiesQuality(e.residentQuality,'medium'));this.prefetchHits=(this.prefetchHits??0)+Number(this.satisfied(e,item.quality));}}this.desired=next;
  for(const [id,e] of this.entries)if(!next.has(id)){
   if(e.residentQuality){clearTimeout(e.retryTimer);e.abort?.abort();e.state='ready';continue;}
   this.entries.delete(id);clearTimeout(e.retryTimer);e.abort?.abort();
  }
  for(const [id,{meta,quality:target,visible:isVisible}] of next){const e=this.entries.get(id);if(e){e.used=this.clock();if(e.targetQuality!==target){e.targetQuality=target;e.tries=0;clearTimeout(e.retryTimer);if(e.running&&e.jobQuality!==target&&e.jobQuality!=='coarse'&&(!isVisible||!satisfiesQuality(target,e.jobQuality)))e.abort?.abort();if(!e.running)e.state=this.satisfied(e,target)?'ready':'queued';}if(e.state==='deferred'&&(changed||isVisible&&previous.get(id)?.visible===false||this.forced.has(id)&&!e.forced)){e.state='queued';e.tries=0;}if(!e.running&&e.state==='ready'&&!this.satisfied(e,target))e.state='queued';e.forced=this.forced.has(id);}else this.entries.set(id,{meta,state:'queued',targetQuality:target,tries:0,used:this.clock(),forced:this.forced.has(id)});}
  this.trim();this.enforceBudget();this.pump();
 }
 satisfied(e,target=e.targetQuality){return satisfiesQuality(e.residentQuality,target);}
 totals(){const total=this.closed?{cpu:0,gpu:0}:{...this.sharedCost()};for(const [id,e] of this.entries)if(e.residentQuality){const c=this.cost(id);total.cpu+=c.cpu+(e.meta.sizeBytes??0)*2;total.gpu+=c.gpu;}total.cpu+=this.pendingBytes;return total;}
 overBudget(extraCpu=0){const t=this.totals();return t.cpu+extraCpu>this.maxCpuBytes||t.gpu>this.maxGpuBytes;}
 enforceBudget(extraCpu=0){
  if(!this.overBudget(extraCpu))return;
  const candidates=[...this.entries].filter(([,e])=>e.residentQuality).sort(([a,x],[b,y])=>{
   const priority=id=>this.forced.has(id)?3:this.desired.has(id)?(this.desired.get(id).visible?2:1):0;
   return priority(a)-priority(b)||Number(this.clock()-x.used<this.hysteresisMs)-Number(this.clock()-y.used<this.hysteresisMs)||distance(y.meta.featureBounds,this.focus??[0,0])-distance(x.meta.featureBounds,this.focus??[0,0])||x.used-y.used;
  });
  for(const [id,e] of candidates){if(!this.overBudget(extraCpu))break;if(extraCpu&&this.desired.get(id)?.visible)continue;const keep=this.desired.has(id);this.evict(id,e);if(keep){this.entries.set(id,{meta:e.meta,state:'deferred',targetQuality:e.targetQuality,tries:e.tries,used:this.clock(),forced:this.forced.has(id)});this.onChange(id,'deferred');}}
 }
 trim(){
  const ready=[...this.entries].filter(([,e])=>e.residentQuality);
  const stale=ready.filter(([id])=>!this.desired.has(id)).sort((a,b)=>Number(this.clock()-a[1].used<this.hysteresisMs)-Number(this.clock()-b[1].used<this.hysteresisMs)||distance(b[1].meta.featureBounds,this.focus??[0,0])-distance(a[1].meta.featureBounds,this.focus??[0,0])||a[1].used-b[1].used);
  // Reserve capacity for current desired set; never evict a desired chunk.
  let extra=Math.max(0,stale.length+this.desired.size-this.maxReady);
  while(extra--&&stale.length){const [id,e]=stale.shift();this.evict(id,e);}
 }
 evict(id,e){this.evictions++;this.entries.delete(id);clearTimeout(e.retryTimer);e.abort?.abort();try{this.unmount(id);}finally{e.release?.();}this.onChange(id,'idle');}
 current(e){return !this.closed&&this.entries.get(e.meta.id)===e&&this.desired.has(e.meta.id)&&!e.abort?.signal.aborted;}
 setState(e,state){e.state=state;this.onChange(e.meta.id,state);}
 setParallelism(concurrency,maxBackgroundActive){if(!Number.isInteger(concurrency)||concurrency<1||!Number.isInteger(maxBackgroundActive)||maxBackgroundActive<1||maxBackgroundActive>concurrency)throw Error('Invalid streaming parallelism');this.concurrency=concurrency;this.maxBackgroundActive=maxBackgroundActive;}
 preemptBackground(){const foregroundQueued=[...this.desired].filter(([id,item])=>item.visible&&this.entries.get(id)?.state==='queued'&&!this.entries.get(id)?.running).length;if(!foregroundQueued)return;let needed=Math.min(foregroundQueued,Math.max(0,this.active+foregroundQueued-this.concurrency-[...this.entries.values()].filter(e=>e.running&&e.abort?.signal.aborted).length));const candidates=[...this.entries].filter(([id,e])=>e.running&&!e.abort?.signal.aborted&&this.desired.get(id)?.visible===false&&e.state!=='ready').sort(([a],[b])=>(this.desired.get(b)?.priority??0)-(this.desired.get(a)?.priority??0));for(const [,e] of candidates){if(needed--<=0)break;e.abort.abort();this.preemptions=(this.preemptions??0)+1;}}
 foregroundPending(){return [...this.desired].some(([id,item])=>{if(!item.visible)return false;const e=this.entries.get(id);return !e||e.running||e.state==='queued'||e.state==='failed'&&e.tries<this.maxRetries;});}
 backgroundActive(){return [...this.entries].filter(([id,e])=>e.running&&this.desired.get(id)?.visible===false).length;}
 pump(){
  if(this.closed||this.paused)return;
  this.preemptBackground();const ordered=[...this.desired].sort(([a,x],[b,y])=>Number(y.visible)-Number(x.visible)||Number(!!y.zoomTarget)-Number(!!x.zoomTarget)||(!x.visible&&!y.visible?Number(!!this.entries.get(a)?.residentQuality)-Number(!!this.entries.get(b)?.residentQuality):0)||x.priority-y.priority);
  for(const [id,item] of ordered){if(this.active>=this.concurrency)break;const e=this.entries.get(id);if(!e||e.running||e.state!=='queued')continue;if(!item.visible&&(this.foregroundPending()||!this.allowBackground()||this.backgroundActive()>=this.maxBackgroundActive))continue;if(e.targetQuality==='full'&&e.residentQuality&&e.residentQuality!=='full'&&this.deferFullUpgrade(e))continue;const bytes=(e.meta.sizeBytes??0)*2;if(bytes>this.maxPendingBytes){this.setState(e,'deferred');continue;}if(this.pendingBytes+bytes>this.maxPendingBytes)break;if(!item.visible&&(this.totals().cpu+bytes>this.maxCpuBytes*.85||this.totals().gpu>this.maxGpuBytes*.85)){this.setState(e,'deferred');continue;}this.enforceBudget(bytes);if(this.entries.get(id)!==e)continue;if(this.overBudget(bytes)){if(this.active)break;this.setState(e,'deferred');continue;}this.run(e);}
 }
 async run(e){
  e.running=true;e.jobQuality=!e.residentQuality&&e.targetQuality==='full'?'medium':e.targetQuality;const quality=e.jobQuality;this.active++;this.peakActive=Math.max(this.peakActive??0,this.active);this.peakBackgroundActive=Math.max(this.peakBackgroundActive??0,this.backgroundActive());const bytes=(e.meta.sizeBytes??0)*2;this.pendingBytes+=bytes;e.abort=new AbortController();e.generation=++this.generation;const signal=e.abort.signal;e.tries++;const started=this.clock(),visibleAtStart=this.desired.get(e.meta.id)?.visible!==false;this.setState(e,'fetching');let release,fetchMs=0,prepareMs=0,compileMs=0;
  try{
   const chunk=e.source??await this.load(e.meta,{signal,priority:()=>{const item=this.desired.get(e.meta.id);return item?item.priority+(item.visible?0:1000):Infinity;}});fetchMs=this.clock()-started;if(!this.current(e))throw aborted();
   const prepStart=this.clock();release=await this.prepare(chunk,signal);prepareMs=this.clock()-prepStart;if(!this.current(e))throw aborted();this.setState(e,'prepared');
   const priority=()=>{const item=this.desired.get(e.meta.id);return item?item.priority+(item.visible?0:1000):Infinity;};
   const ready=()=>{const oldRelease=e.release;e.release=release;release=null;e.source=chunk;e.residentQuality=quality;oldRelease?.();e.tries=0;this.setState(e,'ready');};
   this.setState(e,'compiling');const compileStart=this.clock(),result=await this.compile(chunk,{signal,priority,generation:e.generation,quality});compileMs=this.clock()-compileStart;if(!this.current(e))throw aborted();
   const stage=await this.prepareMount(chunk,result,{signal,priority,quality});try{if(!this.current(e))throw aborted();this.setState(e,'mounting');await this.mountQueue.enqueue(()=>{if(!this.current(e))throw aborted();stage.commit();ready();},{signal,priority});}finally{stage.dispose();}
  }catch(error){
   if(this.current(e)){e.error=String(error?.stack??error);this.setState(e,'failed');if(e.tries<this.maxRetries){const delay=this.retryMs*2**(e.tries-1);e.retryTimer=setTimeout(()=>{if(this.current(e)&&e.state==='failed'){this.setState(e,'queued');this.pump();}},delay);}}
  }finally{release?.();e.running=false;if(this.entries.get(e.meta.id)===e){if(signal.aborted||e.state==='ready'){if(this.desired.has(e.meta.id)&&!this.satisfied(e))e.state='queued';else e.state=e.residentQuality?'ready':'queued';}}(this.jobHistory??=[]).push({id:e.meta.id,quality,visibleAtStart,visibleAtEnd:this.desired.get(e.meta.id)?.visible??false,fetchMs,prepareMs,compileWaitMs:compileMs,totalMs:this.clock()-started,cancelled:signal.aborted,mounted:e.residentQuality===quality&&!signal.aborted});if(this.jobHistory.length>512)this.jobHistory.shift();this.active--;this.pendingBytes-=bytes;this.trim();this.enforceBudget();this.pump();if(!this.active)for(const done of this.waiters.splice(0))done();}
 }
 stats(){const states={idle:this.index.chunks.length-this.entries.size,queued:0,fetching:0,prepared:0,compiling:0,mounting:0,ready:0,failed:0,deferred:0};for(const e of this.entries.values())states[e.state]++;const total=this.totals();return {...states,prefetchHits:this.prefetchHits??0,prefetchBodyHits:this.prefetchBodyHits??0,backgroundActive:this.backgroundActive(),peakBackgroundActive:this.peakBackgroundActive??0,peakActive:this.peakActive??0,backgroundLimit:this.maxBackgroundActive,concurrency:this.concurrency,preemptions:this.preemptions??0,maxReady:this.maxReady,maxSelected:this.maxSelected,zoomPrefetchDesired:[...this.desired.values()].filter(x=>x.zoomTarget).length,zoomPrefetchReady:[...this.desired].filter(([id,x])=>x.zoomTarget&&this.satisfied(this.entries.get(id)??{},x.quality)).length,backgroundDesired:[...this.desired.values()].filter(x=>!x.visible).length,backgroundReady:[...this.desired].filter(([id,x])=>!x.visible&&this.satisfied(this.entries.get(id)??{},x.quality)).length,visibleDeferred:[...this.desired].filter(([id,x])=>x.visible&&this.entries.get(id)?.state==='deferred').length,visibleDesired:[...this.desired.values()].filter(x=>x.visible).length,visibleFullDesired:[...this.desired.values()].filter(x=>x.visible&&x.quality==='full').length,backgroundFullDesired:[...this.desired.values()].filter(x=>!x.visible&&x.quality==='full').length,errors:[...this.entries.values()].filter(e=>e.state==='failed').map(e=>({id:e.meta.id,quality:e.jobQuality,attempts:e.tries,error:e.error})),resident:[...this.entries.values()].filter(e=>e.residentQuality).length,qualities:Object.fromEntries(QUALITIES.map(q=>[q,[...this.entries.values()].filter(e=>e.residentQuality===q).length])),desired:this.desired.size,active:this.active,evictions:this.evictions,pendingBytes:this.pendingBytes,estimatedCpuBytes:total.cpu,estimatedGpuBytes:total.gpu,maxCpuBytes:Number.isFinite(this.maxCpuBytes)?this.maxCpuBytes:null,maxGpuBytes:Number.isFinite(this.maxGpuBytes)?this.maxGpuBytes:null,overBudget:this.overBudget(),settled:[...this.desired.keys()].every(id=>{const e=this.entries.get(id);return e?.state==='ready'||e?.state==='deferred'||e?.state==='failed'&&e.tries>=this.maxRetries;}),desiredIds:[...this.desired.keys()],readyIds:[...this.entries].filter(([,e])=>e.residentQuality).map(([id])=>id)};}
 pause(){if(this.closed)return;this.paused=true;for(const [id,e] of this.entries)if(!['ready','deferred'].includes(e.state)){clearTimeout(e.retryTimer);if(e.residentQuality)e.state='ready';else this.entries.delete(id);e.abort?.abort();}}
 resume(){if(this.closed)return;this.paused=false;for(const [id,{meta,quality:targetQuality}] of this.desired){const e=this.entries.get(id);if(!e)this.entries.set(id,{meta,state:'queued',targetQuality:targetQuality??this.requestedQuality??'full',tries:0,used:this.clock()});else if(e.residentQuality&&!this.satisfied(e))e.state='queued';}this.pump();}
 drain(){return this.active?new Promise(resolve=>this.waiters.push(resolve)):Promise.resolve();}
 dispose(){this.closed=true;this.desired.clear();for(const [id,e] of this.entries){clearTimeout(e.retryTimer);if(e.residentQuality)this.evict(id,e);else e.abort?.abort();}this.entries.clear();return this.drain();}
}

/** Shared, reference-counted tile fetch pool. A tile is removed only after the
 * last pending or mounted chunk releases it. Aborted consumers do not cancel peers. */
export class TerrainTilePool{
 constructor({load,mount,unmount,concurrency=4}){Object.assign(this,{load,mount,unmount,concurrency});this.tiles=new Map();this.queue=[];this.active=0;this.waiters=[];}
 drain(){return this.active?new Promise(resolve=>this.waiters.push(resolve)):Promise.resolve();}
 acquire(ids,signal){
  if(signal?.aborted)return Promise.reject(aborted());
  const records=[...new Set(ids)].map(id=>{let e=this.tiles.get(id);if(!e){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});e={id,refs:0,state:'queued',promise,resolve,reject,abort:new AbortController()};this.tiles.set(id,e);this.queue.push(e);}e.refs++;return e;});
  let released=false;const release=()=>{if(released)return;released=true;signal?.removeEventListener('abort',cancel);for(const e of records){if(--e.refs!==0)continue;this.tiles.delete(e.id);if(e.state==='ready')this.unmount(e.id);else {e.abort.abort();if(e.state==='queued')e.reject(aborted());}}this.pump();};
  let rejectAbort;const cancellation=new Promise((_,reject)=>{rejectAbort=reject;});const cancel=()=>{rejectAbort(aborted());release();};signal?.addEventListener('abort',cancel,{once:true});
  const result=Promise.race([Promise.all(records.map(e=>e.promise)),cancellation]).then(()=>{signal?.removeEventListener('abort',cancel);return release;},err=>{release();throw err;});this.pump();return result;
 }
 pump(){while(this.active<this.concurrency&&this.queue.length){const e=this.queue.shift();if(e.refs===0||this.tiles.get(e.id)!==e)continue;this.active++;e.state='fetching';Promise.resolve().then(()=>this.load(e.id,e.abort.signal)).then(tile=>{if(e.refs===0||this.tiles.get(e.id)!==e)throw aborted();this.mount(tile);e.state='ready';e.resolve();}).catch(error=>{e.state='failed';e.reject(error);}).finally(()=>{this.active--;this.pump();if(!this.active)for(const done of this.waiters.splice(0))done();});}}
}
