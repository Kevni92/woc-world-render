// Long-lived module workers; no shared buffers or browser isolation required.
const abortError=()=>Object.assign(Error('Chunk job cancelled'),{name:'AbortError'});
export function workerCount({mobile=false,hardwareConcurrency=4,deviceMemory}={}){
 const reserve=Math.max(1,Math.floor((hardwareConcurrency||4)/3));
 return Math.max(1,Math.min(mobile?2:4,deviceMemory&&deviceMemory<=2?1:Infinity,Math.max(1,(hardwareConcurrency||4)-reserve)));
}
export class ChunkWorkerPool{
 constructor({createWorker=()=>new Worker(new URL('./chunk-worker.bundle.js',import.meta.url),{type:'module'}),size=2,init={},timeoutMs=90000,maxQueue=8,maxRetries=1}={}){
  Object.assign(this,{createWorker,size,init,timeoutMs,maxQueue,maxRetries});this.limit=size;this.queue=[];this.slots=new Set();this.jobs=new Map();this.next=0;this.closed=false;this.metrics={submitted:0,completed:0,cancelled:0,failed:0,retries:0,peakActive:0,peakQueued:0,ramHits:0,indexedDbHits:0,cacheMisses:0,contextUploads:0,contextReuses:0,compactResults:0};
 }
 resize(size,{maxQueue=this.maxQueue,limit=size}={}){if(!Number.isInteger(size)||size<1||!Number.isInteger(maxQueue)||maxQueue<size)throw Error('Invalid worker pool capacity');this.size=size;this.maxQueue=maxQueue;this.setLimit(limit);}
 setLimit(n){this.limit=Math.max(1,Math.min(this.size,Math.floor(n)||1));this.pump();}
 submit(input,{signal,priority=()=>0}={}){
  if(this.closed||signal?.aborted)return Promise.reject(abortError());
  if(this.jobs.size>=this.maxQueue)return Promise.reject(Error('Chunk worker queue full'));
  return new Promise((resolve,reject)=>{
   const j={id:++this.next,input,signal,priority,resolve,reject,attempt:0,slot:null};j.cancel=()=>this.cancel(j);this.jobs.set(j.id,j);signal?.addEventListener('abort',j.cancel,{once:true});this.queue.push(j);this.metrics.submitted++;this.metrics.peakQueued=Math.max(this.metrics.peakQueued,this.queue.length);this.pump();
  });
 }
 finish(j,error,value){if(!this.jobs.delete(j.id))return;j.signal?.removeEventListener('abort',j.cancel);j.slot=null;if(error)j.reject(error);else j.resolve(value);}
 cancel(j){if(!this.jobs.has(j.id))return;this.metrics.cancelled++;this.queue=this.queue.filter(x=>x!==j);if(j.slot){try{j.slot.worker.postMessage({type:'cancel',id:j.id});}catch{}this.drop(j.slot);}this.finish(j,abortError());this.pump();}
 drop(s){clearTimeout(s.timer);this.slots.delete(s);s.worker.onmessage=s.worker.onerror=s.worker.onmessageerror=null;s.worker.terminate();if(s.job)s.job.slot=null;s.job=null;}
 timeout(s){clearTimeout(s.timer);s.timer=setTimeout(()=>this.fail(s,Error('Chunk worker timeout')),this.timeoutMs);}
 spawn(j){
  let worker;try{worker=this.createWorker();}catch(e){this.metrics.failed++;this.finish(j,e);return;}
  const s={worker,ready:false,job:j,timer:null};j.slot=s;this.slots.add(s);
  worker.onmessage=e=>this.message(s,e.data);worker.onerror=e=>{e.preventDefault?.();this.fail(s,Error(e.message||'Chunk worker crashed'));};worker.onmessageerror=()=>this.fail(s,Error('Chunk worker message error'));
  this.timeout(s);try{worker.postMessage({type:'init',...this.init});}catch(e){this.fail(s,e);}
 }
 dispatch(s,j){
  s.job=j;j.slot=s;this.timeout(s);try{let input=j.input;if(input.contextKey){if(s.contextKey===input.contextKey){const {chunk,config,tiles,...rest}=input;input={...rest,reuseContext:true};this.metrics.contextReuses++;}else{this.metrics.contextUploads++;s.contextKey=input.contextKey;}}s.worker.postMessage({type:'compile',id:j.id,...input});}catch(e){this.fail(s,e);}
 }
 fail(s,error){
  if(!this.slots.has(s))return;const j=s.job;this.drop(s);
  if(j&&this.jobs.has(j.id)){if(j.attempt++<this.maxRetries&&!j.signal?.aborted&&!this.closed){this.metrics.retries++;this.queue.push(j);}else{this.metrics.failed++;this.finish(j,error);}}
  this.pump();
 }
 message(s,m){
  if(!this.slots.has(s))return;
  if(m?.type==='ready'&&!s.ready){s.ready=true;const j=s.job;this.dispatch(s,j);return;}
  const j=s.job;if(!j||m?.id!==j.id)return;
  if(m.type==='error'){this.fail(s,Error(m.message));return;}
  if(m.type!=='result')return;
  if(j.input.kind==='json'){const metrics=m.metrics;if(m.kind!=='json'||m.url!==j.input.url||!Object.hasOwn(m,'value')||!metrics||!['bytes','downloadMs','parseMs'].every(k=>Number.isFinite(metrics[k])&&metrics[k]>=0)){this.fail(s,Error('Stale or invalid JSON result'));return;}clearTimeout(s.timer);s.job=null;this.metrics.completed++;this.finish(j,null,{value:m.value,metrics:{...metrics,worker:true,mainParseMs:0}});this.pump();return;}
  const {chunkId,generation,quality,configRevision,dataRevision,terrainRevision}=j.input;
  if(m.kind!==j.input.kind||m.chunkId!==chunkId||m.generation!==generation||m.quality!==quality||m.configRevision!==configRevision||m.dataRevision!==dataRevision||m.terrainRevision!==terrainRevision||m.payload?.chunkId!==chunkId||m.payload?.quality!==quality||m.payload?.geometryConfigHash!==configRevision||m.payload?.dataRevision!==dataRevision||m.payload?.terrainRevision!==terrainRevision||m.payload?.detailCellId!==j.input.detailCellId||Boolean(m.payload?.separateBuildingDetails)!==(['building-base','building-upgrade'].includes(j.input.kind))||Boolean(m.payload?.reuseBuildingBodies)!==(j.input.kind==='building-upgrade')||(j.input.kind==='markings'&&!Array.isArray(m.payload?.entries))){this.fail(s,Error('Stale or invalid worker result'));return;}
  if(m.compactDetail===true){if(j.input.kind!=='building-detail'||!j.input.chunk||m.payload.source!==undefined||m.payload.ids!==undefined){this.fail(s,Error('Invalid compact detail result'));return;}m.payload={...m.payload,source:j.input.chunk,ids:j.input.chunk.features.map(f=>f.id)};this.metrics.compactResults++;}else if(j.input.contextKey&&['building-base','building-upgrade'].includes(j.input.kind)){m.payload={...m.payload,source:j.input.chunk};}
  clearTimeout(s.timer);s.job=null;this.metrics.completed++;if(m.cacheStatus==='ram')this.metrics.ramHits++;else if(m.cacheStatus==='indexeddb')this.metrics.indexedDbHits++;else if(m.cacheStatus==='miss')this.metrics.cacheMisses++;this.finish(j,null,{payload:m.payload,compileMs:m.compileMs,worker:true,cacheStatus:m.cacheStatus,lookupMs:m.lookupMs,writeMs:m.writeMs,workerTotalMs:m.workerTotalMs,contextReused:m.contextReused??false});this.pump();
 }
 pump(){
  if(this.closed)return;
  // Retire idle capacity under sustained frame/memory pressure.
  for(const s of [...this.slots])if(!s.job&&this.slots.size>this.limit)this.drop(s);
  while(this.queue.length&&[...this.slots].filter(s=>s.job).length<this.limit){
   this.queue.sort((a,b)=>a.priority()-b.priority()||a.id-b.id);const j=this.queue.shift();
   if(j.signal?.aborted){this.finish(j,abortError());continue;}
   const available=[...this.slots].filter(s=>s.ready&&!s.job),idle=available.find(s=>j.input.contextKey&&s.contextKey===j.input.contextKey)??available[0];
   if(idle)this.dispatch(idle,j);else this.spawn(j);
   this.metrics.peakActive=Math.max(this.metrics.peakActive,[...this.slots].filter(s=>s.job).length);
  }
 }
 stats(){return {...this.metrics,active:[...this.slots].filter(s=>s.job).length,queued:this.queue.length,workers:this.slots.size,capacity:this.size,maxQueue:this.maxQueue,limit:this.limit};}
 dispose(){if(this.closed)return;this.closed=true;for(const s of [...this.slots])this.drop(s);for(const j of this.jobs.values())this.finish(j,abortError());this.queue=[];}
}
// Mount jobs stay bounded by streaming slots. One atomic large payload may
// exceed the soft budget; never expose partial geometry or partial ownership.
export class FrameMountQueue{
 constructor({budgetMs=4,clock=()=>performance.now()}={}){this.budgetMs=budgetMs;this.clock=clock;this.queue=[];this.closed=false;this.maxMs=0;this.overruns=0;this.slices=0;this.maxDrainMs=0;this.drainOverruns=0;}
 enqueue(run,options){return this.enqueueSteps(function*(){return run();},options);}
 enqueueSteps(factory,{signal,priority=()=>0}={}){
  if(this.closed||signal?.aborted)return Promise.reject(abortError());
  return new Promise((resolve,reject)=>{const j={factory,iterator:null,signal,priority,resolve,reject};j.cancel=()=>{this.queue=this.queue.filter(x=>x!==j);signal?.removeEventListener('abort',j.cancel);try{j.iterator?.return();}finally{reject(abortError());}};signal?.addEventListener('abort',j.cancel,{once:true});this.queue.push(j);});
 }
 drain(){const start=this.clock();this.queue.sort((a,b)=>a.priority()-b.priority());while(this.queue.length&&this.clock()-start<this.budgetMs){const j=this.queue[0];if(j.signal?.aborted){j.cancel();continue;}const t=this.clock();try{j.iterator??=j.factory();const next=j.iterator.next();if(next.done){this.queue.shift();j.signal?.removeEventListener('abort',j.cancel);j.resolve(next.value);}}catch(e){this.queue.shift();j.signal?.removeEventListener('abort',j.cancel);j.reject(e);}const ms=this.clock()-t;this.slices++;this.maxMs=Math.max(this.maxMs,ms);if(ms>this.budgetMs)this.overruns++;}const elapsed=this.clock()-start;this.maxDrainMs=Math.max(this.maxDrainMs,elapsed);if(elapsed>this.budgetMs)this.drainOverruns++;}
 stats(){return {queued:this.queue.length,maxMs:this.maxMs,overruns:this.overruns,slices:this.slices,maxDrainMs:this.maxDrainMs,drainOverruns:this.drainOverruns};}
 dispose(){this.closed=true;for(const j of [...this.queue])j.cancel();}
}

// CPU-only preparation of detached objects uses bounded browser tasks rather
// than rAF. Slow GPU/software rendering must not throttle this pipeline to
// one CPU slice per rendered frame. Never mutate the live scene here.
export class TaskPreparationQueue extends FrameMountQueue{
 constructor({schedule=fn=>setTimeout(fn,0),cancel=id=>clearTimeout(id),...options}={}){super(options);this.schedule=schedule;this.cancelTask=cancel;this.task=null;}
 enqueueSteps(factory,options){const promise=super.enqueueSteps(factory,options);this.request();return promise;}
 request(){if(this.closed||this.task!==null||!this.queue.length)return;this.task=this.schedule(()=>{this.task=null;this.drain();this.request();});}
 dispose(){if(this.task!==null){this.cancelTask(this.task);this.task=null;}super.dispose();}
}
