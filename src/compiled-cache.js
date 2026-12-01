// Compiler-worker-only cache. The renderer mutates its geometry buffers;
// every RAM hit returns an isolated clone and transferred buffers never
// belong to a retained cache entry. IndexedDB stores an independent clone.
export class PayloadLRU {
 constructor(maxBytes=0){this.maxBytes=maxBytes;this.entries=new Map();this.bytes=0;}
 get(key){const e=this.entries.get(key);if(!e)return null;this.entries.delete(key);this.entries.set(key,e);return structuredClone(e.payload);}
 delete(key){const e=this.entries.get(key);if(!e)return;this.bytes-=e.bytes;this.entries.delete(key);}
 put(key,payload,bytes){this.delete(key);if(!Number.isFinite(bytes)||bytes<=0||bytes>this.maxBytes)return false;while(this.bytes+bytes>this.maxBytes)this.delete(this.entries.keys().next().value);this.entries.set(key,{payload:structuredClone(payload),bytes});this.bytes+=bytes;return true;}
}
export async function compiledCacheKey(namespace,compilerVersion,input){
 // A strong key covers actual inputs, including padded terrain samples.
 // Generation IDs are intentionally excluded: they only identify jobs.
 if(!namespace||!globalThis.crypto?.subtle)return null;
 const data=JSON.stringify([namespace,compilerVersion,input.kind??'chunk',input.quality,input.detailCellId??null,input.chunk,input.config,input.scale,input.tiles]);
 const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(data));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
const transactionDone=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error??Error('Cache transaction failed'));});
export class PersistentPayloadCache {
 constructor({maxBytes=0,maxEntries=256,indexedDB=globalThis.indexedDB,name='woc-compiled-geometry-v1'}={}){Object.assign(this,{maxBytes,maxEntries,indexedDB,name});this.opening=null;}
 open(){if(!this.maxBytes||!this.indexedDB)return Promise.resolve(null);if(!this.opening)this.opening=new Promise(resolve=>{
  let settled=false;const finish=value=>{if(settled){value?.close();return;}settled=true;clearTimeout(timer);resolve(value);};
  const timer=setTimeout(()=>finish(null),1500);
  try{const r=this.indexedDB.open(this.name,1);r.onupgradeneeded=()=>{const db=r.result;if(!db.objectStoreNames.contains('payloads'))db.createObjectStore('payloads');if(!db.objectStoreNames.contains('metadata'))db.createObjectStore('metadata',{keyPath:'key'});};r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>db.close();finish(db);};r.onerror=r.onblocked=()=>finish(null);}catch{finish(null);}
 });return this.opening;}
 async get(key){const db=await this.open();if(!db)return null;try{const tx=db.transaction(['payloads','metadata'],'readwrite'),done=transactionDone(tx);done.catch(()=>{});const p=tx.objectStore('payloads'),m=tx.objectStore('metadata');const [payload,meta]=await Promise.all([request(p.get(key)),request(m.get(key))]);if(payload&&meta)m.put({...meta,used:Date.now()});else{p.delete(key);m.delete(key);}await done;return payload&&meta?{payload,bytes:meta.bytes}:null;}catch{return null;}}
 async delete(key){const db=await this.open();if(!db)return;try{const tx=db.transaction(['payloads','metadata'],'readwrite'),done=transactionDone(tx);tx.objectStore('payloads').delete(key);tx.objectStore('metadata').delete(key);await done;}catch{}}
 async put(key,payload,bytes){if(!Number.isFinite(bytes)||bytes<=0||bytes>this.maxBytes)return false;const db=await this.open();if(!db)return false;try{const tx=db.transaction(['payloads','metadata'],'readwrite'),done=transactionDone(tx);done.catch(()=>{});const p=tx.objectStore('payloads'),m=tx.objectStore('metadata');const all=await request(m.getAll()),old=all.filter(e=>e.key!==key).sort((a,b)=>a.used-b.used||a.key.localeCompare(b.key));let total=bytes+old.reduce((n,e)=>n+e.bytes,0),count=old.length+1;for(const e of old){if(total<=this.maxBytes&&count<=this.maxEntries)break;p.delete(e.key);m.delete(e.key);total-=e.bytes;count--;}p.put(payload,key);m.put({key,bytes,used:Date.now()});await done;return true;}catch{return false;}}
}
