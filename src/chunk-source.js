// HTTP adapter; PostGIS is hidden behind a service returning the same versioned chunk contract.
export function parseJsonBytes(raw){const start=performance.now(),value=JSON.parse(new TextDecoder().decode(raw)),parseMs=performance.now()-start;return {value,metrics:{bytes:raw.byteLength,downloadMs:0,parseMs,mainParseMs:parseMs,worker:false,prefetched:true}};}
export async function fetchJson(url,{signal,fetcher=(url,options)=>globalThis.fetch(url,options)}={}){
 const start=performance.now(),r=await fetcher(url,{signal});if(!r.ok)throw Error(String(url)+' HTTP '+r.status);const raw=await r.arrayBuffer(),loaded=performance.now(),value=JSON.parse(new TextDecoder().decode(raw)),parseMs=performance.now()-loaded;
 return {value,metrics:{bytes:raw.byteLength,downloadMs:loaded-start,parseMs,mainParseMs:parseMs,worker:false}};
}
export class HttpChunkSource {
 constructor(baseUrl,fetcher=(url,options)=>globalThis.fetch(url,options)){this.base=new URL(baseUrl,globalThis.location?.href??'http://localhost/');this.fetch=fetcher;}
 async load(id,{signal,onMetrics,readJson}={}){if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('Invalid chunk ID');const url=new URL(encodeURIComponent(id)+'.json',this.base);let c;if(readJson||onMetrics){const result=await (readJson?readJson(url,{signal}):fetchJson(url,{signal,fetcher:this.fetch}));c=result.value;onMetrics?.({id,...result.metrics});}else{const r=await this.fetch(url,{signal});if(!r.ok)throw Error(`Chunk ${id}: HTTP ${r.status}`);c=await r.json();}if(c.id!==id)throw Error(`Chunk ID mismatch: ${id}`);return c;}
}
