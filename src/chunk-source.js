// HTTP adapter; PostGIS is hidden behind a service returning the same versioned chunk contract.
export class HttpChunkSource {
 constructor(baseUrl,fetcher=(url,options)=>globalThis.fetch(url,options)){this.base=new URL(baseUrl,globalThis.location?.href??'http://localhost/');this.fetch=fetcher;}
 async load(id,{signal,onMetrics}={}){if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('Invalid chunk ID');const start=performance.now();const r=await this.fetch(new URL(encodeURIComponent(id)+'.json',this.base),{signal});if(!r.ok)throw Error(`Chunk ${id}: HTTP ${r.status}`);let c;if(onMetrics){const bytes=await r.arrayBuffer(),downloadMs=performance.now()-start,parseStart=performance.now();c=JSON.parse(new TextDecoder().decode(bytes));onMetrics({id,bytes:bytes.byteLength,downloadMs,parseMs:performance.now()-parseStart});}else c=await r.json();if(c.id!==id)throw Error(`Chunk ID mismatch: ${id}`);return c;}
}
