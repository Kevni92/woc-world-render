export function percentiles(values){
 const sorted=[...values].sort((a,b)=>a-b),q=p=>sorted.length?sorted[Math.ceil(p*sorted.length)-1]:null;
 return {count:sorted.length,p50:q(.5),p95:q(.95),max:q(1),sum:sorted.reduce((a,b)=>a+b,0)};
}
// Unique backing buffers, including indices and instance matrices. Not allocated GPU memory.
export function estimateGeometryBytes(root){
 const arrays=new Set();
 const add=a=>{const array=a?.isInterleavedBufferAttribute?a.data.array:a?.array;if(array?.buffer)arrays.add(array.buffer);};
 root.traverse(o=>{if(o.geometry){add(o.geometry.index);for(const a of Object.values(o.geometry.attributes))add(a);for(const list of Object.values(o.geometry.morphAttributes??{}))for(const a of list)add(a);}add(o.instanceMatrix);add(o.instanceColor);});
 return [...arrays].reduce((n,b)=>n+b.byteLength,0);
}
export function frameInfo(renderer){
 const {render,memory}=renderer.info;
 return {calls:render.calls,triangles:render.triangles,geometries:memory.geometries,textures:memory.textures};
}

/** Conservative CPU-side estimate: geometry buffers plus explicit CPU-only
 * typed arrays and retained serialized vector data proxy. Not a heap measurement. */
export function estimateCpuBufferBytes(root){
 const arrays=new Set();
 root.traverse(o=>{for(const a of Object.values(o.userData??{}))if(ArrayBuffer.isView(a))arrays.add(a.buffer);});
 return estimateGeometryBytes(root)+[...arrays].reduce((n,b)=>n+b.byteLength,0);
}
