// Explicit host selections and staged fake payloads for scheduler unit tests.
// No test-only mount strategy exists in the production controller.
import {ChunkStreamingController} from '../src/chunk-streaming.js';
export function testStreaming({mount,compile=async(_chunk,{quality})=>({quality}),prepareMount,mountQueue,...options}){
 const c=new ChunkStreamingController({...options,compile,prepareMount:prepareMount??(async(chunk,result,{quality})=>({commit:()=>mount(chunk,result,{quality}),dispose:()=>{}})),mountQueue:mountQueue??{enqueue:async run=>run()}});
 return c;
}
export function updateFixture(c,visible,focus,opts={}){
 const size=c.index.chunkSizeM,quality=opts.quality??'medium',overlap=b=>Math.max(0,Math.min(b[2],visible[2])-Math.max(b[0],visible[0]))*Math.max(0,Math.min(b[3],visible[3])-Math.max(b[1],visible[1]));
 const distance=b=>Math.hypot(Math.max(b[0]-focus[0],0,focus[0]-b[2]),Math.max(b[1]-focus[1],0,focus[1]-b[3]));
 const nearby=c.index.chunks.filter(({featureBounds:b})=>b[0]<=visible[2]+size&&b[2]>=visible[0]-size&&b[1]<=visible[3]+size&&b[3]>=visible[1]-size).sort((a,b)=>overlap(b.featureBounds)-overlap(a.featureBounds)||distance(a.featureBounds)-distance(b.featureBounds));
 const selection=opts.selection??(opts.overview?[]:nearby.slice(0,c.maxSelected).map(meta=>({meta,quality,visible:true})));
 c.update(visible,focus,{...opts,quality,selection});
}
